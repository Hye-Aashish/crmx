"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.mongoState = exports.ALL_TABLES = void 0;
exports.connectMongoDB = connectMongoDB;
exports.syncAllToMongo = syncAllToMongo;
exports.syncAllFromMongo = syncAllFromMongo;
exports.syncRecordToMongo = syncRecordToMongo;
exports.deleteRecordFromMongo = deleteRecordFromMongo;
exports.deleteRecordsFromMongoWhere = deleteRecordsFromMongoWhere;
exports.getMongoStatus = getMongoStatus;
const dns_1 = __importDefault(require("dns"));
const mongoose_1 = __importDefault(require("mongoose"));
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const database_1 = require("./database");
// Configure public DNS servers to resolve MongoDB SRV records reliably
try {
    dns_1.default.setServers(['8.8.8.8', '1.1.1.1']);
}
catch (e) {
    // Ignore in environments where setting DNS servers is not allowed
}
exports.ALL_TABLES = [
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
exports.mongoState = {
    isConnected: false,
    cluster: '',
    database: '',
    lastSyncTime: null,
    syncedTables: {},
    error: null
};
// Generic Mongoose models for each collection
const models = {};
function getOrCreateModel(tableName) {
    if (models[tableName]) {
        return models[tableName];
    }
    const schema = new mongoose_1.default.Schema({}, { strict: false, timestamps: false, versionKey: false });
    models[tableName] = mongoose_1.default.models[tableName] || mongoose_1.default.model(tableName, schema, tableName);
    return models[tableName];
}
/**
 * Connect to MongoDB Atlas using MONGODB_URI environment variable
 */
async function connectMongoDB() {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        console.log('ℹ️ MONGODB_URI is not defined in environment variables. Running in local SQLite mode.');
        (0, database_1.seedInitialData)();
        (0, database_1.ensureSystemPermissions)();
        return false;
    }
    try {
        dns_1.default.setServers(['8.8.8.8', '8.8.4.4']);
    }
    catch {
        // Ignore if not permitted
    }
    try {
        console.log('🔄 Connecting to MongoDB Atlas...');
        await mongoose_1.default.connect(uri, {
            serverSelectionTimeoutMS: 10000,
            connectTimeoutMS: 10000
        });
        const dbName = mongoose_1.default.connection.name || 'crmx';
        const host = mongoose_1.default.connection.host || 'cluster0';
        exports.mongoState.isConnected = true;
        exports.mongoState.database = dbName;
        exports.mongoState.cluster = host;
        exports.mongoState.error = null;
        console.log(`✅ MongoDB Atlas connected successfully! (Database: "${dbName}", Host: ${host})`);
        // Initial sync between SQLite and MongoDB
        await initialBidirectionalSync();
        return true;
    }
    catch (err) {
        exports.mongoState.isConnected = false;
        exports.mongoState.error = err.message || String(err);
        console.error('❌ Failed to connect to MongoDB Atlas:', exports.mongoState.error);
        const sqliteUserCount = database_1.db.prepare('SELECT COUNT(*) as count FROM users').get()?.count || 0;
        if (sqliteUserCount === 0) {
            (0, database_1.seedInitialData)();
            (0, database_1.ensureSystemPermissions)();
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
    if (!exports.mongoState.isConnected)
        return;
    try {
        const mongoUserCount = await mongoose_1.default.connection.collection('users').countDocuments();
        const mongoLeadCount = await mongoose_1.default.connection.collection('leads').countDocuments();
        if (mongoUserCount > 0 || mongoLeadCount > 0) {
            console.log('📥 Hydrating CRM data from MongoDB Atlas into SQLite...');
            const restored = await syncAllFromMongo();
            (0, database_1.ensureSystemPermissions)();
            console.log('✅ MongoDB Atlas hydrated into SQLite:', restored);
        }
        else {
            console.log('🌱 MongoDB Atlas is empty. Seeding initial baseline data and syncing...');
            (0, database_1.seedInitialData)();
            (0, database_1.ensureSystemPermissions)();
            await syncAllToMongo();
        }
    }
    catch (syncErr) {
        console.error('Initial sync error:', syncErr.message);
    }
}
/**
 * Sync all SQLite tables to MongoDB Atlas
 */
function sanitizeRecordForMongo(table, record) {
    if (!record || typeof record !== 'object')
        return record;
    if (table === 'users') {
        const { password, ...safe } = record;
        return safe;
    }
    return record;
}
async function syncAllToMongo() {
    if (!mongoose_1.default.connection.readyState) {
        throw new Error('MongoDB is not connected');
    }
    const results = {};
    for (const table of exports.ALL_TABLES) {
        try {
            const rows = database_1.db.prepare(`SELECT * FROM ${table}`).all();
            const col = mongoose_1.default.connection.collection(table);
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
        }
        catch (err) {
            console.error(`Error syncing table ${table} to Mongo:`, err.message);
            results[table] = 0;
        }
    }
    exports.mongoState.lastSyncTime = new Date().toISOString();
    exports.mongoState.syncedTables = results;
    console.log('✅ MongoDB Atlas synchronized:', results);
    return results;
}
/**
 * Restore data from MongoDB Atlas into SQLite
 */
async function syncAllFromMongo() {
    if (!mongoose_1.default.connection.readyState) {
        throw new Error('MongoDB is not connected');
    }
    // 1. Fetch all collections from MongoDB before touching SQLite
    const fetched = {};
    for (const table of exports.ALL_TABLES) {
        fetched[table] = await mongoose_1.default.connection.collection(table).find({}).toArray();
    }
    // Preserve any existing local password hashes for users whose password was stripped in MongoDB
    const existingUsers = database_1.db.prepare('SELECT id, email, password FROM users').all();
    const pwdById = new Map();
    const pwdByEmail = new Map();
    for (const u of existingUsers) {
        if (u.password) {
            pwdById.set(u.id, u.password);
            if (u.email)
                pwdByEmail.set(u.email, u.password);
        }
    }
    const fallbackPasswordHash = bcryptjs_1.default.hashSync('crmx@1234', 10);
    const results = {};
    database_1.db.pragma('foreign_keys = OFF');
    try {
        const restoreTx = database_1.db.transaction(() => {
            for (const table of exports.ALL_TABLES) {
                const docs = fetched[table] || [];
                database_1.db.prepare(`DELETE FROM ${table}`).run();
                if (docs.length > 0) {
                    const colsInfo = database_1.db.prepare(`PRAGMA table_info(${table})`).all();
                    const colNames = colsInfo.map((c) => c.name);
                    const placeholders = colNames.map(() => '?').join(', ');
                    const insertStmt = database_1.db.prepare(`INSERT OR REPLACE INTO ${table} (${colNames.join(', ')}) VALUES (${placeholders})`);
                    for (const item of docs) {
                        const values = colNames.map((colName) => {
                            let val = item[colName];
                            if (colName === 'id' && (val === undefined || val === null)) {
                                val = item._id ? String(item._id) : undefined;
                            }
                            if (table === 'users' && colName === 'password' && !val) {
                                val = pwdById.get(item.id) || pwdByEmail.get(item.email) || fallbackPasswordHash;
                            }
                            if (val === undefined)
                                return null;
                            if (typeof val === 'object' && val !== null)
                                return JSON.stringify(val);
                            return val;
                        });
                        insertStmt.run(...values);
                    }
                }
                results[table] = docs.length;
            }
        });
        restoreTx();
    }
    finally {
        database_1.db.pragma('foreign_keys = ON');
    }
    exports.mongoState.lastSyncTime = new Date().toISOString();
    exports.mongoState.syncedTables = results;
    return results;
}
/**
 * Non-blocking live sync helper for individual record mutations
 */
function syncRecordToMongo(tableName, record) {
    if (!mongoose_1.default.connection.readyState || !record)
        return;
    setImmediate(async () => {
        try {
            const col = mongoose_1.default.connection.collection(tableName);
            const safe = sanitizeRecordForMongo(tableName, record);
            const idVal = safe.id || safe.name || `${safe.role_slug || ''}_${safe.permission || ''}` || String(Date.now());
            await col.updateOne({ _id: idVal }, { $set: { ...safe, _id: idVal } }, { upsert: true });
        }
        catch (err) {
            console.error(`Background Mongo sync error on ${tableName}:`, err.message);
        }
    });
}
/**
 * Non-blocking deletion helper
 */
function deleteRecordFromMongo(tableName, id) {
    if (!mongoose_1.default.connection.readyState || !id)
        return;
    setImmediate(async () => {
        try {
            const col = mongoose_1.default.connection.collection(tableName);
            await col.deleteOne({ _id: id });
        }
        catch (err) {
            console.error(`Background Mongo delete error on ${tableName}:`, err.message);
        }
    });
}
/**
 * Non-blocking bulk filter deletion helper (for join/child tables like lead_tags, role_permissions)
 */
function deleteRecordsFromMongoWhere(tableName, filter) {
    if (!mongoose_1.default.connection.readyState || !filter || Object.keys(filter).length === 0)
        return;
    setImmediate(async () => {
        try {
            const col = mongoose_1.default.connection.collection(tableName);
            await col.deleteMany(filter);
        }
        catch (err) {
            console.error(`Background Mongo deleteMany error on ${tableName}:`, err.message);
        }
    });
}
/**
 * Get MongoDB real-time health and document counts
 */
async function getMongoStatus() {
    const readyStates = ['disconnected', 'connected', 'connecting', 'disconnecting'];
    const stateIndex = mongoose_1.default.connection.readyState;
    const statusStr = readyStates[stateIndex] || 'unknown';
    const counts = {};
    if (stateIndex === 1) {
        for (const table of exports.ALL_TABLES) {
            try {
                counts[table] = await mongoose_1.default.connection.collection(table).countDocuments();
            }
            catch {
                counts[table] = 0;
            }
        }
    }
    return {
        status: statusStr,
        isConnected: stateIndex === 1,
        database: mongoose_1.default.connection.name || 'crmx',
        host: mongoose_1.default.connection.host || 'cluster0',
        lastSyncTime: exports.mongoState.lastSyncTime,
        counts,
        error: exports.mongoState.error
    };
}
