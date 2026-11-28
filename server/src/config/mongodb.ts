import dns from 'dns';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { db, seedInitialData, ensureSystemPermissions } from './database';

// Configure public DNS servers to resolve MongoDB SRV records reliably
try {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch (e) {
  // Ignore in environments where setting DNS servers is not allowed
}

export const ALL_TABLES = [
  'lead_sources',
  'funnel_stages',
  'tags',
  'customers',
  'leads',
  'lead_tags',
  'lead_activities',
  'follow_ups',
  'follow_up_tags',
  'tasks',
  'orders',
  'order_tracking',
  'audit_logs',
  'users',
  'roles',
  'role_permissions',
  'web_forms'
];

interface MongoState {
  isConnected: boolean;
  cluster: string;
  database: string;
  lastSyncTime: string | null;
  syncedTables: Record<string, number>;
  error: string | null;
}

export const mongoState: MongoState = {
  isConnected: false,
  cluster: '',
  database: '',
  lastSyncTime: null,
  syncedTables: {},
  error: null
};

// Generic Mongoose models for each collection
const models: Record<string, mongoose.Model<any>> = {};

function getOrCreateModel(tableName: string): mongoose.Model<any> {
  if (models[tableName]) {
    return models[tableName];
  }
  const schema = new mongoose.Schema({}, { strict: false, timestamps: false, versionKey: false });
  models[tableName] = mongoose.models[tableName] || mongoose.model(tableName, schema, tableName);
  return models[tableName];
}

/**
 * Connect to MongoDB Atlas using MONGODB_URI environment variable
 */
export async function connectMongoDB(): Promise<boolean> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.log('ℹ️ MONGODB_URI is not defined in environment variables. Running in local SQLite mode.');
    seedInitialData();
    ensureSystemPermissions();
    return false;
  }

  try {
    dns.setServers(['8.8.8.8', '8.8.4.4']);
  } catch {
    // Ignore if not permitted
  }

  try {
    console.log('🔄 Connecting to MongoDB Atlas...');
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000
    });

    const dbName = mongoose.connection.name || 'crmx';
    const host = mongoose.connection.host || 'cluster0';

    mongoState.isConnected = true;
    mongoState.database = dbName;
    mongoState.cluster = host;
    mongoState.error = null;

    console.log(`✅ MongoDB Atlas connected successfully! (Database: "${dbName}", Host: ${host})`);

    // Initial sync between SQLite and MongoDB
    await initialBidirectionalSync();

    return true;
  } catch (err: any) {
    mongoState.isConnected = false;
    mongoState.error = err.message || String(err);
    console.error('❌ Failed to connect to MongoDB Atlas:', mongoState.error);
    const sqliteUserCount = (db.prepare('SELECT COUNT(*) as count FROM users').get() as any)?.count || 0;
    if (sqliteUserCount === 0) {
      seedInitialData();
      ensureSystemPermissions();
    }
    return false;
  }
}

/**
 * Handle initial sync on server boot:
 * MongoDB Atlas is the primary source of truth whenever MONGODB_URI has data.
 * Only if MongoDB is completely empty do we seed initial setup data and push it up.
 */
async function initialBidirectionalSync() {
  if (!mongoState.isConnected) return;

  try {
    const mongoUserCount = await mongoose.connection.collection('users').countDocuments();
    const mongoLeadCount = await mongoose.connection.collection('leads').countDocuments();

    if (mongoUserCount > 0 || mongoLeadCount > 0) {
      console.log('📥 Hydrating CRM data from MongoDB Atlas into SQLite...');
      const restored = await syncAllFromMongo();
      ensureSystemPermissions();
      console.log('✅ MongoDB Atlas hydrated into SQLite:', restored);
    } else {
      console.log('🌱 MongoDB Atlas is empty. Seeding initial baseline data and syncing...');
      seedInitialData();
      ensureSystemPermissions();
      await syncAllToMongo();
    }
  } catch (syncErr: any) {
    console.error('Initial sync error:', syncErr.message);
  }
}

/**
 * Sync all SQLite tables to MongoDB Atlas
 */
function sanitizeRecordForMongo(table: string, record: any): any {
  if (!record || typeof record !== 'object') return record;
  if (table === 'users') {
    const { password, ...safe } = record;
    return safe;
  }
  return record;
}

export async function syncAllToMongo(): Promise<Record<string, number>> {
  if (!mongoose.connection.readyState) {
    throw new Error('MongoDB is not connected');
  }

  const results: Record<string, number> = {};

  for (const table of ALL_TABLES) {
    try {
      const rows = db.prepare(`SELECT * FROM ${table}`).all() as any[];
      const col = mongoose.connection.collection(table);

      if (rows.length > 0) {
        const ops = rows.map((r) => {
          const safe = sanitizeRecordForMongo(table, r);
          const idVal = safe.id || safe.name || `${safe.role_slug || ''}_${safe.permission || ''}` || String(Date.now());
          return {
            updateOne: {
              filter: { _id: idVal },
              update: { $set: { ...safe, _id: idVal } },
              upsert: true
            }
          };
        });

        await col.bulkWrite(ops);
      }

      results[table] = rows.length;
    } catch (err: any) {
      console.error(`Error syncing table ${table} to Mongo:`, err.message);
      results[table] = 0;
    }
  }

  mongoState.lastSyncTime = new Date().toISOString();
  mongoState.syncedTables = results;
  console.log('✅ MongoDB Atlas synchronized:', results);
  return results;
}

/**
 * Restore data from MongoDB Atlas into SQLite
 */
export async function syncAllFromMongo(): Promise<Record<string, number>> {
  if (!mongoose.connection.readyState) {
    throw new Error('MongoDB is not connected');
  }

  // 1. Fetch all collections from MongoDB before touching SQLite
  const fetched: Record<string, any[]> = {};
  for (const table of ALL_TABLES) {
    fetched[table] = await mongoose.connection.collection(table).find({}).toArray();
  }

  // Preserve any existing local password hashes for users whose password was stripped in MongoDB
  const existingUsers = db.prepare('SELECT id, email, password FROM users').all() as Array<{
    id: string;
    email: string;
    password: string;
  }>;
  const pwdById = new Map<string, string>();
  const pwdByEmail = new Map<string, string>();
  for (const u of existingUsers) {
    if (u.password) {
      pwdById.set(u.id, u.password);
      if (u.email) pwdByEmail.set(u.email, u.password);
    }
  }
  const fallbackPasswordHash = bcrypt.hashSync('crmx@1234', 10);

  const results: Record<string, number> = {};

  db.pragma('foreign_keys = OFF');
  try {
    const restoreTx = db.transaction(() => {
      for (const table of ALL_TABLES) {
        const docs = fetched[table] || [];
        db.prepare(`DELETE FROM ${table}`).run();

        if (docs.length > 0) {
          const colsInfo = db.prepare(`PRAGMA table_info(${table})`).all() as any[];
          const colNames = colsInfo.map((c) => c.name);
          const placeholders = colNames.map(() => '?').join(', ');
          const insertStmt = db.prepare(`INSERT OR REPLACE INTO ${table} (${colNames.join(', ')}) VALUES (${placeholders})`);

          for (const item of docs) {
            const values = colNames.map((colName) => {
              let val = item[colName];
              if (colName === 'id' && (val === undefined || val === null)) {
                val = item._id ? String(item._id) : undefined;
              }
              if (table === 'users' && colName === 'password' && !val) {
                val = pwdById.get(item.id) || pwdByEmail.get(item.email) || fallbackPasswordHash;
              }
              if (val === undefined) return null;
              if (typeof val === 'object' && val !== null) return JSON.stringify(val);
              return val;
            });
            insertStmt.run(...values);
          }
        }

        results[table] = docs.length;
      }
    });

    restoreTx();
  } finally {
    db.pragma('foreign_keys = ON');
  }

  mongoState.lastSyncTime = new Date().toISOString();
  mongoState.syncedTables = results;
  return results;
}

/**
 * Non-blocking live sync helper for individual record mutations
 */
export function syncRecordToMongo(tableName: string, record: any): void {
  if (!mongoose.connection.readyState || !record) return;

  setImmediate(async () => {
    try {
      const col = mongoose.connection.collection(tableName);
      const safe = sanitizeRecordForMongo(tableName, record);
      const idVal = safe.id || safe.name || `${safe.role_slug || ''}_${safe.permission || ''}` || String(Date.now());
      await col.updateOne(
        { _id: idVal as any },
        { $set: { ...safe, _id: idVal } },
        { upsert: true }
      );
    } catch (err: any) {
      console.error(`Background Mongo sync error on ${tableName}:`, err.message);
    }
  });
}

/**
 * Non-blocking deletion helper
 */
export function deleteRecordFromMongo(tableName: string, id: string): void {
  if (!mongoose.connection.readyState || !id) return;

  setImmediate(async () => {
    try {
      const col = mongoose.connection.collection(tableName);
      await col.deleteOne({ _id: id as any });
    } catch (err: any) {
      console.error(`Background Mongo delete error on ${tableName}:`, err.message);
    }
  });
}

/**
 * Non-blocking bulk filter deletion helper (for join/child tables like lead_tags, role_permissions)
 */
export function deleteRecordsFromMongoWhere(tableName: string, filter: Record<string, any>): void {
  if (!mongoose.connection.readyState || !filter || Object.keys(filter).length === 0) return;

  setImmediate(async () => {
    try {
      const col = mongoose.connection.collection(tableName);
      await col.deleteMany(filter);
    } catch (err: any) {
      console.error(`Background Mongo deleteMany error on ${tableName}:`, err.message);
    }
  });
}

/**
 * Get MongoDB real-time health and document counts
 */
export async function getMongoStatus(): Promise<any> {
  const readyStates = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  const stateIndex = mongoose.connection.readyState;
  const statusStr = readyStates[stateIndex] || 'unknown';

  const counts: Record<string, number> = {};
  if (stateIndex === 1) {
    for (const table of ALL_TABLES) {
      try {
        counts[table] = await mongoose.connection.collection(table).countDocuments();
      } catch {
        counts[table] = 0;
      }
    }
  }

  return {
    status: statusStr,
    isConnected: stateIndex === 1,
    database: mongoose.connection.name || 'crmx',
    host: mongoose.connection.host || 'cluster0',
    lastSyncTime: mongoState.lastSyncTime,
    counts,
    error: mongoState.error
  };
}
