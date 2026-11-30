"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AVAILABLE_PERMISSIONS = exports.db = void 0;
exports.initDatabase = initDatabase;
exports.ensureSystemPermissions = ensureSystemPermissions;
exports.normalizePhone = normalizePhone;
exports.seedInitialData = seedInitialData;
const better_sqlite3_1 = __importDefault(require("better-sqlite3"));
const path_1 = __importDefault(require("path"));
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const dbPath = path_1.default.join(__dirname, '..', '..', 'crm.sqlite');
exports.db = new better_sqlite3_1.default(dbPath);
// Enable foreign keys and WAL mode for high concurrency
exports.db.pragma('journal_mode = WAL');
exports.db.pragma('foreign_keys = ON');
exports.AVAILABLE_PERMISSIONS = [
    { id: 'view_analytics', name: 'View Analytics', description: 'Access KPI metrics, revenue cards and charts', category: 'Dashboard' },
    { id: 'export_reports', name: 'Export Reports', description: 'Export sales reports, customer lists, and audit logs', category: 'Dashboard' },
    { id: 'view_leads', name: 'View Leads', description: 'Access leads list and view assigned leads', category: 'Leads' },
    { id: 'view_all_leads', name: 'View All Leads', description: 'View leads across all sales reps without restriction', category: 'Leads' },
    { id: 'create_leads', name: 'Create Leads', description: 'Add new leads manually or via lead capture', category: 'Leads' },
    { id: 'edit_leads', name: 'Edit Leads', description: 'Update lead details, add activity logs and remarks', category: 'Leads' },
    { id: 'delete_leads', name: 'Delete Leads', description: 'Remove leads permanently from the CRM', category: 'Leads' },
    { id: 'convert_leads', name: 'Convert Leads', description: '1-Click convert qualified leads into customers', category: 'Leads' },
    { id: 'bulk_actions', name: 'Bulk Lead Actions', description: 'Bulk assign agents and bulk change stages', category: 'Leads' },
    { id: 'view_pipeline', name: 'View Funnel Pipeline', description: 'View Kanban sales funnel board', category: 'Pipeline' },
    { id: 'move_pipeline_stages', name: 'Move Deal Stages', description: 'Drag and drop lead cards between stages', category: 'Pipeline' },
    { id: 'manage_stages', name: 'Manage Stages', description: 'Create, edit, reorder or delete pipeline stages', category: 'Pipeline' },
    { id: 'view_orders', name: 'View Orders', description: 'View order records, amounts, and buyer details', category: 'Orders' },
    { id: 'create_orders', name: 'Create Orders', description: 'Create and place new sales orders', category: 'Orders' },
    { id: 'update_order_location', name: 'Update Transit Tracking', description: 'Log current checkpoints and update tracking statuses', category: 'Orders' },
    { id: 'view_customers', name: 'View Customers', description: 'Access customer profiles and lifetime orders', category: 'Customers' },
    { id: 'edit_customers', name: 'Edit Customers', description: 'Edit customer address, company and contact info', category: 'Customers' },
    { id: 'manage_followups', name: 'Manage Follow-ups', description: 'Schedule, complete and reschedule follow-up reminders', category: 'Follow-ups' },
    { id: 'manage_users', name: 'Manage Users', description: 'Add team members and change user credentials', category: 'Administration' },
    { id: 'manage_roles', name: 'Manage Roles & Permissions', description: 'Create custom roles and customize permission matrices', category: 'Administration' },
    { id: 'view_employee_analytics', name: 'Employee Activity & Performance', description: 'Monitor employee activities, comparison analytics, real-time presence & exports', category: 'Administration' },
    { id: 'manage_forms', name: 'Manage Lead Forms', description: 'Create and configure public lead capture forms and embed codes', category: 'Forms' }
];
function initDatabase() {
    // Migrate users table if it has restrictive CHECK constraint
    try {
        const tableInfo = exports.db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
        if (tableInfo?.sql && tableInfo.sql.includes("CHECK(role IN")) {
            exports.db.pragma('foreign_keys = OFF');
            exports.db.exec(`
        CREATE TABLE users_migrated (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT UNIQUE NOT NULL,
          password TEXT NOT NULL,
          role TEXT NOT NULL,
          phone TEXT,
          avatar TEXT,
          status TEXT DEFAULT 'active',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO users_migrated (id, name, email, password, role, phone, avatar, status, created_at, updated_at)
        SELECT id, name, email, password, role, phone, avatar, status, created_at, updated_at FROM users;
        DROP TABLE users;
        ALTER TABLE users_migrated RENAME TO users;
        CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
        CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
      `);
            exports.db.pragma('foreign_keys = ON');
        }
    }
    catch (migErr) {
        console.error('Users table check migration note:', migErr);
    }
    // Users & Agents table
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL,
      phone TEXT,
      avatar TEXT,
      status TEXT DEFAULT 'active',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
  `);
    // Safe column additions on users for employee profile & real-time presence
    try {
        const userCols = exports.db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
        if (!userCols.includes('department'))
            exports.db.exec("ALTER TABLE users ADD COLUMN department TEXT DEFAULT 'Sales'");
        if (!userCols.includes('designation'))
            exports.db.exec("ALTER TABLE users ADD COLUMN designation TEXT");
        if (!userCols.includes('last_seen_at'))
            exports.db.exec("ALTER TABLE users ADD COLUMN last_seen_at DATETIME");
        if (!userCols.includes('last_login_at'))
            exports.db.exec("ALTER TABLE users ADD COLUMN last_login_at DATETIME");
    }
    catch (err) {
        console.error('Users table column migration note:', err);
    }
    // Roles table
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      description TEXT,
      color TEXT DEFAULT '#10b981',
      is_system INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_roles_slug ON roles(slug);
  `);
    // Role Permissions table
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS role_permissions (
      id TEXT PRIMARY KEY,
      role_slug TEXT NOT NULL,
      permission TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(role_slug) REFERENCES roles(slug) ON DELETE CASCADE,
      UNIQUE(role_slug, permission)
    );

    CREATE INDEX IF NOT EXISTS idx_role_permissions_role ON role_permissions(role_slug);
  `);
    // Lead Sources table
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS lead_sources (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      icon TEXT,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
    // Lead Tags catalog (admin-managed: Hot / Warm / Cold / custom)
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS tags (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      color TEXT DEFAULT '#10b981',
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
    // Sales Funnel Stages table
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS funnel_stages (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      order_index INTEGER NOT NULL,
      color TEXT DEFAULT '#3b82f6',
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
    // Customers table
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      customer_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      phone_normalized TEXT NOT NULL,
      alternate_phone TEXT,
      email TEXT,
      company TEXT,
      city TEXT,
      address TEXT,
      linked_lead_id TEXT,
      assigned_agent_id TEXT,
      total_orders INTEGER DEFAULT 0,
      total_order_value REAL DEFAULT 0,
      latest_order_date DATETIME,
      latest_order_status TEXT,
      notes TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(assigned_agent_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_customers_phone_normalized ON customers(phone_normalized);
    CREATE INDEX IF NOT EXISTS idx_customers_code ON customers(customer_code);
    CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);
  `);
    // Leads table
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS leads (
      id TEXT PRIMARY KEY,
      lead_code TEXT UNIQUE NOT NULL,
      customer_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      phone_normalized TEXT NOT NULL,
      alternate_phone TEXT,
      email TEXT,
      company_name TEXT,
      city TEXT,
      lead_source TEXT NOT NULL,
      campaign_name TEXT,
      assigned_agent_id TEXT,
      stage_id TEXT NOT NULL,
      priority TEXT DEFAULT 'Medium' CHECK(priority IN ('Low', 'Medium', 'High', 'Urgent')),
      conversion_likelihood TEXT DEFAULT 'Medium' CHECK(conversion_likelihood IN ('Low', 'Medium', 'High')),
      estimated_deal_value REAL DEFAULT 0,
      is_converted INTEGER DEFAULT 0,
      converted_customer_id TEXT,
      converted_at DATETIME,
      converted_by TEXT,
      lost_reason TEXT,
      next_followup_at DATETIME,
      last_contacted_at DATETIME,
      notes TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(assigned_agent_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY(stage_id) REFERENCES funnel_stages(id),
      FOREIGN KEY(converted_customer_id) REFERENCES customers(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_leads_phone_normalized ON leads(phone_normalized);
    CREATE INDEX IF NOT EXISTS idx_leads_code ON leads(lead_code);
    CREATE INDEX IF NOT EXISTS idx_leads_stage ON leads(stage_id);
    CREATE INDEX IF NOT EXISTS idx_leads_agent ON leads(assigned_agent_id);
    CREATE INDEX IF NOT EXISTS idx_leads_converted ON leads(is_converted);
    CREATE INDEX IF NOT EXISTS idx_leads_next_followup ON leads(next_followup_at);
  `);
    // Lead ↔ Tag assignments (after leads exist for FK)
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS lead_tags (
      id TEXT PRIMARY KEY,
      lead_id TEXT NOT NULL,
      tag_id TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(lead_id, tag_id),
      FOREIGN KEY(lead_id) REFERENCES leads(id) ON DELETE CASCADE,
      FOREIGN KEY(tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_lead_tags_lead ON lead_tags(lead_id);
    CREATE INDEX IF NOT EXISTS idx_lead_tags_tag ON lead_tags(tag_id);
  `);
    // Lead Activities Timeline
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS lead_activities (
      id TEXT PRIMARY KEY,
      lead_id TEXT NOT NULL,
      activity_type TEXT NOT NULL CHECK(activity_type IN ('call', 'whatsapp', 'email', 'meeting', 'note', 'status_change', 'agent_assignment', 'stage_change', 'system')),
      title TEXT NOT NULL,
      notes TEXT,
      outcome TEXT,
      user_id TEXT,
      user_name TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(lead_id) REFERENCES leads(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_lead_activities_lead ON lead_activities(lead_id);
    CREATE INDEX IF NOT EXISTS idx_lead_activities_user ON lead_activities(user_id);
    CREATE INDEX IF NOT EXISTS idx_lead_activities_type ON lead_activities(activity_type);
    CREATE INDEX IF NOT EXISTS idx_lead_activities_created ON lead_activities(created_at);
  `);
    // Safe column additions on lead_activities (e.g. call duration)
    try {
        const actCols = exports.db.prepare('PRAGMA table_info(lead_activities)').all().map((c) => c.name);
        if (!actCols.includes('duration_seconds'))
            exports.db.exec("ALTER TABLE lead_activities ADD COLUMN duration_seconds INTEGER");
    }
    catch (err) {
        console.error('Lead activities column migration note:', err);
    }
    // Dedicated Tasks table (works alongside Follow-ups for structured task tracking)
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      priority TEXT DEFAULT 'Medium' CHECK(priority IN ('Low', 'Medium', 'High', 'Urgent')),
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'in_progress', 'completed', 'cancelled')),
      due_date DATETIME,
      assigned_to TEXT NOT NULL,
      created_by TEXT,
      lead_id TEXT,
      customer_id TEXT,
      completed_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(assigned_to) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(lead_id) REFERENCES leads(id) ON DELETE CASCADE,
      FOREIGN KEY(customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_assigned ON tasks(assigned_to);
    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
    CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
    CREATE INDEX IF NOT EXISTS idx_tasks_created_by ON tasks(created_by);
  `);
    // Follow-ups & Reminders table
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS follow_ups (
      id TEXT PRIMARY KEY,
      lead_id TEXT,
      customer_id TEXT,
      assigned_user_id TEXT NOT NULL,
      scheduled_at DATETIME NOT NULL,
      purpose TEXT NOT NULL,
      notes TEXT,
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'completed', 'rescheduled', 'cancelled')),
      completed_at DATETIME,
      outcome TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(lead_id) REFERENCES leads(id) ON DELETE CASCADE,
      FOREIGN KEY(customer_id) REFERENCES customers(id) ON DELETE CASCADE,
      FOREIGN KEY(assigned_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_follow_ups_scheduled ON follow_ups(scheduled_at);
    CREATE INDEX IF NOT EXISTS idx_follow_ups_status ON follow_ups(status);
    CREATE INDEX IF NOT EXISTS idx_follow_ups_user ON follow_ups(assigned_user_id);
  `);
    // Follow-up Tags association
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS follow_up_tags (
      id TEXT PRIMARY KEY,
      follow_up_id TEXT NOT NULL,
      tag_id TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(follow_up_id, tag_id),
      FOREIGN KEY(follow_up_id) REFERENCES follow_ups(id) ON DELETE CASCADE,
      FOREIGN KEY(tag_id) REFERENCES tags(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_follow_up_tags_fup ON follow_up_tags(follow_up_id);
    CREATE INDEX IF NOT EXISTS idx_follow_up_tags_tag ON follow_up_tags(tag_id);
  `);
    // Orders table
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      order_code TEXT UNIQUE NOT NULL,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      customer_phone_normalized TEXT NOT NULL,
      order_date DATETIME DEFAULT CURRENT_TIMESTAMP,
      product_name TEXT NOT NULL,
      quantity INTEGER DEFAULT 1,
      order_amount REAL NOT NULL,
      payment_status TEXT DEFAULT 'Pending' CHECK(payment_status IN ('Pending', 'Partial', 'Paid', 'Refunded')),
      invoice_sent INTEGER DEFAULT 0,
      order_status TEXT DEFAULT 'Order Placed',
      start_location TEXT DEFAULT 'New York Logistics Center',
      current_location TEXT DEFAULT 'Processing Facility',
      end_location TEXT DEFAULT 'Customer Delivery Address',
      last_location_update DATETIME DEFAULT CURRENT_TIMESTAMP,
      expected_delivery_date DATETIME,
      delivery_notes TEXT,
      assigned_staff_id TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(customer_id) REFERENCES customers(id) ON DELETE CASCADE,
      FOREIGN KEY(assigned_staff_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id);
    CREATE INDEX IF NOT EXISTS idx_orders_phone_norm ON orders(customer_phone_normalized);
    CREATE INDEX IF NOT EXISTS idx_orders_code ON orders(order_code);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status);
  `);
    // Order Tracking History table
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS order_tracking (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      order_status TEXT NOT NULL,
      location TEXT NOT NULL,
      remarks TEXT,
      is_manual INTEGER DEFAULT 1,
      courier_reference TEXT,
      updated_by_id TEXT,
      updated_by_name TEXT,
      recorded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_order_tracking_order_id ON order_tracking(order_id);
  `);
    // Safe table migration for existing database
    try {
        const existingColumns = exports.db.prepare("PRAGMA table_info(orders)").all().map(c => c.name);
        if (!existingColumns.includes('start_location')) {
            exports.db.exec("ALTER TABLE orders ADD COLUMN start_location TEXT DEFAULT 'New York Logistics Center'");
        }
        if (!existingColumns.includes('end_location')) {
            exports.db.exec("ALTER TABLE orders ADD COLUMN end_location TEXT DEFAULT 'Customer Delivery Address'");
        }
        if (!existingColumns.includes('invoice_sent')) {
            exports.db.exec("ALTER TABLE orders ADD COLUMN invoice_sent INTEGER DEFAULT 0");
            exports.db.exec("UPDATE orders SET invoice_sent = 1 WHERE payment_status = 'Paid'");
        }
        if (!existingColumns.includes('customer_email')) {
            exports.db.exec("ALTER TABLE orders ADD COLUMN customer_email TEXT");
        }
        if (!existingColumns.includes('delivery_address')) {
            exports.db.exec("ALTER TABLE orders ADD COLUMN delivery_address TEXT");
        }
        if (!existingColumns.includes('product_details')) {
            exports.db.exec("ALTER TABLE orders ADD COLUMN product_details TEXT");
        }
        if (!existingColumns.includes('payment_method')) {
            exports.db.exec("ALTER TABLE orders ADD COLUMN payment_method TEXT DEFAULT 'Bank Transfer'");
        }
        if (!existingColumns.includes('deposit_amount')) {
            exports.db.exec("ALTER TABLE orders ADD COLUMN deposit_amount REAL DEFAULT 0");
            exports.db.exec("UPDATE orders SET deposit_amount = CASE WHEN payment_status = 'Paid' THEN order_amount ELSE 0 END");
        }
        if (!existingColumns.includes('due_balance')) {
            exports.db.exec("ALTER TABLE orders ADD COLUMN due_balance REAL DEFAULT 0");
            exports.db.exec("UPDATE orders SET due_balance = MAX(0, order_amount - COALESCE(deposit_amount, 0))");
        }
        if (!existingColumns.includes('shipping_date')) {
            exports.db.exec("ALTER TABLE orders ADD COLUMN shipping_date DATETIME");
        }
    }
    catch (err) {
        console.error('Migration error on orders table:', err);
    }
    // Audit Logs table (Centralized Activity Log)
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      user_name TEXT,
      action TEXT NOT NULL,
      activity_type TEXT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details TEXT,
      previous_data TEXT,
      updated_data TEXT,
      metadata TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
  `);
    try {
        const auditCols = exports.db.prepare('PRAGMA table_info(audit_logs)').all().map((c) => c.name);
        if (!auditCols.includes('activity_type'))
            exports.db.exec("ALTER TABLE audit_logs ADD COLUMN activity_type TEXT");
        if (!auditCols.includes('previous_data'))
            exports.db.exec("ALTER TABLE audit_logs ADD COLUMN previous_data TEXT");
        if (!auditCols.includes('updated_data'))
            exports.db.exec("ALTER TABLE audit_logs ADD COLUMN updated_data TEXT");
        if (!auditCols.includes('metadata'))
            exports.db.exec("ALTER TABLE audit_logs ADD COLUMN metadata TEXT");
        exports.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_type ON audit_logs(activity_type);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
      CREATE INDEX IF NOT EXISTS idx_leads_created_by ON leads(created_by);
      CREATE INDEX IF NOT EXISTS idx_leads_created_at ON leads(created_at);
    `);
    }
    catch (err) {
        console.error('Audit logs column migration note:', err);
    }
    // Web Forms table
    exports.db.exec(`
    CREATE TABLE IF NOT EXISTS web_forms (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      description TEXT,
      source_name TEXT DEFAULT 'Website Form',
      assigned_agent_id TEXT,
      stage_id TEXT DEFAULT 'stg-1',
      fields TEXT NOT NULL,
      theme_color TEXT DEFAULT '#10b981',
      button_text TEXT DEFAULT 'Submit Inquiry',
      success_message TEXT DEFAULT 'Thank you! Your information has been received. Our team will contact you shortly.',
      redirect_url TEXT,
      submission_count INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(assigned_agent_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY(stage_id) REFERENCES funnel_stages(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_web_forms_slug ON web_forms(slug);
    CREATE INDEX IF NOT EXISTS idx_web_forms_active ON web_forms(is_active);
  `);
    // Only seed local sample data immediately if MongoDB is not configured.
    // When MONGODB_URI is configured, connectMongoDB() hydrates SQLite from MongoDB Atlas.
    if (!process.env.MONGODB_URI) {
        seedInitialData();
        ensureSystemPermissions();
    }
}
function ensureSystemPermissions() {
    try {
        const existingRoles = exports.db.prepare('SELECT slug FROM roles').all();
        const roleSet = new Set(existingRoles.map((r) => r.slug));
        if (roleSet.has('admin')) {
            exports.db.prepare("INSERT OR IGNORE INTO role_permissions (id, role_slug, permission) VALUES ('rp-admin-manage_forms', 'admin', 'manage_forms')").run();
            exports.db.prepare("INSERT OR IGNORE INTO role_permissions (id, role_slug, permission) VALUES ('rp-admin-view_employee_analytics', 'admin', 'view_employee_analytics')").run();
        }
        if (roleSet.has('manager')) {
            exports.db.prepare("INSERT OR IGNORE INTO role_permissions (id, role_slug, permission) VALUES ('rp-manager-manage_forms', 'manager', 'manage_forms')").run();
            exports.db.prepare("INSERT OR IGNORE INTO role_permissions (id, role_slug, permission) VALUES ('rp-manager-view_all_leads', 'manager', 'view_all_leads')").run();
            exports.db.prepare("INSERT OR IGNORE INTO role_permissions (id, role_slug, permission) VALUES ('rp-manager-view_employee_analytics', 'manager', 'view_employee_analytics')").run();
        }
        if (roleSet.has('agent')) {
            exports.db.prepare("INSERT OR IGNORE INTO role_permissions (id, role_slug, permission) VALUES ('rp-agent-view_analytics', 'agent', 'view_analytics')").run();
        }
        // Backfill newly added order billing/deposit columns & currency symbols after MongoDB hydration
        exports.db.exec("UPDATE orders SET deposit_amount = CASE WHEN payment_status = 'Paid' THEN order_amount ELSE 0 END WHERE deposit_amount IS NULL");
        exports.db.exec("UPDATE orders SET due_balance = MAX(0, order_amount - COALESCE(deposit_amount, 0)) WHERE due_balance IS NULL");
        const rupeeChar = '\u20B9';
        exports.db.prepare("UPDATE web_forms SET fields = REPLACE(fields, ?, '$') WHERE fields LIKE ?").run(rupeeChar, `%${rupeeChar}%`);
    }
    catch (permErr) {
        console.error('Role permission sync note:', permErr);
    }
}
// Function to normalize phone numbers for robust search
function normalizePhone(phone) {
    if (!phone)
        return '';
    // Strip all non-digit characters
    const digits = phone.replace(/\D/g, '');
    // If starts with 1 (US / North America) and length 11, take last 10 digits
    if (digits.length === 11 && digits.startsWith('1')) {
        return digits.slice(-10);
    }
    // If starts with 91 (India) and length > 10, take last 10 digits for flexible matching
    if (digits.length > 10 && digits.startsWith('91')) {
        return digits.slice(-10);
    }
    return digits;
}
function seedInitialData() {
    // Roles & Permissions Seeding
    const existingRoles = exports.db.prepare('SELECT count(*) as count FROM roles').get();
    if (existingRoles.count === 0) {
        const defaultRoles = [
            {
                id: 'role-admin',
                name: 'Administrator',
                slug: 'admin',
                description: 'Super-user with unrestricted access to all operations, security configurations, analytics, and data.',
                color: '#059669', // Emerald
                is_system: 1,
                permissions: exports.AVAILABLE_PERMISSIONS.map(p => p.id)
            },
            {
                id: 'role-manager',
                name: 'Sales Manager',
                slug: 'manager',
                description: 'Supervises sales pipelines, team assignments, customer accounts, and order tracking checkpoints.',
                color: '#0d9488', // Teal
                is_system: 1,
                permissions: [
                    'view_analytics', 'view_leads', 'view_all_leads', 'create_leads', 'edit_leads',
                    'convert_leads', 'bulk_actions', 'view_pipeline', 'move_pipeline_stages',
                    'manage_stages', 'view_orders', 'create_orders', 'update_order_location',
                    'view_customers', 'edit_customers', 'manage_followups', 'manage_forms'
                ]
            },
            {
                id: 'role-agent',
                name: 'Sales Agent',
                slug: 'agent',
                description: 'Front-line sales representative handling assigned leads, follow-ups, and lead-to-customer conversion.',
                color: '#64748b', // Slate
                is_system: 1,
                permissions: [
                    'view_analytics', 'view_leads', 'create_leads', 'edit_leads', 'convert_leads',
                    'view_pipeline', 'move_pipeline_stages', 'view_orders',
                    'view_customers', 'manage_followups'
                ]
            }
        ];
        const insertRole = exports.db.prepare(`
      INSERT INTO roles (id, name, slug, description, color, is_system)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
        const insertPerm = exports.db.prepare(`
      INSERT OR IGNORE INTO role_permissions (id, role_slug, permission)
      VALUES (?, ?, ?)
    `);
        for (const r of defaultRoles) {
            insertRole.run(r.id, r.name, r.slug, r.description, r.color, r.is_system);
            for (const p of r.permissions) {
                insertPerm.run(`rp-${r.slug}-${p}`, r.slug, p);
            }
        }
    }
    // Check if users already exist
    const existingUsers = exports.db.prepare('SELECT count(*) as count FROM users').get();
    if (existingUsers.count === 0) {
        const salt = bcryptjs_1.default.genSaltSync(10);
        const adminPassword = bcryptjs_1.default.hashSync('admin123', salt);
        const managerPassword = bcryptjs_1.default.hashSync('manager123', salt);
        const agentPassword = bcryptjs_1.default.hashSync('agent123', salt);
        const insertUser = exports.db.prepare(`
      INSERT INTO users (id, name, email, password, role, phone, avatar)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
        insertUser.run('usr-admin-1', 'John Davis (Admin)', 'admin@crmx.io', adminPassword, 'admin', '+1 (555) 019-2831', 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150');
        insertUser.run('usr-mgr-1', 'Sarah Jenkins (Sales Head)', 'manager@crmx.io', managerPassword, 'manager', '+1 (555) 014-9283', 'https://images.unsplash.com/photo-1580489944761-15a19d654956?w=150');
        insertUser.run('usr-agt-1', 'Alex Turner (Senior Agent)', 'agent@crmx.io', agentPassword, 'agent', '+1 (555) 017-8294', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150');
        insertUser.run('usr-agt-2', 'Emma Wilson (Agent)', 'emma@crmx.io', agentPassword, 'agent', '+1 (555) 016-3728', 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150');
    }
    // Default lead tags
    const existingTags = exports.db.prepare('SELECT count(*) as count FROM tags').get();
    if (existingTags.count === 0) {
        const insertTag = exports.db.prepare('INSERT INTO tags (id, name, color) VALUES (?, ?, ?)');
        insertTag.run('tag-hot', 'Hot Lead', '#ef4444');
        insertTag.run('tag-warm', 'Warm Lead', '#f59e0b');
        insertTag.run('tag-cold', 'Cold Lead', '#3b82f6');
    }
    // Lead Sources
    const existingSources = exports.db.prepare('SELECT count(*) as count FROM lead_sources').get();
    if (existingSources.count === 0) {
        const sources = [
            { id: 'src-1', name: 'Manual Entry', icon: 'UserPlus' },
            { id: 'src-2', name: 'Website', icon: 'Globe' },
            { id: 'src-3', name: 'Meta Lead Ads', icon: 'Target' },
            { id: 'src-4', name: 'Facebook', icon: 'Facebook' },
            { id: 'src-5', name: 'Instagram', icon: 'Instagram' },
            { id: 'src-6', name: 'WhatsApp', icon: 'MessageCircle' },
            { id: 'src-7', name: 'Phone Call', icon: 'Phone' },
            { id: 'src-8', name: 'Referral', icon: 'Users' },
            { id: 'src-9', name: 'Other', icon: 'Tag' }
        ];
        const insertSource = exports.db.prepare('INSERT INTO lead_sources (id, name, icon) VALUES (?, ?, ?)');
        for (const s of sources) {
            insertSource.run(s.id, s.name, s.icon);
        }
    }
    // Funnel Stages
    const existingStages = exports.db.prepare('SELECT count(*) as count FROM funnel_stages').get();
    if (existingStages.count === 0) {
        const stages = [
            { id: 'stg-1', name: 'New Lead', order_index: 1, color: '#3b82f6' },
            { id: 'stg-2', name: 'Contact Pending', order_index: 2, color: '#6366f1' },
            { id: 'stg-3', name: 'Contacted', order_index: 3, color: '#8b5cf6' },
            { id: 'stg-4', name: 'Interested', order_index: 4, color: '#06b6d4' },
            { id: 'stg-5', name: 'Follow-up Required', order_index: 5, color: '#eab308' },
            { id: 'stg-6', name: 'Qualified', order_index: 6, color: '#10b981' },
            { id: 'stg-7', name: 'Proposal/Quotation Sent', order_index: 7, color: '#f97316' },
            { id: 'stg-8', name: 'Negotiation', order_index: 8, color: '#ec4899' },
            { id: 'stg-9', name: 'Confirmed', order_index: 9, color: '#14b8a6' },
            { id: 'stg-10', name: 'Converted', order_index: 10, color: '#22c55e' },
            { id: 'stg-11', name: 'Lost', order_index: 11, color: '#ef4444' }
        ];
        const insertStage = exports.db.prepare('INSERT INTO funnel_stages (id, name, order_index, color) VALUES (?, ?, ?, ?)');
        for (const stg of stages) {
            insertStage.run(stg.id, stg.name, stg.order_index, stg.color);
        }
    }
    // Sample Leads & Customers & Orders if empty
    const leadCount = exports.db.prepare('SELECT count(*) as count FROM leads').get();
    if (leadCount.count === 0) {
        // 1. Seed Converted Customer with original lead
        const custId = 'cust-101';
        const custPhone = '+1 (555) 234-5678';
        const normPhone = normalizePhone(custPhone);
        exports.db.prepare(`
      INSERT INTO customers (id, customer_code, name, phone, phone_normalized, email, company, city, address, assigned_agent_id, total_orders, total_order_value, latest_order_date, latest_order_status, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?)
    `).run(custId, 'CUST-001', 'Robert Miller', custPhone, normPhone, 'robert@millerenterprises.com', 'Miller Global Enterprises', 'New York', '742 Evergreen Terrace, New York, NY', 'usr-agt-1', 2, 85000, 'In Transit', 'usr-admin-1');
        // Linked Lead
        const leadId1 = 'lead-101';
        exports.db.prepare(`
      INSERT INTO leads (id, lead_code, customer_name, phone, phone_normalized, email, company_name, city, lead_source, assigned_agent_id, stage_id, priority, conversion_likelihood, estimated_deal_value, is_converted, converted_customer_id, converted_at, converted_by, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?, ?)
    `).run(leadId1, 'LD-1001', 'Robert Miller', custPhone, normPhone, 'robert@millerenterprises.com', 'Miller Global Enterprises', 'New York', 'Website', 'usr-agt-1', 'stg-10', 'High', 'High', 85000, 1, custId, 'usr-admin-1', 'Converted after product demo and commercial pricing sign-off.', 'usr-admin-1');
        // Update customer linked_lead_id
        exports.db.prepare('UPDATE customers SET linked_lead_id = ? WHERE id = ?').run(leadId1, custId);
        // Activity for Lead 1
        exports.db.prepare(`
      INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, outcome, user_id, user_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run('act-1', leadId1, 'status_change', 'Lead Converted to Customer', 'Customer account CUST-001 created successfully', 'Converted', 'usr-admin-1', 'John Davis (Admin)');
        // 2. Orders for Customer 1
        const order1Id = 'ord-5001';
        exports.db.prepare(`
      INSERT INTO orders (id, order_code, customer_id, customer_name, customer_phone, customer_phone_normalized, product_name, quantity, order_amount, payment_status, invoice_sent, order_status, start_location, current_location, end_location, assigned_staff_id, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(order1Id, 'ORD-5001', custId, 'Robert Miller', custPhone, normPhone, 'Enterprise CRM Suite Annual License', 1, 60000, 'Paid', 1, 'In Transit', 'New York Logistics Center (Warehouse A)', 'Chicago Distribution Center', '742 Evergreen Terrace, New York, NY (Customer Address)', 'usr-agt-1', 'usr-admin-1');
        // Order 1 tracking
        exports.db.prepare(`
      INSERT INTO order_tracking (id, order_id, order_status, location, remarks, updated_by_id, updated_by_name)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run('trk-1', order1Id, 'Order Placed', 'New York Logistics Center (Warehouse A)', 'Contract approved, package packed at origin warehouse.', 'usr-admin-1', 'John Davis');
        exports.db.prepare(`
      INSERT INTO order_tracking (id, order_id, order_status, location, remarks, updated_by_id, updated_by_name)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run('trk-2', order1Id, 'In Transit', 'Chicago Distribution Center', 'Server hardware & security keys reached transit checkpoint.', 'usr-admin-1', 'John Davis');
        const order2Id = 'ord-5002';
        exports.db.prepare(`
      INSERT INTO orders (id, order_code, customer_id, customer_name, customer_phone, customer_phone_normalized, product_name, quantity, order_amount, payment_status, invoice_sent, order_status, start_location, current_location, end_location, assigned_staff_id, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(order2Id, 'ORD-5002', custId, 'Robert Miller', custPhone, normPhone, 'Dedicated Cloud Backup Addon', 1, 25000, 'Partial', 0, 'Confirmed', 'Austin Tech Logistics Depot', 'Boston Fulfillment Hub', 'Suite 400, 100 Broadway, New York, NY (Corporate Office)', 'usr-agt-1', 'usr-admin-1');
        exports.db.prepare(`
      INSERT INTO order_tracking (id, order_id, order_status, location, remarks, updated_by_id, updated_by_name)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run('trk-3', order2Id, 'Confirmed', 'Boston Fulfillment Hub', 'Cloud provisioning verified and activation scheduled.', 'usr-admin-1', 'John Davis');
        // 3. Active Leads in Different Stages
        const activeLeads = [
            {
                id: 'lead-102',
                code: 'LD-1002',
                name: 'David Clark',
                phone: '+1 (555) 345-6789',
                email: 'david@apexlogistics.com',
                company: 'Apex Logistics',
                city: 'Chicago',
                source: 'Meta Lead Ads',
                stage: 'stg-1', // New Lead
                priority: 'High',
                likelihood: 'High',
                deal: 45000,
                notes: 'Inquired from Facebook lead form about ERP integration.'
            },
            {
                id: 'lead-103',
                code: 'LD-1003',
                name: 'Emily Watson',
                phone: '+1 (555) 456-7890',
                email: 'emily@technovaresolutions.com',
                company: 'Technovare Solutions',
                city: 'San Francisco',
                source: 'WhatsApp',
                stage: 'stg-4', // Interested
                priority: 'Urgent',
                likelihood: 'High',
                deal: 120000,
                notes: 'Requested complete quotation for 25 sales agent seats.'
            },
            {
                id: 'lead-104',
                code: 'LD-1004',
                name: 'Michael Taylor',
                phone: '+1 (555) 567-8901',
                email: 'michael@taylormfg.com',
                company: 'Taylor Manufacturing',
                city: 'Austin',
                source: 'Phone Call',
                stage: 'stg-5', // Follow-up Required
                priority: 'Medium',
                likelihood: 'Medium',
                deal: 35000,
                notes: 'Callback scheduled for tomorrow morning 11 AM.'
            },
            {
                id: 'lead-105',
                code: 'LD-1005',
                name: 'Olivia Harris',
                phone: '+1 (555) 678-9012',
                email: 'olivia@harrishealth.com',
                company: 'Harris Healthcare Systems',
                city: 'Seattle',
                source: 'Referral',
                stage: 'stg-7', // Proposal Sent
                priority: 'High',
                likelihood: 'High',
                deal: 95000,
                notes: 'Formal proposal sent via email. Review meeting scheduled.'
            },
            {
                id: 'lead-106',
                code: 'LD-1006',
                name: 'James Anderson',
                phone: '+1 (555) 789-0123',
                email: 'james@andersonco.com',
                company: 'Anderson & Co. Global',
                city: 'Boston',
                source: 'Manual Entry',
                stage: 'stg-3', // Contacted
                priority: 'Low',
                likelihood: 'Low',
                deal: 18000,
                notes: 'Contacted; budget constraints reported. Re-checking next week.'
            }
        ];
        const today = new Date().toISOString();
        const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
        const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
        for (let i = 0; i < activeLeads.length; i++) {
            const al = activeLeads[i];
            const pNorm = normalizePhone(al.phone);
            // Diversify dates: 2 for today, 1 for yesterday (overdue), remainder for tomorrow (upcoming)
            const followupDate = i < 2 ? today : (al.id === 'lead-104' ? yesterday : tomorrow);
            exports.db.prepare(`
        INSERT INTO leads (id, lead_code, customer_name, phone, phone_normalized, email, company_name, city, lead_source, assigned_agent_id, stage_id, priority, conversion_likelihood, estimated_deal_value, next_followup_at, notes, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(al.id, al.code, al.name, al.phone, pNorm, al.email, al.company, al.city, al.source, 'usr-agt-1', al.stage, al.priority, al.likelihood, al.deal, followupDate, al.notes, 'usr-admin-1');
            // Initial activity
            exports.db.prepare(`
        INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, user_id, user_name)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(`act-${al.id}`, al.id, 'call', 'Initial Discovery Call', al.notes, 'usr-agt-1', 'Alex Turner (Senior Agent)');
            // Add a follow-up
            exports.db.prepare(`
        INSERT INTO follow_ups (id, lead_id, assigned_user_id, scheduled_at, purpose, notes, status, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(`fup-${al.id}`, al.id, 'usr-agt-1', followupDate, `Follow-up with ${al.name}`, al.notes, 'pending', 'usr-admin-1');
        }
    }
    // Seed Default Public Lead Capture Form if none exist
    const existingForms = exports.db.prepare('SELECT count(*) as count FROM web_forms').get();
    if (existingForms.count === 0) {
        const defaultFields = [
            { id: 'field_name', label: 'Full Name', type: 'text', placeholder: 'e.g. Jane Doe', required: true, mapToLeadField: 'customer_name' },
            { id: 'field_phone', label: 'Phone Number', type: 'phone', placeholder: '+1 (555) 234-5678', required: true, mapToLeadField: 'phone' },
            { id: 'field_email', label: 'Business Email', type: 'email', placeholder: 'jane@company.com', required: true, mapToLeadField: 'email' },
            { id: 'field_company', label: 'Company / Organization', type: 'text', placeholder: 'Acme Corporation', required: false, mapToLeadField: 'company_name' },
            { id: 'field_city', label: 'City / Region', type: 'text', placeholder: 'San Francisco, CA', required: false, mapToLeadField: 'city' },
            { id: 'field_budget', label: 'Estimated Deal / Budget ($)', type: 'number', placeholder: '15000', required: false, mapToLeadField: 'estimated_deal_value' },
            { id: 'field_service', label: 'Interested Solution', type: 'select', placeholder: 'Select solution...', required: false, options: ['Enterprise CRM Suite', 'Cloud Data Migration', 'API & ERP Integration', 'Sales Pipeline Automation', 'Dedicated Account Support'] },
            { id: 'field_notes', label: 'Project Scope & Requirements', type: 'textarea', placeholder: 'Tell us about your team size, current sales workflow, and timeline...', required: false, mapToLeadField: 'notes' }
        ];
        exports.db.prepare(`
      INSERT INTO web_forms (id, title, slug, description, source_name, assigned_agent_id, stage_id, fields, theme_color, button_text, success_message, submission_count, is_active, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('form-demo-quote', 'Enterprise Consultation & Quote Request', 'consultation-quote', 'Fill out the details below to receive a personalized CRM consultation and customized pricing proposal from our enterprise team.', 'Website Contact Form', 'usr-agt-1', 'stg-1', JSON.stringify(defaultFields), '#10b981', 'Request Free Consultation', 'Thank you! Your inquiry has been received. One of our enterprise solutions experts will reach out to you within 24 hours.', 0, 1, 'usr-admin-1');
    }
    else {
        try {
            const rupeeChar = '\u20B9';
            exports.db.prepare("UPDATE web_forms SET fields = REPLACE(fields, ?, '$') WHERE fields LIKE ?").run(rupeeChar, `%${rupeeChar}%`);
        }
        catch { }
    }
}
