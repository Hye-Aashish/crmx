"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getAnalytics = exports.globalSearch = exports.updateFollowUpTags = exports.createFollowUp = exports.rescheduleFollowUp = exports.completeFollowUp = exports.getFollowUps = exports.updateOrderLocationAndStatus = exports.createOrder = exports.getOrderById = exports.getOrders = exports.updateCustomer = exports.createCustomer = exports.getCustomerById = exports.getCustomers = exports.convertLeadToCustomer = exports.importLeads = exports.deleteLead = exports.bulkStatusUpdate = exports.bulkAssignLeads = exports.addLeadActivity = exports.updateLeadStage = exports.updateLeadTags = exports.updateLead = exports.createLead = exports.getLeadById = exports.getLeads = exports.reorderFunnelStages = exports.deleteFunnelStage = exports.updateFunnelStage = exports.createFunnelStage = exports.getFunnelStages = exports.deleteTag = exports.updateTag = exports.createTag = exports.getTags = exports.createSource = exports.getSources = exports.deleteRole = exports.updateRole = exports.updateRolePermissions = exports.createRole = exports.getAvailablePermissions = exports.getRoles = exports.deleteUser = exports.updateUserRole = exports.createUser = exports.getUsers = exports.getMe = exports.login = void 0;
exports.toggleFormStatus = exports.deleteForm = exports.updateForm = exports.createForm = exports.getFormById = exports.getForms = exports.submitPublicForm = exports.getPublicForm = void 0;
const database_1 = require("../config/database");
const auth_1 = require("../middleware/auth");
const mongodb_1 = require("../config/mongodb");
const realtimeService_1 = require("../services/realtimeService");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const VALID_PERMISSION_IDS = new Set(database_1.AVAILABLE_PERMISSIONS.map((p) => p.id));
function sanitizePermissions(permissions) {
    if (!Array.isArray(permissions))
        return [];
    return Array.from(new Set(permissions
        .filter((p) => typeof p === 'string' && VALID_PERMISSION_IDS.has(p))));
}
function paramId(value) {
    if (Array.isArray(value))
        return value[0] || '';
    return value || '';
}
function denyLeadAccess(res) {
    return res.status(403).json({ error: 'Unauthorized to access this lead' });
}
function assertLeadAccess(user, lead, res) {
    if ((0, auth_1.canViewAllLeads)(user))
        return true;
    if ((lead.assigned_agent_id && lead.assigned_agent_id === user?.id) ||
        (!lead.assigned_agent_id && lead.created_by && lead.created_by === user?.id)) {
        return true;
    }
    denyLeadAccess(res);
    return false;
}
function assertCustomerAccess(user, customer, res) {
    if ((0, auth_1.canViewAllLeads)(user))
        return true;
    if ((customer.assigned_agent_id && customer.assigned_agent_id === user?.id) ||
        (!customer.assigned_agent_id && customer.created_by && customer.created_by === user?.id)) {
        return true;
    }
    res.status(403).json({ error: 'Unauthorized to access this customer' });
    return false;
}
function assertOrderAccess(user, order, res) {
    if ((0, auth_1.canViewAllLeads)(user))
        return true;
    if ((order.assigned_staff_id && order.assigned_staff_id === user?.id) ||
        (order.created_by && order.created_by === user?.id)) {
        return true;
    }
    if (order.customer_id) {
        const cust = database_1.db
            .prepare('SELECT assigned_agent_id FROM customers WHERE id = ?')
            .get(order.customer_id);
        if (cust?.assigned_agent_id === user?.id)
            return true;
    }
    res.status(403).json({ error: 'Unauthorized to access this order' });
    return false;
}
function isSafeSqlId(id) {
    return /^[a-zA-Z0-9_-]+$/.test(id);
}
function countActiveAdmins() {
    return database_1.db.prepare(`SELECT count(*) as count FROM users WHERE role = 'admin' AND (status IS NULL OR status = 'active')`).get().count;
}
// --- HELPER FUNCTIONS ---
function getTagsForLeadIds(leadIds) {
    const map = {};
    if (!leadIds.length)
        return map;
    const placeholders = leadIds.map(() => '?').join(',');
    const rows = database_1.db.prepare(`
    SELECT lt.lead_id, t.id, t.name, t.color
    FROM lead_tags lt
    JOIN tags t ON t.id = lt.tag_id
    WHERE lt.lead_id IN (${placeholders}) AND t.is_active = 1
    ORDER BY t.name ASC
  `).all(...leadIds);
    for (const row of rows) {
        if (!map[row.lead_id])
            map[row.lead_id] = [];
        map[row.lead_id].push({ id: row.id, name: row.name, color: row.color });
    }
    return map;
}
function setLeadTags(leadId, tagIds) {
    if (tagIds === undefined)
        return;
    const uniqueIds = Array.from(new Set((tagIds || []).filter(Boolean)));
    database_1.db.prepare('DELETE FROM lead_tags WHERE lead_id = ?').run(leadId);
    (0, mongodb_1.deleteRecordsFromMongoWhere)('lead_tags', { lead_id: leadId });
    const insert = database_1.db.prepare('INSERT OR IGNORE INTO lead_tags (id, lead_id, tag_id) VALUES (?, ?, ?)');
    for (const tagId of uniqueIds) {
        const exists = database_1.db.prepare('SELECT id FROM tags WHERE id = ? AND is_active = 1').get(tagId);
        if (!exists)
            continue;
        insert.run(`lt-${leadId}-${tagId}`, leadId, tagId);
        (0, mongodb_1.syncRecordToMongo)('lead_tags', { id: `lt-${leadId}-${tagId}`, lead_id: leadId, tag_id: tagId });
    }
}
function getTagsForFollowUps(followups) {
    const map = {};
    if (!followups.length)
        return map;
    const fupIds = followups.map((f) => f.id);
    const leadIds = Array.from(new Set(followups.map((f) => f.lead_id).filter(Boolean)));
    // 1. Direct tags attached to follow-up
    const fupPlaceholders = fupIds.map(() => '?').join(',');
    const fupRows = database_1.db.prepare(`
    SELECT ft.follow_up_id, t.id, t.name, t.color
    FROM follow_up_tags ft
    JOIN tags t ON t.id = ft.tag_id
    WHERE ft.follow_up_id IN (${fupPlaceholders}) AND t.is_active = 1
    ORDER BY t.name ASC
  `).all(...fupIds);
    for (const row of fupRows) {
        if (!map[row.follow_up_id])
            map[row.follow_up_id] = [];
        map[row.follow_up_id].push({ id: row.id, name: row.name, color: row.color });
    }
    // 2. Inherit / synchronize tags from the linked lead
    if (leadIds.length > 0) {
        const leadMap = getTagsForLeadIds(leadIds);
        for (const f of followups) {
            if (f.lead_id && leadMap[f.lead_id]) {
                const existing = map[f.id] || [];
                const existingIds = new Set(existing.map((t) => t.id));
                for (const lt of leadMap[f.lead_id]) {
                    if (!existingIds.has(lt.id)) {
                        existing.push(lt);
                        existingIds.add(lt.id);
                    }
                }
                map[f.id] = existing;
            }
        }
    }
    return map;
}
function setFollowUpTags(followUpId, tagIds, leadId) {
    if (tagIds === undefined)
        return;
    const uniqueIds = Array.from(new Set((tagIds || []).filter(Boolean)));
    database_1.db.prepare('DELETE FROM follow_up_tags WHERE follow_up_id = ?').run(followUpId);
    (0, mongodb_1.deleteRecordsFromMongoWhere)('follow_up_tags', { follow_up_id: followUpId });
    const insertFupTag = database_1.db.prepare('INSERT OR IGNORE INTO follow_up_tags (id, follow_up_id, tag_id) VALUES (?, ?, ?)');
    for (const tagId of uniqueIds) {
        const exists = database_1.db.prepare('SELECT id FROM tags WHERE id = ? AND is_active = 1').get(tagId);
        if (!exists)
            continue;
        const ftId = `ft-${followUpId}-${tagId}`;
        insertFupTag.run(ftId, followUpId, tagId);
        (0, mongodb_1.syncRecordToMongo)('follow_up_tags', { id: ftId, follow_up_id: followUpId, tag_id: tagId });
    }
    // Also keep linked lead's tags in sync so all views (Leads, Kanban, Pipeline) stay unified
    if (leadId) {
        setLeadTags(leadId, uniqueIds);
    }
}
function generateCode(prefix, table, column) {
    const row = database_1.db.prepare(`SELECT COUNT(*) as count FROM ${table}`).get();
    const num = (row.count + 1).toString().padStart(4, '0');
    const code = `${prefix}-${num}`;
    // Ensure uniqueness
    const exists = database_1.db.prepare(`SELECT id FROM ${table} WHERE ${column} = ?`).get(code);
    if (exists) {
        return `${prefix}-${Math.floor(1000 + Math.random() * 9000)}`;
    }
    return code;
}
function logAudit(userId, userName, action, entityType, entityId, details, options) {
    try {
        const inferredType = options?.activityType ||
            (action === 'CREATE_LEAD' || action === 'IMPORT_LEADS' || action === 'CAPTURE_LEAD'
                ? 'lead_created'
                : action === 'STAGE_CHANGE'
                    ? 'stage_changed'
                    : action === 'CONVERT_LEAD'
                        ? 'lead_converted'
                        : action === 'DELETE_LEAD'
                            ? 'lead_deleted'
                            : action === 'CREATE_ORDER'
                                ? 'order_created'
                                : action === 'UPDATE_ORDER_LOCATION'
                                    ? 'order_updated'
                                    : action.toLowerCase());
        (0, realtimeService_1.recordCentralActivity)({
            userId,
            userName,
            userRole: options?.userRole,
            action,
            activityType: inferredType,
            entityType,
            entityId,
            description: details,
            previousData: options?.previousData,
            updatedData: options?.updatedData,
            metadata: options?.metadata
        });
        // Automatically sync updated or created entity to MongoDB Atlas
        const tableMap = {
            lead: 'leads',
            customer: 'customers',
            order: 'orders',
            user: 'users',
            role: 'roles',
            funnel_stage: 'funnel_stages',
            follow_up: 'follow_ups',
            lead_activity: 'lead_activities',
            web_form: 'web_forms'
        };
        const targetTable = tableMap[entityType];
        if (targetTable && typeof entityId === 'string') {
            if (action.startsWith('DELETE')) {
                (0, mongodb_1.deleteRecordFromMongo)(targetTable, entityId);
            }
            else {
                const updatedRow = database_1.db.prepare(`SELECT * FROM ${targetTable} WHERE id = ?`).get(entityId);
                if (updatedRow) {
                    (0, mongodb_1.syncRecordToMongo)(targetTable, updatedRow);
                }
            }
        }
    }
    catch (err) {
        console.error('Audit log error:', err);
    }
}
// ================= AUTH CONTROLLERS =================
const login = (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }
    const user = database_1.db.prepare('SELECT * FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))').get(email);
    if (!user) {
        return res.status(401).json({ error: 'Invalid email or password' });
    }
    if (user.status && user.status !== 'active') {
        return res.status(403).json({ error: 'Account is inactive. Contact an administrator.' });
    }
    const valid = bcryptjs_1.default.compareSync(password, user.password);
    if (!valid) {
        return res.status(401).json({ error: 'Invalid email or password' });
    }
    const { generateToken } = require('../middleware/auth');
    const token = generateToken({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
    });
    const perms = database_1.db.prepare('SELECT permission FROM role_permissions WHERE role_slug = ?').all(user.role);
    const { password: _, ...userWithoutPassword } = user;
    userWithoutPassword.permissions = perms.map((p) => p.permission);
    (0, realtimeService_1.touchUserPresence)({ id: user.id, name: user.name, role: user.role }, 'Logged into CRMX', 'login', true);
    logAudit(user.id, user.name, 'USER_LOGIN', 'user', user.id, `${user.name} logged into CRMX`, {
        activityType: 'login',
        userRole: user.role
    });
    return res.json({ token, user: userWithoutPassword });
};
exports.login = login;
const getMe = (req, res) => {
    if (!req.user)
        return res.status(401).json({ error: 'Unauthenticated' });
    const user = database_1.db.prepare('SELECT id, name, email, role, phone, avatar, status, department, designation FROM users WHERE id = ?').get(req.user.id);
    if (!user)
        return res.status(404).json({ error: 'User not found' });
    const perms = database_1.db.prepare('SELECT permission FROM role_permissions WHERE role_slug = ?').all(user.role);
    user.permissions = perms.map(p => p.permission);
    return res.json(user);
};
exports.getMe = getMe;
// ================= USERS & AGENTS CONTROLLERS =================
const getUsers = (req, res) => {
    // Full directory (email/phone) only for user managers; others get assignee directory
    if ((0, auth_1.hasPermission)(req.user, 'manage_users')) {
        const users = database_1.db
            .prepare('SELECT id, name, email, role, phone, avatar, status, created_at FROM users ORDER BY name ASC')
            .all();
        return res.json(users);
    }
    const directory = database_1.db
        .prepare(`SELECT id, name, role, avatar, status FROM users
       WHERE (status IS NULL OR status = 'active')
       ORDER BY name ASC`)
        .all();
    return res.json(directory);
};
exports.getUsers = getUsers;
const createUser = (req, res) => {
    const { name, email, password, role, phone } = req.body;
    if (!name || !email || !password || !role) {
        return res.status(400).json({ error: 'Name, email, password, and role are required' });
    }
    if (typeof password !== 'string' || password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }
    const roleExists = database_1.db.prepare('SELECT slug FROM roles WHERE slug = ?').get(role);
    if (!roleExists) {
        return res.status(400).json({ error: `Role '${role}' does not exist` });
    }
    const existing = database_1.db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
        return res.status(400).json({ error: 'User with this email already exists' });
    }
    const id = `usr-${Date.now()}`;
    const hashedPassword = bcryptjs_1.default.hashSync(password, 10);
    database_1.db.prepare(`
    INSERT INTO users (id, name, email, password, role, phone, avatar)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, name, email, hashedPassword, role, phone || '', `https://api.dicebear.com/7.x/avataaars/svg?seed=${name}`);
    logAudit(req.user?.id, req.user?.name, 'CREATE_USER', 'user', id, `Created user ${name} with role ${role}`);
    return res.status(201).json({ message: 'User created successfully', id });
};
exports.createUser = createUser;
const updateUserRole = (req, res) => {
    const id = paramId(req.params.id);
    const { role } = req.body;
    if (!role) {
        return res.status(400).json({ error: 'Role is required' });
    }
    const user = database_1.db.prepare('SELECT id, name, role FROM users WHERE id = ?').get(id);
    if (!user) {
        return res.status(404).json({ error: 'User not found' });
    }
    const roleExists = database_1.db.prepare('SELECT slug FROM roles WHERE slug = ?').get(role);
    if (!roleExists) {
        return res.status(400).json({ error: `Role '${role}' does not exist` });
    }
    if (user.role === 'admin' && role !== 'admin' && countActiveAdmins() <= 1) {
        return res.status(400).json({ error: 'Cannot demote the last active administrator.' });
    }
    database_1.db.prepare('UPDATE users SET role = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(role, id);
    logAudit(req.user?.id, req.user?.name, 'UPDATE_USER_ROLE', 'user', id, `Changed role of user ${user.name} to ${role}`);
    return res.json({ message: 'User role updated successfully' });
};
exports.updateUserRole = updateUserRole;
const deleteUser = (req, res) => {
    const id = paramId(req.params.id);
    if (req.user?.id === id) {
        return res.status(400).json({ error: 'You cannot delete your own account.' });
    }
    const user = database_1.db.prepare('SELECT id, name, role, status FROM users WHERE id = ?').get(id);
    if (!user) {
        return res.status(404).json({ error: 'User not found' });
    }
    if (user.role === 'admin' && countActiveAdmins() <= 1) {
        return res.status(400).json({ error: 'Cannot delete the last active administrator.' });
    }
    database_1.db.prepare('DELETE FROM users WHERE id = ?').run(id);
    (0, mongodb_1.deleteRecordFromMongo)('users', id);
    logAudit(req.user?.id, req.user?.name, 'DELETE_USER', 'user', id, `Deleted user ${user.name}`);
    return res.json({ message: 'User deleted successfully' });
};
exports.deleteUser = deleteUser;
// ================= ROLES & PERMISSIONS CONTROLLERS =================
const getRoles = (req, res) => {
    const roles = database_1.db.prepare('SELECT * FROM roles ORDER BY is_system DESC, name ASC').all();
    const perms = database_1.db.prepare('SELECT role_slug, permission FROM role_permissions').all();
    const userCounts = database_1.db.prepare('SELECT role, COUNT(*) as count FROM users GROUP BY role').all();
    const countMap = {};
    for (const uc of userCounts) {
        countMap[uc.role] = uc.count;
    }
    const permMap = {};
    for (const p of perms) {
        if (!permMap[p.role_slug])
            permMap[p.role_slug] = [];
        permMap[p.role_slug].push(p.permission);
    }
    const result = roles.map(r => ({
        ...r,
        permissions: permMap[r.slug] || [],
        user_count: countMap[r.slug] || 0
    }));
    return res.json(result);
};
exports.getRoles = getRoles;
const getAvailablePermissions = (req, res) => {
    return res.json(database_1.AVAILABLE_PERMISSIONS);
};
exports.getAvailablePermissions = getAvailablePermissions;
const createRole = (req, res) => {
    const { name, slug, description, color, permissions } = req.body;
    if (!name || !name.trim()) {
        return res.status(400).json({ error: 'Role name is required' });
    }
    let finalSlug = slug ? slug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') : name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    if (!finalSlug) {
        finalSlug = `role_${Date.now()}`;
    }
    const existing = database_1.db.prepare('SELECT id FROM roles WHERE slug = ?').get(finalSlug);
    if (existing) {
        return res.status(400).json({ error: `A role with identifier '${finalSlug}' already exists.` });
    }
    const id = `role-${Date.now()}`;
    const roleColor = color || '#10b981';
    database_1.db.prepare(`
    INSERT INTO roles (id, name, slug, description, color, is_system)
    VALUES (?, ?, ?, ?, ?, 0)
  `).run(id, name.trim(), finalSlug, description || '', roleColor);
    const cleanPerms = sanitizePermissions(permissions);
    if (cleanPerms.length > 0) {
        const insertPerm = database_1.db.prepare(`
      INSERT OR IGNORE INTO role_permissions (id, role_slug, permission)
      VALUES (?, ?, ?)
    `);
        for (const p of cleanPerms) {
            const rpId = `rp-${finalSlug}-${p}`;
            insertPerm.run(rpId, finalSlug, p);
            (0, mongodb_1.syncRecordToMongo)('role_permissions', { id: rpId, role_slug: finalSlug, permission: p });
        }
    }
    logAudit(req.user?.id, req.user?.name, 'CREATE_ROLE', 'role', id, `Created role '${name}' (${finalSlug})`);
    return res.status(201).json({ message: 'Role created successfully', id, slug: finalSlug });
};
exports.createRole = createRole;
const updateRolePermissions = (req, res) => {
    const { id } = req.params;
    const { permissions } = req.body;
    const role = database_1.db.prepare('SELECT * FROM roles WHERE id = ? OR slug = ?').get(id, id);
    if (!role) {
        return res.status(404).json({ error: 'Role not found' });
    }
    if (role.slug === 'admin') {
        return res.status(400).json({ error: 'Administrator role retains all permissions permanently.' });
    }
    if (!Array.isArray(permissions)) {
        return res.status(400).json({ error: 'Permissions must be an array of strings' });
    }
    const cleanPerms = sanitizePermissions(permissions);
    const syncedPerms = [];
    const transaction = database_1.db.transaction(() => {
        database_1.db.prepare('DELETE FROM role_permissions WHERE role_slug = ?').run(role.slug);
        const insertPerm = database_1.db.prepare(`
      INSERT INTO role_permissions (id, role_slug, permission)
      VALUES (?, ?, ?)
    `);
        for (const p of cleanPerms) {
            const rpId = `rp-${role.slug}-${p}-${Date.now()}`;
            insertPerm.run(rpId, role.slug, p);
            syncedPerms.push({ id: rpId, role_slug: role.slug, permission: p });
        }
    });
    transaction();
    (0, mongodb_1.deleteRecordsFromMongoWhere)('role_permissions', { role_slug: role.slug });
    for (const row of syncedPerms) {
        (0, mongodb_1.syncRecordToMongo)('role_permissions', row);
    }
    logAudit(req.user?.id, req.user?.name, 'UPDATE_ROLE_PERMISSIONS', 'role', role.id, `Updated permissions for role ${role.name}`);
    return res.json({ message: 'Role permissions updated successfully', permissions: cleanPerms });
};
exports.updateRolePermissions = updateRolePermissions;
const updateRole = (req, res) => {
    const { id } = req.params;
    const { name, description, color } = req.body;
    const role = database_1.db.prepare('SELECT * FROM roles WHERE id = ? OR slug = ?').get(id, id);
    if (!role) {
        return res.status(404).json({ error: 'Role not found' });
    }
    database_1.db.prepare(`
    UPDATE roles
    SET name = COALESCE(?, name),
        description = COALESCE(?, description),
        color = COALESCE(?, color)
    WHERE id = ?
  `).run(name, description, color, role.id);
    logAudit(req.user?.id, req.user?.name, 'UPDATE_ROLE', 'role', role.id, `Updated role ${role.name}`);
    return res.json({ message: 'Role updated successfully' });
};
exports.updateRole = updateRole;
const deleteRole = (req, res) => {
    const { id } = req.params;
    const role = database_1.db.prepare('SELECT * FROM roles WHERE id = ? OR slug = ?').get(id, id);
    if (!role) {
        return res.status(404).json({ error: 'Role not found' });
    }
    if (role.is_system === 1) {
        return res.status(400).json({ error: 'System standard roles cannot be deleted.' });
    }
    const assignedUsers = database_1.db.prepare('SELECT COUNT(*) as count FROM users WHERE role = ?').get(role.slug);
    if (assignedUsers.count > 0) {
        return res.status(400).json({ error: `Cannot delete role. There are ${assignedUsers.count} users currently assigned to this role. Reassign them first.` });
    }
    database_1.db.transaction(() => {
        database_1.db.prepare('DELETE FROM role_permissions WHERE role_slug = ?').run(role.slug);
        database_1.db.prepare('DELETE FROM roles WHERE id = ?').run(role.id);
    })();
    (0, mongodb_1.deleteRecordsFromMongoWhere)('role_permissions', { role_slug: role.slug });
    (0, mongodb_1.deleteRecordFromMongo)('roles', role.id);
    logAudit(req.user?.id, req.user?.name, 'DELETE_ROLE', 'role', role.id, `Deleted role ${role.name}`);
    return res.json({ message: 'Role deleted successfully' });
};
exports.deleteRole = deleteRole;
// ================= SOURCES & STAGES CONTROLLERS =================
const getSources = (req, res) => {
    const sources = database_1.db.prepare('SELECT * FROM lead_sources WHERE is_active = 1 ORDER BY name ASC').all();
    return res.json(sources);
};
exports.getSources = getSources;
const createSource = (req, res) => {
    const { name, icon } = req.body;
    if (!name)
        return res.status(400).json({ error: 'Source name is required' });
    const id = `src-${Date.now()}`;
    try {
        database_1.db.prepare('INSERT INTO lead_sources (id, name, icon) VALUES (?, ?, ?)').run(id, name, icon || 'Tag');
        const createdSource = database_1.db.prepare('SELECT * FROM lead_sources WHERE id = ?').get(id);
        if (createdSource)
            (0, mongodb_1.syncRecordToMongo)('lead_sources', createdSource);
        return res.status(201).json({ message: 'Source created', id });
    }
    catch (err) {
        return res.status(400).json({ error: 'Source already exists' });
    }
};
exports.createSource = createSource;
// ================= LEAD TAGS =================
const getTags = (req, res) => {
    const includeInactive = String(req.query.all || '') === '1' && req.user?.role === 'admin';
    const tags = includeInactive
        ? database_1.db.prepare(`
        SELECT t.*, (SELECT COUNT(*) FROM lead_tags lt WHERE lt.tag_id = t.id) as lead_count
        FROM tags t
        ORDER BY t.name ASC
      `).all()
        : database_1.db.prepare(`
        SELECT t.*, (SELECT COUNT(*) FROM lead_tags lt WHERE lt.tag_id = t.id) as lead_count
        FROM tags t
        WHERE t.is_active = 1
        ORDER BY t.name ASC
      `).all();
    return res.json(tags);
};
exports.getTags = getTags;
const createTag = (req, res) => {
    const { name, color } = req.body;
    if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Tag name is required' });
    }
    const id = `tag-${Date.now()}`;
    try {
        database_1.db.prepare('INSERT INTO tags (id, name, color, is_active) VALUES (?, ?, ?, 1)').run(id, String(name).trim(), color || '#10b981');
        (0, mongodb_1.syncRecordToMongo)('tags', { id, name: String(name).trim(), color: color || '#10b981', is_active: 1 });
        logAudit(req.user?.id, req.user?.name, 'CREATE_TAG', 'tag', id, `Created tag ${name}`);
        return res.status(201).json({ message: 'Tag created', id });
    }
    catch (err) {
        return res.status(400).json({ error: 'A tag with this name already exists' });
    }
};
exports.createTag = createTag;
const updateTag = (req, res) => {
    const { id } = req.params;
    const { name, color, is_active } = req.body;
    const tag = database_1.db.prepare('SELECT * FROM tags WHERE id = ?').get(id);
    if (!tag)
        return res.status(404).json({ error: 'Tag not found' });
    try {
        database_1.db.prepare(`
      UPDATE tags SET
        name = COALESCE(?, name),
        color = COALESCE(?, color),
        is_active = COALESCE(?, is_active)
      WHERE id = ?
    `).run(name !== undefined ? String(name).trim() : null, color || null, is_active !== undefined ? (is_active ? 1 : 0) : null, id);
        const updated = database_1.db.prepare('SELECT * FROM tags WHERE id = ?').get(id);
        (0, mongodb_1.syncRecordToMongo)('tags', updated);
        return res.json({ message: 'Tag updated successfully' });
    }
    catch (err) {
        return res.status(400).json({ error: 'Could not update tag (name may already exist)' });
    }
};
exports.updateTag = updateTag;
const deleteTag = (req, res) => {
    const id = paramId(req.params.id);
    const tag = database_1.db.prepare('SELECT * FROM tags WHERE id = ?').get(id);
    if (!tag)
        return res.status(404).json({ error: 'Tag not found' });
    // Soft-delete so historical assignments remain resolvable if needed
    database_1.db.prepare('UPDATE tags SET is_active = 0 WHERE id = ?').run(id);
    database_1.db.prepare('DELETE FROM lead_tags WHERE tag_id = ?').run(id);
    database_1.db.prepare('DELETE FROM follow_up_tags WHERE tag_id = ?').run(id);
    (0, mongodb_1.deleteRecordsFromMongoWhere)('lead_tags', { tag_id: id });
    (0, mongodb_1.deleteRecordsFromMongoWhere)('follow_up_tags', { tag_id: id });
    (0, mongodb_1.deleteRecordFromMongo)('tags', id);
    logAudit(req.user?.id, req.user?.name, 'DELETE_TAG', 'tag', id, `Deactivated tag ${tag.name}`);
    return res.json({ message: 'Tag deleted successfully' });
};
exports.deleteTag = deleteTag;
const getFunnelStages = (req, res) => {
    const scoped = !(0, auth_1.canViewAllLeads)(req.user);
    const uid = req.user?.id || '';
    if (scoped) {
        const stages = database_1.db.prepare(`
      SELECT fs.*, 
        COUNT(l.id) as lead_count,
        COALESCE(SUM(l.estimated_deal_value), 0) as total_deal_value
      FROM funnel_stages fs
      LEFT JOIN leads l ON l.stage_id = fs.id AND l.is_converted = 0
        AND (l.assigned_agent_id = ? OR (l.assigned_agent_id IS NULL AND l.created_by = ?))
      WHERE fs.is_active = 1
      GROUP BY fs.id
      ORDER BY fs.order_index ASC
    `).all(uid, uid);
        return res.json(stages);
    }
    const stages = database_1.db.prepare(`
    SELECT fs.*, 
      COUNT(l.id) as lead_count,
      COALESCE(SUM(l.estimated_deal_value), 0) as total_deal_value
    FROM funnel_stages fs
    LEFT JOIN leads l ON l.stage_id = fs.id AND l.is_converted = 0
    WHERE fs.is_active = 1
    GROUP BY fs.id
    ORDER BY fs.order_index ASC
  `).all();
    return res.json(stages);
};
exports.getFunnelStages = getFunnelStages;
const createFunnelStage = (req, res) => {
    const { name, color } = req.body;
    if (!name || !name.trim()) {
        return res.status(400).json({ error: 'Stage name is required' });
    }
    // Get next order index
    const lastStage = database_1.db.prepare('SELECT MAX(order_index) as max_idx FROM funnel_stages').get();
    const nextIdx = (lastStage?.max_idx || 0) + 1;
    const id = `stg-${Date.now()}`;
    try {
        database_1.db.prepare(`
      INSERT INTO funnel_stages (id, name, order_index, color, is_active)
      VALUES (?, ?, ?, ?, 1)
    `).run(id, name.trim(), nextIdx, color || '#6366f1');
        logAudit(req.user?.id, req.user?.name, 'CREATE_STAGE', 'funnel_stage', id, `Created stage ${name}`);
        return res.status(201).json({ message: 'Stage created successfully', id });
    }
    catch (err) {
        return res.status(400).json({ error: 'A stage with this name already exists' });
    }
};
exports.createFunnelStage = createFunnelStage;
const updateFunnelStage = (req, res) => {
    const { id } = req.params;
    const { name, color, order_index } = req.body;
    if (!name || !name.trim()) {
        return res.status(400).json({ error: 'Stage name is required' });
    }
    try {
        database_1.db.prepare(`
      UPDATE funnel_stages 
      SET name = ?, color = COALESCE(?, color), order_index = COALESCE(?, order_index)
      WHERE id = ?
    `).run(name.trim(), color, order_index, id);
        logAudit(req.user?.id, req.user?.name, 'UPDATE_STAGE', 'funnel_stage', id, `Updated stage ${name}`);
        return res.json({ message: 'Stage updated successfully' });
    }
    catch (err) {
        return res.status(400).json({ error: 'Failed to update stage: ' + err.message });
    }
};
exports.updateFunnelStage = updateFunnelStage;
const deleteFunnelStage = (req, res) => {
    const id = paramId(req.params.id);
    const { fallback_stage_id } = req.body;
    // Check how many leads currently belong to this stage
    const leadsInStage = database_1.db.prepare('SELECT COUNT(*) as count FROM leads WHERE stage_id = ?').get(id);
    let movedLeadIds = [];
    if (leadsInStage.count > 0) {
        movedLeadIds = database_1.db.prepare('SELECT id FROM leads WHERE stage_id = ?').all(id).map((r) => r.id);
        if (!fallback_stage_id) {
            // Find default fallback stage (any other stage)
            const altStage = database_1.db.prepare('SELECT id, name FROM funnel_stages WHERE id != ? AND is_active = 1 LIMIT 1').get(id);
            if (!altStage) {
                return res.status(400).json({ error: 'Cannot delete the only available stage' });
            }
            // Reassign leads to fallback
            database_1.db.prepare('UPDATE leads SET stage_id = ? WHERE stage_id = ?').run(altStage.id, id);
        }
        else {
            database_1.db.prepare('UPDATE leads SET stage_id = ? WHERE stage_id = ?').run(fallback_stage_id, id);
        }
        for (const lid of movedLeadIds) {
            const movedLead = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(lid);
            if (movedLead)
                (0, mongodb_1.syncRecordToMongo)('leads', movedLead);
        }
    }
    database_1.db.prepare('DELETE FROM funnel_stages WHERE id = ?').run(id);
    (0, mongodb_1.deleteRecordFromMongo)('funnel_stages', id);
    logAudit(req.user?.id, req.user?.name, 'DELETE_STAGE', 'funnel_stage', id, `Deleted stage ${id}`);
    return res.json({ message: 'Stage deleted successfully' });
};
exports.deleteFunnelStage = deleteFunnelStage;
const reorderFunnelStages = (req, res) => {
    const { stages } = req.body; // array of { id, order_index } or array of stage IDs in desired order
    if (!Array.isArray(stages)) {
        return res.status(400).json({ error: 'stages array is required' });
    }
    const updateStmt = database_1.db.prepare('UPDATE funnel_stages SET order_index = ? WHERE id = ?');
    const updatedStageIds = [];
    const tx = database_1.db.transaction((items) => {
        items.forEach((item, index) => {
            const stageId = typeof item === 'string' ? item : item.id;
            const orderIdx = typeof item === 'object' && item.order_index !== undefined ? item.order_index : index + 1;
            updateStmt.run(orderIdx, stageId);
            updatedStageIds.push(stageId);
        });
    });
    tx(stages);
    for (const stageId of updatedStageIds) {
        const updatedStage = database_1.db.prepare('SELECT * FROM funnel_stages WHERE id = ?').get(stageId);
        if (updatedStage)
            (0, mongodb_1.syncRecordToMongo)('funnel_stages', updatedStage);
    }
    logAudit(req.user?.id, req.user?.name, 'REORDER_STAGES', 'funnel_stages', 'all', 'Reordered pipeline stages sequence');
    return res.json({ message: 'Stages reordered successfully' });
};
exports.reorderFunnelStages = reorderFunnelStages;
// ================= LEADS CONTROLLERS =================
const getLeads = (req, res) => {
    const { stage_id, source, agent_id, created_by, priority, likelihood, status, search, tag_id, range, from_date, to_date, page = 1, limit = 50 } = req.query;
    let query = `
    SELECT l.*, 
      u.name as assigned_agent_name, 
      CASE
        WHEN l.created_by = 'web_form' THEN 'Public Web Form'
        ELSE COALESCE(cu.name, l.created_by, 'System')
      END as created_by_name,
      cu.role as created_by_role,
      fs.name as stage_name, 
      fs.color as stage_color
    FROM leads l
    LEFT JOIN users u ON l.assigned_agent_id = u.id
    LEFT JOIN users cu ON l.created_by = cu.id
    LEFT JOIN funnel_stages fs ON l.stage_id = fs.id
    WHERE 1=1
  `;
    const params = [];
    if (tag_id && String(tag_id) !== 'undefined' && String(tag_id) !== 'null') {
        query += ` AND EXISTS (SELECT 1 FROM lead_tags lt WHERE lt.lead_id = l.id AND lt.tag_id = ?)`;
        params.push(tag_id);
    }
    // Scope non-admin users strictly to their own assigned or unassigned self-created leads
    if (!(0, auth_1.canViewAllLeads)(req.user)) {
        query += ` AND (l.assigned_agent_id = ? OR (l.assigned_agent_id IS NULL AND l.created_by = ?))`;
        params.push(req.user.id, req.user.id);
    }
    else {
        if (agent_id) {
            query += ` AND l.assigned_agent_id = ?`;
            params.push(agent_id);
        }
        if (created_by) {
            query += ` AND l.created_by = ?`;
            params.push(created_by);
        }
    }
    if (stage_id) {
        query += ` AND l.stage_id = ?`;
        params.push(stage_id);
    }
    if (source) {
        query += ` AND l.lead_source = ?`;
        params.push(source);
    }
    if (priority) {
        query += ` AND l.priority = ?`;
        params.push(priority);
    }
    if (likelihood) {
        query += ` AND l.conversion_likelihood = ?`;
        params.push(likelihood);
    }
    if (status === 'converted') {
        query += ` AND l.is_converted = 1`;
    }
    else if (status === 'lost') {
        query += ` AND fs.name = 'Lost'`;
    }
    else if (status === 'active') {
        query += ` AND l.is_converted = 0 AND fs.name != 'Lost'`;
    }
    else if (status === 'new') {
        query += ` AND (l.stage_id = 'stg-1' OR fs.name = 'New Lead')`;
    }
    else if (status === 'hot') {
        query += ` AND EXISTS (SELECT 1 FROM lead_tags lt JOIN tags t ON t.id = lt.tag_id WHERE lt.lead_id = l.id AND LOWER(t.name) LIKE '%hot%' AND t.is_active = 1)`;
    }
    else if (status === 'invoice_sent') {
        query += ` AND (l.stage_id = 'stg-7' OR EXISTS (SELECT 1 FROM lead_tags lt JOIN tags t ON t.id = lt.tag_id WHERE lt.lead_id = l.id AND LOWER(t.name) LIKE '%invoice%' AND t.is_active = 1) OR EXISTS (SELECT 1 FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE COALESCE(o.invoice_sent, 0) = 1 AND (c.linked_lead_id = l.id OR l.converted_customer_id = o.customer_id)))`;
    }
    if (range === 'today') {
        query += ` AND date(l.created_at) = date('now')`;
    }
    else if (range === '7d') {
        query += ` AND date(l.created_at) >= date('now', '-7 days')`;
    }
    else if (range === '30d') {
        query += ` AND date(l.created_at) >= date('now', '-30 days')`;
    }
    else if (range === 'this_month') {
        query += ` AND strftime('%Y-%m', l.created_at) = strftime('%Y-%m', 'now')`;
    }
    else if (range === 'last_month') {
        query += ` AND strftime('%Y-%m', l.created_at) = strftime('%Y-%m', 'now', '-1 month')`;
    }
    if (from_date) {
        query += ` AND date(l.created_at) >= date(?)`;
        params.push(from_date);
    }
    if (to_date) {
        query += ` AND date(l.created_at) <= date(?)`;
        params.push(to_date);
    }
    if (search) {
        const s = `%${search}%`;
        const sNorm = `%${(0, database_1.normalizePhone)(String(search))}%`;
        query += ` AND (l.customer_name LIKE ? OR l.lead_code LIKE ? OR l.company_name LIKE ? OR l.phone LIKE ? OR l.phone_normalized LIKE ?)`;
        params.push(s, s, s, s, sNorm);
    }
    query += ` ORDER BY l.created_at DESC`;
    const offset = (Number(page) - 1) * Number(limit);
    const pagedQuery = `${query} LIMIT ? OFFSET ?`;
    const pagedParams = [...params, Number(limit), offset];
    const leads = database_1.db.prepare(pagedQuery).all(...pagedParams);
    const totalCount = database_1.db.prepare(`SELECT count(*) as total FROM (${query})`).get(...params);
    const tagMap = getTagsForLeadIds(leads.map((l) => l.id));
    const data = leads.map((l) => ({ ...l, tags: tagMap[l.id] || [] }));
    return res.json({
        data,
        pagination: {
            total: totalCount.total,
            page: Number(page),
            limit: Number(limit),
            totalPages: Math.ceil(totalCount.total / Number(limit))
        }
    });
};
exports.getLeads = getLeads;
const getLeadById = (req, res) => {
    const id = paramId(req.params.id);
    const lead = database_1.db.prepare(`
    SELECT l.*, 
      u.name as assigned_agent_name, 
      CASE
        WHEN l.created_by = 'web_form' THEN 'Public Web Form'
        ELSE COALESCE(cu.name, l.created_by, 'System')
      END as created_by_name,
      cu.role as created_by_role,
      fs.name as stage_name, 
      fs.color as stage_color
    FROM leads l
    LEFT JOIN users u ON l.assigned_agent_id = u.id
    LEFT JOIN users cu ON l.created_by = cu.id
    LEFT JOIN funnel_stages fs ON l.stage_id = fs.id
    WHERE l.id = ?
  `).get(id);
    if (!lead)
        return res.status(404).json({ error: 'Lead not found' });
    if (!assertLeadAccess(req.user, lead, res))
        return;
    const activities = database_1.db.prepare(`
    SELECT * FROM lead_activities 
    WHERE lead_id = ? 
    ORDER BY created_at DESC
  `).all(id);
    const followups = database_1.db.prepare(`
    SELECT f.*, u.name as assigned_user_name 
    FROM follow_ups f
    LEFT JOIN users u ON f.assigned_user_id = u.id
    WHERE f.lead_id = ? 
    ORDER BY f.scheduled_at DESC
  `).all(id);
    const tags = getTagsForLeadIds([id])[id] || [];
    lead.tags = tags;
    return res.json({ lead, activities, followups, tags });
};
exports.getLeadById = getLeadById;
const createLead = (req, res) => {
    const { customer_name, phone, alternate_phone, email, company_name, city, lead_source, campaign_name, assigned_agent_id, stage_id, priority, conversion_likelihood, estimated_deal_value, notes, next_followup_at, tag_ids } = req.body;
    if (!customer_name || !phone || !lead_source) {
        return res.status(400).json({ error: 'Customer name, phone number, and lead source are required' });
    }
    const id = `lead-${Date.now()}`;
    const lead_code = generateCode('LD', 'leads', 'lead_code');
    const phone_normalized = (0, database_1.normalizePhone)(phone);
    // Default stage to first stage if not provided
    let targetStageId = stage_id;
    if (!targetStageId) {
        const firstStage = database_1.db.prepare('SELECT id FROM funnel_stages ORDER BY order_index ASC LIMIT 1').get();
        targetStageId = firstStage?.id || 'stg-1';
    }
    // Agents / scoped roles can only assign leads to themselves
    let agentId = assigned_agent_id || null;
    if (!(0, auth_1.canViewAllLeads)(req.user)) {
        agentId = req.user?.id || null;
    }
    else if (!agentId && req.user?.role === 'agent') {
        agentId = req.user.id;
    }
    const insert = database_1.db.prepare(`
    INSERT INTO leads (
      id, lead_code, customer_name, phone, phone_normalized, alternate_phone, email,
      company_name, city, lead_source, campaign_name, assigned_agent_id, stage_id,
      priority, conversion_likelihood, estimated_deal_value, notes, next_followup_at, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
    insert.run(id, lead_code, customer_name, phone, phone_normalized, alternate_phone || null, email || null, company_name || null, city || null, lead_source, campaign_name || null, agentId, targetStageId, priority || 'Medium', conversion_likelihood || 'Medium', Number(estimated_deal_value) || 0, notes || null, next_followup_at || null, req.user?.id || 'system');
    // Log creation activity
    const actId = `act-${Date.now()}`;
    database_1.db.prepare(`
    INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, user_id, user_name)
    VALUES (?, ?, 'system', 'Lead Created', ?, ?, ?)
  `).run(actId, id, `Created lead from source: ${lead_source}`, req.user?.id, req.user?.name);
    const createdActivity = database_1.db.prepare('SELECT * FROM lead_activities WHERE id = ?').get(actId);
    if (createdActivity)
        (0, mongodb_1.syncRecordToMongo)('lead_activities', createdActivity);
    // If next follow-up specified, create follow-up record
    if (next_followup_at) {
        const fupId = `fup-${Date.now()}`;
        database_1.db.prepare(`
      INSERT INTO follow_ups (id, lead_id, assigned_user_id, scheduled_at, purpose, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(fupId, id, agentId || req.user?.id, next_followup_at, 'Initial follow-up', notes || 'Scheduled upon lead creation', req.user?.id);
        const createdFup = database_1.db.prepare('SELECT * FROM follow_ups WHERE id = ?').get(fupId);
        if (createdFup)
            (0, mongodb_1.syncRecordToMongo)('follow_ups', createdFup);
    }
    setLeadTags(id, Array.isArray(tag_ids) ? tag_ids : []);
    const newLeadRecord = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
    if (newLeadRecord)
        (0, mongodb_1.syncRecordToMongo)('leads', newLeadRecord);
    logAudit(req.user?.id, req.user?.name, 'CREATE_LEAD', 'lead', id, `Created lead ${lead_code} (${customer_name})`);
    return res.status(201).json({ message: 'Lead created successfully', id, lead_code });
};
exports.createLead = createLead;
const updateLead = (req, res) => {
    const id = paramId(req.params.id);
    const lead = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
    if (!lead)
        return res.status(404).json({ error: 'Lead not found' });
    if (!assertLeadAccess(req.user, lead, res))
        return;
    const { customer_name, phone, alternate_phone, email, company_name, city, lead_source, campaign_name, assigned_agent_id, stage_id, priority, conversion_likelihood, estimated_deal_value, notes, lost_reason, next_followup_at, tag_ids } = req.body;
    const phone_normalized = phone ? (0, database_1.normalizePhone)(phone) : lead.phone_normalized;
    // Scoped users cannot reassign leads to other agents
    const nextAgentId = (0, auth_1.canViewAllLeads)(req.user)
        ? assigned_agent_id
        : lead.assigned_agent_id;
    // Track changes for timeline
    if (nextAgentId && nextAgentId !== lead.assigned_agent_id) {
        const newAgent = database_1.db.prepare('SELECT name FROM users WHERE id = ?').get(nextAgentId);
        const actAssignId = `act-${Date.now()}-1`;
        database_1.db.prepare(`
      INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, user_id, user_name)
      VALUES (?, ?, 'agent_assignment', 'Agent Reassigned', ?, ?, ?)
    `).run(actAssignId, id, `Assigned to ${newAgent?.name || 'Agent'}`, req.user?.id, req.user?.name);
        const actRow = database_1.db.prepare('SELECT * FROM lead_activities WHERE id = ?').get(actAssignId);
        if (actRow)
            (0, mongodb_1.syncRecordToMongo)('lead_activities', actRow);
    }
    if (stage_id && stage_id !== lead.stage_id) {
        const newStage = database_1.db.prepare('SELECT name FROM funnel_stages WHERE id = ?').get(stage_id);
        const actStageId = `act-${Date.now()}-2`;
        database_1.db.prepare(`
      INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, outcome, user_id, user_name)
      VALUES (?, ?, 'stage_change', 'Funnel Stage Updated', ?, ?, ?, ?)
    `).run(actStageId, id, `Moved to stage: ${newStage?.name || stage_id}`, newStage?.name, req.user?.id, req.user?.name);
        const actRow = database_1.db.prepare('SELECT * FROM lead_activities WHERE id = ?').get(actStageId);
        if (actRow)
            (0, mongodb_1.syncRecordToMongo)('lead_activities', actRow);
    }
    database_1.db.prepare(`
    UPDATE leads SET
      customer_name = COALESCE(?, customer_name),
      phone = COALESCE(?, phone),
      phone_normalized = COALESCE(?, phone_normalized),
      alternate_phone = COALESCE(?, alternate_phone),
      email = COALESCE(?, email),
      company_name = COALESCE(?, company_name),
      city = COALESCE(?, city),
      lead_source = COALESCE(?, lead_source),
      campaign_name = COALESCE(?, campaign_name),
      assigned_agent_id = COALESCE(?, assigned_agent_id),
      stage_id = COALESCE(?, stage_id),
      priority = COALESCE(?, priority),
      conversion_likelihood = COALESCE(?, conversion_likelihood),
      estimated_deal_value = COALESCE(?, estimated_deal_value),
      notes = COALESCE(?, notes),
      lost_reason = COALESCE(?, lost_reason),
      next_followup_at = COALESCE(?, next_followup_at),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(customer_name, phone, phone_normalized, alternate_phone, email, company_name, city, lead_source, campaign_name, nextAgentId, stage_id, priority, conversion_likelihood, estimated_deal_value !== undefined ? Number(estimated_deal_value) : null, notes, lost_reason, next_followup_at, id);
    if (tag_ids !== undefined) {
        setLeadTags(id, Array.isArray(tag_ids) ? tag_ids : []);
    }
    const updatedLeadRecord = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
    if (updatedLeadRecord)
        (0, mongodb_1.syncRecordToMongo)('leads', updatedLeadRecord);
    logAudit(req.user?.id, req.user?.name, 'UPDATE_LEAD', 'lead', id, `${req.user?.name || 'Employee'} updated lead ${lead.lead_code} (${updatedLeadRecord?.customer_name || lead.customer_name})`, {
        activityType: 'lead_updated',
        userRole: req.user?.role,
        previousData: {
            stage_id: lead.stage_id,
            assigned_agent_id: lead.assigned_agent_id,
            priority: lead.priority,
            estimated_deal_value: lead.estimated_deal_value
        },
        updatedData: {
            stage_id: updatedLeadRecord?.stage_id,
            assigned_agent_id: updatedLeadRecord?.assigned_agent_id,
            priority: updatedLeadRecord?.priority,
            estimated_deal_value: updatedLeadRecord?.estimated_deal_value
        }
    });
    return res.json({ message: 'Lead updated successfully' });
};
exports.updateLead = updateLead;
// ================= UPDATE LEAD TAGS (REALTIME TOGGLE) =================
const updateLeadTags = (req, res) => {
    const id = paramId(req.params.id);
    const lead = database_1.db.prepare('SELECT id, lead_code, customer_name, assigned_agent_id, created_by FROM leads WHERE id = ?').get(id);
    if (!lead)
        return res.status(404).json({ error: 'Lead not found' });
    if (!assertLeadAccess(req.user, lead, res))
        return;
    const { tag_ids } = req.body;
    const safeTagIds = Array.isArray(tag_ids) ? tag_ids : [];
    setLeadTags(id, safeTagIds);
    const updatedTags = getTagsForLeadIds([id])[id] || [];
    const updatedLeadRecord = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
    if (updatedLeadRecord)
        (0, mongodb_1.syncRecordToMongo)('leads', updatedLeadRecord);
    return res.json({ success: true, message: 'Tags updated in real-time', tags: updatedTags });
};
exports.updateLeadTags = updateLeadTags;
// Update Stage (Drag and Drop Endpoint)
const updateLeadStage = (req, res) => {
    const { id } = req.params;
    const { stage_id, lost_reason } = req.body;
    if (!stage_id)
        return res.status(400).json({ error: 'Stage ID is required' });
    const lead = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
    if (!lead)
        return res.status(404).json({ error: 'Lead not found' });
    if (!assertLeadAccess(req.user, lead, res))
        return;
    const targetStage = database_1.db.prepare('SELECT name FROM funnel_stages WHERE id = ?').get(stage_id);
    if (!targetStage)
        return res.status(400).json({ error: 'Invalid funnel stage' });
    database_1.db.prepare(`
    UPDATE leads 
    SET stage_id = ?, lost_reason = COALESCE(?, lost_reason), updated_at = CURRENT_TIMESTAMP 
    WHERE id = ?
  `).run(stage_id, lost_reason || null, id);
    // Log activity
    const actId = `act-${Date.now()}`;
    database_1.db.prepare(`
    INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, outcome, user_id, user_name)
    VALUES (?, ?, 'stage_change', 'Pipeline Stage Moved', ?, ?, ?, ?)
  `).run(actId, id, `Lead dragged to stage: ${targetStage.name}${lost_reason ? ` (Reason: ${lost_reason})` : ''}`, targetStage.name, req.user?.id, req.user?.name);
    const stageActRow = database_1.db.prepare('SELECT * FROM lead_activities WHERE id = ?').get(actId);
    if (stageActRow)
        (0, mongodb_1.syncRecordToMongo)('lead_activities', stageActRow);
    const movedLeadRecord = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
    if (movedLeadRecord)
        (0, mongodb_1.syncRecordToMongo)('leads', movedLeadRecord);
    const prevStage = database_1.db.prepare('SELECT name FROM funnel_stages WHERE id = ?').get(lead.stage_id);
    logAudit(req.user?.id, req.user?.name, 'STAGE_CHANGE', 'lead', id, `${req.user?.name || 'Employee'} moved lead ${lead.lead_code} (${lead.customer_name}) from ${prevStage?.name || lead.stage_id} to ${targetStage.name}`, {
        activityType: 'stage_changed',
        userRole: req.user?.role,
        previousData: { stage: prevStage?.name || lead.stage_id },
        updatedData: { stage: targetStage.name, lost_reason: lost_reason || null }
    });
    return res.json({ message: 'Lead stage updated successfully', stage_name: targetStage.name });
};
exports.updateLeadStage = updateLeadStage;
// Add Activity (Calls, WhatsApp, Notes, Quick Follow-up)
const addLeadActivity = (req, res) => {
    const { id } = req.params;
    const { activity_type, title, notes, outcome, next_followup_at, follow_up_purpose, duration_seconds } = req.body;
    if (!activity_type || !title) {
        return res.status(400).json({ error: 'Activity type and title are required' });
    }
    const lead = database_1.db.prepare('SELECT id, lead_code, customer_name, assigned_agent_id, created_by FROM leads WHERE id = ?').get(id);
    if (!lead)
        return res.status(404).json({ error: 'Lead not found' });
    if (!assertLeadAccess(req.user, lead, res))
        return;
    const actId = `act-${Date.now()}`;
    const durSec = duration_seconds !== undefined && Number.isFinite(Number(duration_seconds)) ? Math.max(0, Math.round(Number(duration_seconds))) : null;
    database_1.db.prepare(`
    INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, outcome, duration_seconds, user_id, user_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(actId, id, activity_type, title, notes || null, outcome || null, durSec, req.user?.id, req.user?.name);
    const createdActivity = database_1.db.prepare('SELECT * FROM lead_activities WHERE id = ?').get(actId);
    if (createdActivity)
        (0, mongodb_1.syncRecordToMongo)('lead_activities', createdActivity);
    // Update last_contacted_at on lead
    database_1.db.prepare(`UPDATE leads SET last_contacted_at = CURRENT_TIMESTAMP WHERE id = ?`).run(id);
    // If next follow-up requested
    if (next_followup_at) {
        const fupId = `fup-${Date.now()}`;
        database_1.db.prepare(`
      INSERT INTO follow_ups (id, lead_id, assigned_user_id, scheduled_at, purpose, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(fupId, id, req.user?.id, next_followup_at, follow_up_purpose || 'Scheduled follow-up', notes || null, req.user?.id);
        const createdFup = database_1.db.prepare('SELECT * FROM follow_ups WHERE id = ?').get(fupId);
        if (createdFup)
            (0, mongodb_1.syncRecordToMongo)('follow_ups', createdFup);
        database_1.db.prepare(`UPDATE leads SET next_followup_at = ? WHERE id = ?`).run(next_followup_at, id);
    }
    const updatedLead = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
    if (updatedLead)
        (0, mongodb_1.syncRecordToMongo)('leads', updatedLead);
    const mappedActType = activity_type === 'call'
        ? 'call_logged'
        : activity_type === 'meeting'
            ? 'meeting_scheduled'
            : activity_type === 'note'
                ? 'note_added'
                : `${activity_type}_logged`;
    logAudit(req.user?.id, req.user?.name, `LOG_${String(activity_type).toUpperCase()}`, 'lead', id, `${req.user?.name || 'Employee'} logged ${activity_type} for ${lead.customer_name} (${lead.lead_code})${outcome ? `: ${outcome}` : ''}`, {
        activityType: mappedActType,
        userRole: req.user?.role,
        updatedData: { activity_type, title, outcome: outcome || null, duration_seconds: durSec, next_followup_at: next_followup_at || null }
    });
    return res.status(201).json({ message: 'Activity logged successfully' });
};
exports.addLeadActivity = addLeadActivity;
// Bulk Assign Leads
const bulkAssignLeads = (req, res) => {
    if (!(0, auth_1.canViewAllLeads)(req.user)) {
        return res.status(403).json({ error: 'Only administrators can bulk assign leads across users' });
    }
    const { lead_ids, agent_id } = req.body;
    if (!Array.isArray(lead_ids) || !agent_id) {
        return res.status(400).json({ error: 'lead_ids array and agent_id are required' });
    }
    const agent = database_1.db.prepare('SELECT name FROM users WHERE id = ?').get(agent_id);
    if (!agent)
        return res.status(400).json({ error: 'Agent not found' });
    const updateStmt = database_1.db.prepare('UPDATE leads SET assigned_agent_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
    const actStmt = database_1.db.prepare(`
    INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, user_id, user_name)
    VALUES (?, ?, 'agent_assignment', 'Bulk Assignment', ?, ?, ?)
  `);
    const createdActIds = [];
    const tx = database_1.db.transaction((ids) => {
        for (const lid of ids) {
            updateStmt.run(agent_id, lid);
            const actId = `act-${Date.now()}-${lid}`;
            actStmt.run(actId, lid, `Bulk assigned to ${agent.name}`, req.user?.id, req.user?.name);
            createdActIds.push(actId);
        }
    });
    tx(lead_ids);
    for (const lid of lead_ids) {
        const updatedLead = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(lid);
        if (updatedLead)
            (0, mongodb_1.syncRecordToMongo)('leads', updatedLead);
    }
    for (const actId of createdActIds) {
        const actRow = database_1.db.prepare('SELECT * FROM lead_activities WHERE id = ?').get(actId);
        if (actRow)
            (0, mongodb_1.syncRecordToMongo)('lead_activities', actRow);
    }
    logAudit(req.user?.id, req.user?.name, 'BULK_ASSIGN', 'lead', lead_ids.slice(0, 20), `${req.user?.name || 'Employee'} assigned ${lead_ids.length} leads to ${agent.name}`, {
        activityType: 'lead_assigned',
        userRole: req.user?.role,
        updatedData: { assigned_to: agent.name, count: lead_ids.length }
    });
    return res.json({ message: `Successfully assigned ${lead_ids.length} leads to ${agent.name}` });
};
exports.bulkAssignLeads = bulkAssignLeads;
// Bulk Status Update
const bulkStatusUpdate = (req, res) => {
    const { lead_ids, stage_id } = req.body;
    if (!Array.isArray(lead_ids) || lead_ids.length === 0 || !stage_id) {
        return res.status(400).json({ error: 'lead_ids array and stage_id are required' });
    }
    let scopedLeadIds = lead_ids;
    if (!(0, auth_1.canViewAllLeads)(req.user)) {
        const ownedRows = database_1.db
            .prepare(`SELECT id FROM leads WHERE id IN (${lead_ids.map(() => '?').join(',')}) AND (assigned_agent_id = ? OR (assigned_agent_id IS NULL AND created_by = ?))`)
            .all(...lead_ids, req.user.id, req.user.id);
        scopedLeadIds = ownedRows.map((r) => r.id);
        if (scopedLeadIds.length === 0) {
            return res.status(403).json({ error: 'Unauthorized to update selected leads' });
        }
    }
    const stage = database_1.db.prepare('SELECT name FROM funnel_stages WHERE id = ?').get(stage_id);
    if (!stage)
        return res.status(400).json({ error: 'Stage not found' });
    const updateStmt = database_1.db.prepare('UPDATE leads SET stage_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
    const actStmt = database_1.db.prepare(`
    INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, outcome, user_id, user_name)
    VALUES (?, ?, 'stage_change', 'Bulk Stage Update', ?, ?, ?, ?)
  `);
    const createdActIds = [];
    const tx = database_1.db.transaction((ids) => {
        for (const lid of ids) {
            updateStmt.run(stage_id, lid);
            const actId = `act-${Date.now()}-${lid}`;
            actStmt.run(actId, lid, `Bulk moved to ${stage.name}`, stage.name, req.user?.id, req.user?.name);
            createdActIds.push(actId);
        }
    });
    tx(scopedLeadIds);
    for (const lid of scopedLeadIds) {
        const updatedLead = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(lid);
        if (updatedLead)
            (0, mongodb_1.syncRecordToMongo)('leads', updatedLead);
    }
    for (const actId of createdActIds) {
        const actRow = database_1.db.prepare('SELECT * FROM lead_activities WHERE id = ?').get(actId);
        if (actRow)
            (0, mongodb_1.syncRecordToMongo)('lead_activities', actRow);
    }
    logAudit(req.user?.id, req.user?.name, 'BULK_STATUS', 'lead', scopedLeadIds.slice(0, 20), `${req.user?.name || 'Employee'} moved ${scopedLeadIds.length} leads to stage ${stage.name}`, {
        activityType: 'stage_changed',
        userRole: req.user?.role,
        updatedData: { stage: stage.name, count: scopedLeadIds.length }
    });
    return res.json({ message: `Successfully moved ${scopedLeadIds.length} leads to ${stage.name}` });
};
exports.bulkStatusUpdate = bulkStatusUpdate;
// ================= DELETE LEAD =================
const deleteLead = (req, res) => {
    const id = paramId(req.params.id);
    const lead = database_1.db.prepare('SELECT id, lead_code, customer_name, is_converted, assigned_agent_id, created_by FROM leads WHERE id = ?').get(id);
    if (!lead)
        return res.status(404).json({ error: 'Lead not found' });
    if (!assertLeadAccess(req.user, lead, res))
        return;
    if (lead.is_converted) {
        return res.status(400).json({ error: 'Cannot delete a converted lead. Converted leads are linked to active customer accounts.' });
    }
    database_1.db.prepare('DELETE FROM leads WHERE id = ?').run(id);
    (0, mongodb_1.deleteRecordFromMongo)('leads', id);
    (0, mongodb_1.deleteRecordsFromMongoWhere)('lead_tags', { lead_id: id });
    (0, mongodb_1.deleteRecordsFromMongoWhere)('lead_activities', { lead_id: id });
    (0, mongodb_1.deleteRecordsFromMongoWhere)('follow_ups', { lead_id: id });
    logAudit(req.user?.id, req.user?.name, 'DELETE_LEAD', 'lead', id, `Deleted lead ${lead.lead_code} (${lead.customer_name})`);
    return res.json({ message: 'Lead deleted successfully' });
};
exports.deleteLead = deleteLead;
// ================= BULK IMPORT LEADS FROM XLS/CSV =================
const importLeads = (req, res) => {
    const { leads, lead_source, assigned_agent_id, skip_duplicates = true } = req.body;
    if (!Array.isArray(leads) || leads.length === 0) {
        return res.status(400).json({ error: 'No lead records provided for import' });
    }
    // Ensure default lead source exists
    const sourceName = lead_source || 'Excel / XLS Import';
    let sourceRow = database_1.db.prepare('SELECT id FROM lead_sources WHERE name = ?').get(sourceName);
    if (!sourceRow) {
        const srcId = `src-excel-${Date.now()}`;
        database_1.db.prepare(`
      INSERT INTO lead_sources (id, name, icon, is_active)
      VALUES (?, ?, 'FileSpreadsheet', 1)
    `).run(srcId, sourceName);
        const createdSrc = database_1.db.prepare('SELECT * FROM lead_sources WHERE id = ?').get(srcId);
        if (createdSrc)
            (0, mongodb_1.syncRecordToMongo)('lead_sources', createdSrc);
    }
    // Pre-load all funnel stages
    const stages = database_1.db.prepare('SELECT id, name FROM funnel_stages ORDER BY order_index ASC').all();
    const stageMapByName = new Map();
    stages.forEach(s => stageMapByName.set(s.name.toLowerCase().trim(), s.id));
    const defaultStageId = stages[0]?.id || 'stg-1';
    // Smart stage mapping rules for XLS formats
    const smartStageRules = {
        'not received': { stageId: 'stg-2' },
        'contact pending': { stageId: 'stg-2' },
        'received': { stageId: 'stg-3' },
        'contacted': { stageId: 'stg-3' },
        'cold': { stageId: 'stg-3', tagId: 'tag-cold' },
        'call back': { stageId: 'stg-5' },
        'callback': { stageId: 'stg-5' },
        'follow up': { stageId: 'stg-5', tagId: 'tag-warm' },
        'follow-up': { stageId: 'stg-5', tagId: 'tag-warm' },
        'follow up required': { stageId: 'stg-5', tagId: 'tag-warm' },
        'hot - j': { stageId: 'stg-4', tagId: 'tag-hot' },
        'hot - w': { stageId: 'stg-4', tagId: 'tag-hot' },
        'hot': { stageId: 'stg-4', tagId: 'tag-hot' },
        'interested': { stageId: 'stg-4' },
        'future lead': { stageId: 'stg-4', tagId: 'tag-warm' },
        'b2b': { stageId: 'stg-6' },
        'qualified': { stageId: 'stg-6' },
        'invoice sent': { stageId: 'stg-7' },
        'proposal/quotation sent': { stageId: 'stg-7' },
        'paid': { stageId: 'stg-9' },
        'confirmed': { stageId: 'stg-9' },
        'converted': { stageId: 'stg-10' },
        'lost': { stageId: 'stg-11' }
    };
    // Pre-load available tags
    const existingTags = database_1.db.prepare('SELECT id, name FROM tags').all();
    const tagIdSet = new Set(existingTags.map(t => t.id));
    // Determine assigned agent
    let defaultAgentId = assigned_agent_id || null;
    if (!(0, auth_1.canViewAllLeads)(req.user)) {
        defaultAgentId = req.user?.id || null;
    }
    else if (!defaultAgentId && req.user?.role === 'agent') {
        defaultAgentId = req.user.id;
    }
    // Pre-fetch existing normalized phones for fast deduplication check
    const existingPhones = new Set();
    const phoneRows = database_1.db.prepare('SELECT phone_normalized FROM leads WHERE phone_normalized IS NOT NULL').all();
    phoneRows.forEach(p => existingPhones.add(p.phone_normalized));
    // Get current max lead count
    const leadCountRow = database_1.db.prepare('SELECT COUNT(*) as count FROM leads').get();
    let leadSeq = leadCountRow.count + 1;
    const insertLeadStmt = database_1.db.prepare(`
    INSERT INTO leads (
      id, lead_code, customer_name, phone, phone_normalized, lead_source,
      assigned_agent_id, stage_id, priority, conversion_likelihood,
      notes, last_contacted_at, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
    const insertActivityStmt = database_1.db.prepare(`
    INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, user_id, user_name)
    VALUES (?, ?, 'system', 'Lead Imported', ?, ?, ?)
  `);
    let importedCount = 0;
    let duplicatesSkipped = 0;
    let invalidSkipped = 0;
    const importedLeadsSample = [];
    const importedIds = [];
    const recordsToSyncMongo = [];
    const runImportTx = database_1.db.transaction(() => {
        for (const item of leads) {
            const rawPhone = String(item.phone || '').replace(/[\u200B-\u200D\uFEFF\u202A-\u202E\u00A0]/g, ' ').trim();
            const digits = rawPhone.replace(/\D/g, '');
            if (digits.length < 7) {
                invalidSkipped++;
                continue;
            }
            const normPhone = (0, database_1.normalizePhone)(rawPhone);
            if (skip_duplicates && normPhone && existingPhones.has(normPhone)) {
                duplicatesSkipped++;
                continue;
            }
            if (normPhone) {
                existingPhones.add(normPhone);
            }
            // Customer name
            let custName = String(item.customer_name || '').replace(/^[~'\s]+|[~'\s]+$/g, '').trim();
            if (!custName) {
                custName = `Lead (${rawPhone})`;
            }
            // Stage & Tag matching
            const rawStage = String(item.stage_name || item.raw_stage || item.stage || '').toLowerCase().trim();
            let targetStageId = defaultStageId;
            let matchedTagId = undefined;
            if (smartStageRules[rawStage]) {
                targetStageId = smartStageRules[rawStage].stageId;
                matchedTagId = smartStageRules[rawStage].tagId;
            }
            else if (stageMapByName.has(rawStage)) {
                targetStageId = stageMapByName.get(rawStage);
            }
            // Format notes
            let notes = item.notes;
            if (!notes) {
                const parts = [];
                if (item.requirements)
                    parts.push(`Requirements: ${item.requirements}`);
                if (item.comments)
                    parts.push(`Comments: ${item.comments}`);
                if (item.calling_date && item.calling_date !== item.date)
                    parts.push(`Calling Date: ${item.calling_date}`);
                if (item.followup)
                    parts.push(`Follow-up: ${item.followup}`);
                notes = parts.join(' | ');
            }
            // Unique sequential lead code
            let leadCode = `LD-${leadSeq.toString().padStart(4, '0')}`;
            leadSeq++;
            const codeExists = database_1.db.prepare('SELECT id FROM leads WHERE lead_code = ?').get(leadCode);
            if (codeExists) {
                leadCode = `LD-${Math.floor(1000 + Math.random() * 9000)}`;
            }
            const leadId = `lead-imp-${Date.now()}-${importedCount}-${Math.floor(Math.random() * 1000)}`;
            const createdAt = item.date && String(item.date).match(/^\d{4}-\d{2}-\d{2}/) ? `${item.date} 10:00:00` : new Date().toISOString();
            const lastContacted = item.calling_date && String(item.calling_date).match(/^\d{4}-\d{2}-\d{2}/) ? `${item.calling_date} 10:00:00` : null;
            insertLeadStmt.run(leadId, leadCode, custName, rawPhone, normPhone, sourceName, defaultAgentId, targetStageId, 'Medium', 'Medium', notes || null, lastContacted, req.user?.id || 'system', createdAt);
            // Attach tag if matched
            if (matchedTagId && tagIdSet.has(matchedTagId)) {
                setLeadTags(leadId, [matchedTagId]);
            }
            const importActId = `act-${Date.now()}-${importedCount}`;
            insertActivityStmt.run(importActId, leadId, `Imported lead via Excel/XLS batch from file`, req.user?.id, req.user?.name || 'System');
            importedCount++;
            importedIds.push(leadId);
            const createdLead = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
            if (createdLead) {
                recordsToSyncMongo.push(createdLead);
            }
            const createdImportAct = database_1.db.prepare('SELECT * FROM lead_activities WHERE id = ?').get(importActId);
            if (createdImportAct) {
                (0, mongodb_1.syncRecordToMongo)('lead_activities', createdImportAct);
            }
            if (importedLeadsSample.length < 5) {
                importedLeadsSample.push({
                    id: leadId,
                    lead_code: leadCode,
                    customer_name: custName,
                    phone: rawPhone,
                    stage_id: targetStageId
                });
            }
        }
    });
    runImportTx();
    // Async sync to MongoDB Atlas
    for (const rec of recordsToSyncMongo) {
        (0, mongodb_1.syncRecordToMongo)('leads', rec);
    }
    logAudit(req.user?.id, req.user?.name, 'IMPORT_LEADS', 'lead', importedIds.slice(0, 20), `Imported ${importedCount} leads from XLS file (${duplicatesSkipped} duplicates skipped, ${invalidSkipped} invalid skipped)`);
    return res.status(201).json({
        success: true,
        count: importedCount,
        duplicates_skipped: duplicatesSkipped,
        skipped_invalid: invalidSkipped,
        sample: importedLeadsSample
    });
};
exports.importLeads = importLeads;
// ================= ONE-CLICK CONVERT LEAD TO CUSTOMER =================
const convertLeadToCustomer = (req, res) => {
    const { id } = req.params;
    const lead = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
    if (!lead)
        return res.status(404).json({ error: 'Lead not found' });
    if (!assertLeadAccess(req.user, lead, res))
        return;
    if (lead.is_converted) {
        return res.status(400).json({
            error: 'Lead is already converted',
            customer_id: lead.converted_customer_id
        });
    }
    // Check if an existing customer already has this phone number
    const existingCust = database_1.db.prepare('SELECT * FROM customers WHERE phone_normalized = ?').get(lead.phone_normalized);
    let targetCustomerId = '';
    let isLinkedToExisting = false;
    const conversionTx = database_1.db.transaction(() => {
        if (existingCust) {
            targetCustomerId = existingCust.id;
            isLinkedToExisting = true;
        }
        else {
            // Create new customer
            targetCustomerId = `cust-${Date.now()}`;
            const customer_code = generateCode('CUST', 'customers', 'customer_code');
            database_1.db.prepare(`
        INSERT INTO customers (
          id, customer_code, name, phone, phone_normalized, alternate_phone,
          email, company, city, address, linked_lead_id, assigned_agent_id, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(targetCustomerId, customer_code, lead.customer_name, lead.phone, lead.phone_normalized, lead.alternate_phone, lead.email, lead.company_name, lead.city, lead.city ? `${lead.city}` : '', lead.id, lead.assigned_agent_id, lead.notes, req.user?.id || 'system');
        }
        // Find "Converted" stage
        let convStage = database_1.db.prepare("SELECT id FROM funnel_stages WHERE name = 'Converted'").get();
        const stageId = convStage ? convStage.id : lead.stage_id;
        // Update Lead record
        database_1.db.prepare(`
      UPDATE leads SET
        is_converted = 1,
        converted_customer_id = ?,
        converted_at = CURRENT_TIMESTAMP,
        converted_by = ?,
        stage_id = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(targetCustomerId, req.user?.id, stageId, lead.id);
        // Record activity
        const convActId = `act-${Date.now()}`;
        database_1.db.prepare(`
      INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, outcome, user_id, user_name)
      VALUES (?, ?, 'status_change', 'Lead Converted to Customer', ?, 'Converted', ?, ?)
    `).run(convActId, lead.id, isLinkedToExisting
            ? `Linked to existing customer profile (${existingCust.name} - ${existingCust.customer_code})`
            : `New customer account created: ${lead.customer_name}`, req.user?.id, req.user?.name);
        // If existing customer, update notes or link
        if (isLinkedToExisting && !existingCust.linked_lead_id) {
            database_1.db.prepare('UPDATE customers SET linked_lead_id = ? WHERE id = ?').run(lead.id, targetCustomerId);
        }
    });
    try {
        conversionTx();
        const convertedLead = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id);
        if (convertedLead)
            (0, mongodb_1.syncRecordToMongo)('leads', convertedLead);
        const convertedCust = database_1.db.prepare('SELECT * FROM customers WHERE id = ?').get(targetCustomerId);
        if (convertedCust)
            (0, mongodb_1.syncRecordToMongo)('customers', convertedCust);
        const latestConvAct = database_1.db.prepare('SELECT * FROM lead_activities WHERE lead_id = ? ORDER BY rowid DESC LIMIT 1').get(lead.id);
        if (latestConvAct)
            (0, mongodb_1.syncRecordToMongo)('lead_activities', latestConvAct);
        logAudit(req.user?.id, req.user?.name, 'CONVERT_LEAD', 'lead', lead.id, `Converted lead ${lead.lead_code} to customer ${targetCustomerId}`);
        return res.json({
            message: isLinkedToExisting ? 'Lead linked to existing customer profile' : 'Customer created successfully from lead',
            customer_id: targetCustomerId,
            is_existing_customer: isLinkedToExisting
        });
    }
    catch (err) {
        console.error('Conversion transaction failed:', err);
        return res.status(500).json({ error: 'Failed to convert lead: ' + err.message });
    }
};
exports.convertLeadToCustomer = convertLeadToCustomer;
// ================= CUSTOMERS CONTROLLERS =================
const getCustomers = (req, res) => {
    const { search, agent_id, from_date, to_date, page = 1, limit = 50 } = req.query;
    let query = `
    SELECT c.*, u.name as assigned_agent_name, l.lead_code as original_lead_code
    FROM customers c
    LEFT JOIN users u ON c.assigned_agent_id = u.id
    LEFT JOIN leads l ON c.linked_lead_id = l.id
    WHERE 1=1
  `;
    const params = [];
    if (!(0, auth_1.canViewAllLeads)(req.user)) {
        query += ` AND (c.assigned_agent_id = ? OR (c.assigned_agent_id IS NULL AND c.created_by = ?))`;
        params.push(req.user.id, req.user.id);
    }
    else if (agent_id) {
        query += ` AND c.assigned_agent_id = ?`;
        params.push(agent_id);
    }
    if (from_date) {
        query += ` AND date(c.created_at) >= date(?)`;
        params.push(from_date);
    }
    if (to_date) {
        query += ` AND date(c.created_at) <= date(?)`;
        params.push(to_date);
    }
    if (search) {
        const s = `%${search}%`;
        const sNorm = `%${(0, database_1.normalizePhone)(String(search))}%`;
        query += ` AND (c.name LIKE ? OR c.customer_code LIKE ? OR c.company LIKE ? OR c.phone LIKE ? OR c.phone_normalized LIKE ? OR c.email LIKE ? OR c.city LIKE ?)`;
        params.push(s, s, s, s, sNorm, s, s);
    }
    query += ` ORDER BY c.created_at DESC`;
    const offset = (Number(page) - 1) * Number(limit);
    const pagedQuery = `${query} LIMIT ? OFFSET ?`;
    const pagedParams = [...params, Number(limit), offset];
    const customers = database_1.db.prepare(pagedQuery).all(...pagedParams);
    const totalCount = database_1.db.prepare(`SELECT count(*) as total FROM (${query})`).get(...params);
    return res.json({
        data: customers,
        pagination: {
            total: totalCount.total,
            page: Number(page),
            limit: Number(limit),
            totalPages: Math.ceil(totalCount.total / Number(limit))
        }
    });
};
exports.getCustomers = getCustomers;
const getCustomerById = (req, res) => {
    const id = paramId(req.params.id);
    const customer = database_1.db.prepare(`
    SELECT c.*, u.name as assigned_agent_name, l.lead_code as original_lead_code, l.lead_source as original_lead_source
    FROM customers c
    LEFT JOIN users u ON c.assigned_agent_id = u.id
    LEFT JOIN leads l ON c.linked_lead_id = l.id
    WHERE c.id = ?
  `).get(id);
    if (!customer)
        return res.status(404).json({ error: 'Customer not found' });
    if (!assertCustomerAccess(req.user, customer, res))
        return;
    // Customer orders
    const orders = database_1.db.prepare(`
    SELECT o.*, u.name as assigned_staff_name
    FROM orders o
    LEFT JOIN users u ON o.assigned_staff_id = u.id
    WHERE o.customer_id = ?
    ORDER BY o.order_date DESC
  `).all(id);
    // Customer linked follow-ups
    const followups = database_1.db.prepare(`
    SELECT f.*, u.name as assigned_user_name
    FROM follow_ups f
    LEFT JOIN users u ON f.assigned_user_id = u.id
    WHERE f.customer_id = ? OR f.lead_id = ?
    ORDER BY f.scheduled_at DESC
  `).all(id, customer.linked_lead_id || '');
    // Activities from linked lead
    let activities = [];
    if (customer.linked_lead_id) {
        activities = database_1.db.prepare(`
      SELECT * FROM lead_activities WHERE lead_id = ? ORDER BY created_at DESC
    `).all(customer.linked_lead_id);
    }
    return res.json({ customer, orders, followups, activities });
};
exports.getCustomerById = getCustomerById;
const createCustomer = (req, res) => {
    const { name, phone, alternate_phone, email, company, city, address, assigned_agent_id, notes } = req.body;
    if (!name || !phone)
        return res.status(400).json({ error: 'Name and phone are required' });
    const id = `cust-${Date.now()}`;
    const customer_code = generateCode('CUST', 'customers', 'customer_code');
    const phone_normalized = (0, database_1.normalizePhone)(phone);
    const agentId = (0, auth_1.canViewAllLeads)(req.user)
        ? (assigned_agent_id || req.user?.id)
        : req.user?.id;
    database_1.db.prepare(`
    INSERT INTO customers (
      id, customer_code, name, phone, phone_normalized, alternate_phone,
      email, company, city, address, assigned_agent_id, notes, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, customer_code, name, phone, phone_normalized, alternate_phone || null, email || null, company || null, city || null, address || null, agentId || null, notes || null, req.user?.id);
    const createdCust = database_1.db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (createdCust)
        (0, mongodb_1.syncRecordToMongo)('customers', createdCust);
    logAudit(req.user?.id, req.user?.name, 'CREATE_CUSTOMER', 'customer', id, `${req.user?.name || 'Employee'} created customer ${name} (${customer_code})`, { activityType: 'customer_created', userRole: req.user?.role, updatedData: { name, customer_code, phone } });
    return res.status(201).json({ message: 'Customer created successfully', id, customer_code });
};
exports.createCustomer = createCustomer;
const updateCustomer = (req, res) => {
    const id = paramId(req.params.id);
    const existing = database_1.db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!existing)
        return res.status(404).json({ error: 'Customer not found' });
    if (!assertCustomerAccess(req.user, existing, res))
        return;
    const { name, phone, alternate_phone, email, company, city, address, assigned_agent_id, notes } = req.body;
    const phone_normalized = phone ? (0, database_1.normalizePhone)(phone) : null;
    const nextAgentId = (0, auth_1.canViewAllLeads)(req.user)
        ? assigned_agent_id
        : existing.assigned_agent_id;
    database_1.db.prepare(`
    UPDATE customers SET
      name = COALESCE(?, name),
      phone = COALESCE(?, phone),
      phone_normalized = COALESCE(?, phone_normalized),
      alternate_phone = COALESCE(?, alternate_phone),
      email = COALESCE(?, email),
      company = COALESCE(?, company),
      city = COALESCE(?, city),
      address = COALESCE(?, address),
      assigned_agent_id = COALESCE(?, assigned_agent_id),
      notes = COALESCE(?, notes),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(name, phone, phone_normalized, alternate_phone, email, company, city, address, nextAgentId, notes, id);
    const updatedCust = database_1.db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (updatedCust)
        (0, mongodb_1.syncRecordToMongo)('customers', updatedCust);
    logAudit(req.user?.id, req.user?.name, 'UPDATE_CUSTOMER', 'customer', id, `${req.user?.name || 'Employee'} updated customer ${updatedCust?.name || existing.name} (${existing.customer_code})`, {
        activityType: 'customer_updated',
        userRole: req.user?.role,
        previousData: { name: existing.name, phone: existing.phone, city: existing.city, address: existing.address },
        updatedData: { name: updatedCust?.name, phone: updatedCust?.phone, city: updatedCust?.city, address: updatedCust?.address }
    });
    return res.json({ message: 'Customer updated successfully' });
};
exports.updateCustomer = updateCustomer;
// ================= ORDERS & MANUAL TRACKING CONTROLLERS =================
const getOrders = (req, res) => {
    const { search, customer_id, order_status, payment_status, invoice_sent, phone, range, from_date, to_date, page = 1, limit = 50 } = req.query;
    let query = `
    SELECT o.*,
      c.customer_code,
      COALESCE(NULLIF(o.customer_email, ''), c.email) as customer_email,
      COALESCE(NULLIF(o.delivery_address, ''), NULLIF(c.address, ''), o.end_location) as delivery_address,
      COALESCE(o.deposit_amount, CASE WHEN o.payment_status = 'Paid' THEN o.order_amount ELSE 0 END) as deposit_amount,
      COALESCE(o.due_balance, MAX(0, o.order_amount - COALESCE(o.deposit_amount, CASE WHEN o.payment_status = 'Paid' THEN o.order_amount ELSE 0 END))) as due_balance,
      u.name as assigned_staff_name
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    LEFT JOIN users u ON o.assigned_staff_id = u.id
    WHERE 1=1
  `;
    const params = [];
    if (!(0, auth_1.canViewAllLeads)(req.user)) {
        query += ` AND (o.assigned_staff_id = ? OR o.created_by = ? OR c.assigned_agent_id = ?)`;
        params.push(req.user.id, req.user.id, req.user.id);
    }
    if (customer_id) {
        query += ` AND o.customer_id = ?`;
        params.push(customer_id);
    }
    if (order_status) {
        query += ` AND o.order_status = ?`;
        params.push(order_status);
    }
    if (payment_status === 'due') {
        query += ` AND o.payment_status IN ('Pending', 'Partial')`;
    }
    else if (payment_status) {
        query += ` AND o.payment_status = ?`;
        params.push(payment_status);
    }
    if (invoice_sent === '1' || invoice_sent === '0') {
        query += ` AND COALESCE(o.invoice_sent, 0) = ?`;
        params.push(Number(invoice_sent));
    }
    if (phone) {
        const pNorm = (0, database_1.normalizePhone)(String(phone));
        query += ` AND o.customer_phone_normalized LIKE ?`;
        params.push(`%${pNorm}%`);
    }
    if (range === 'today') {
        query += ` AND date(o.order_date) = date('now')`;
    }
    else if (range === '7d') {
        query += ` AND date(o.order_date) >= date('now', '-7 days')`;
    }
    else if (range === '30d') {
        query += ` AND date(o.order_date) >= date('now', '-30 days')`;
    }
    else if (range === 'this_month') {
        query += ` AND strftime('%Y-%m', o.order_date) = strftime('%Y-%m', 'now')`;
    }
    else if (range === 'last_month') {
        query += ` AND strftime('%Y-%m', o.order_date) = strftime('%Y-%m', 'now', '-1 month')`;
    }
    if (from_date) {
        query += ` AND date(o.order_date) >= date(?)`;
        params.push(from_date);
    }
    if (to_date) {
        query += ` AND date(o.order_date) <= date(?)`;
        params.push(to_date);
    }
    if (search) {
        const s = `%${search}%`;
        const sNorm = `%${(0, database_1.normalizePhone)(String(search))}%`;
        query += ` AND (
      o.order_code LIKE ?
      OR o.customer_name LIKE ?
      OR COALESCE(o.customer_email, c.email, '') LIKE ?
      OR COALESCE(o.delivery_address, c.address, '') LIKE ?
      OR o.product_name LIKE ?
      OR COALESCE(o.product_details, '') LIKE ?
      OR COALESCE(o.payment_method, '') LIKE ?
      OR o.start_location LIKE ?
      OR o.current_location LIKE ?
      OR o.end_location LIKE ?
      OR c.customer_code LIKE ?
      OR o.customer_phone LIKE ?
      OR o.customer_phone_normalized LIKE ?
    )`;
        params.push(s, s, s, s, s, s, s, s, s, s, s, s, sNorm);
    }
    query += ` ORDER BY o.order_date DESC`;
    const offset = (Number(page) - 1) * Number(limit);
    const pagedQuery = `${query} LIMIT ? OFFSET ?`;
    const pagedParams = [...params, Number(limit), offset];
    const orders = database_1.db.prepare(pagedQuery).all(...pagedParams);
    const totalCount = database_1.db.prepare(`SELECT count(*) as total FROM (${query})`).get(...params);
    return res.json({
        data: orders,
        pagination: {
            total: totalCount.total,
            page: Number(page),
            limit: Number(limit),
            totalPages: Math.ceil(totalCount.total / Number(limit))
        }
    });
};
exports.getOrders = getOrders;
const getOrderById = (req, res) => {
    const id = paramId(req.params.id);
    const order = database_1.db.prepare(`
    SELECT o.*,
      c.customer_code,
      COALESCE(NULLIF(o.customer_email, ''), c.email) as customer_email,
      COALESCE(NULLIF(o.delivery_address, ''), NULLIF(c.address, ''), o.end_location) as delivery_address,
      c.address as customer_address,
      COALESCE(o.deposit_amount, CASE WHEN o.payment_status = 'Paid' THEN o.order_amount ELSE 0 END) as deposit_amount,
      COALESCE(o.due_balance, MAX(0, o.order_amount - COALESCE(o.deposit_amount, CASE WHEN o.payment_status = 'Paid' THEN o.order_amount ELSE 0 END))) as due_balance,
      u.name as assigned_staff_name
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    LEFT JOIN users u ON o.assigned_staff_id = u.id
    WHERE o.id = ?
  `).get(id);
    if (!order)
        return res.status(404).json({ error: 'Order not found' });
    if (!assertOrderAccess(req.user, order, res))
        return;
    // Get full tracking history
    const trackingHistory = database_1.db.prepare(`
    SELECT * FROM order_tracking
    WHERE order_id = ?
    ORDER BY recorded_at DESC, rowid DESC
  `).all(id);
    return res.json({ order, trackingHistory });
};
exports.getOrderById = getOrderById;
const createOrder = (req, res) => {
    const { customer_id, customer_email, customer_phone, delivery_address, order_date, product_name, product_details, quantity, order_amount, payment_status, payment_method, deposit_amount, shipping_date, invoice_sent, order_status, start_location, current_location, end_location, expected_delivery_date, delivery_notes, assigned_staff_id } = req.body;
    if (!customer_id || !product_name || order_amount === undefined) {
        return res.status(400).json({ error: 'Customer ID, product name, and order amount are required' });
    }
    const customer = database_1.db.prepare('SELECT * FROM customers WHERE id = ?').get(customer_id);
    if (!customer)
        return res.status(404).json({ error: 'Customer not found' });
    if (!assertCustomerAccess(req.user, customer, res))
        return;
    const id = `ord-${Date.now()}`;
    const order_code = generateCode('ORD', 'orders', 'order_code');
    const initialStatus = order_status || 'Order Placed';
    const finalEmail = (customer_email && String(customer_email).trim()) ? String(customer_email).trim() : (customer.email || null);
    const finalPhone = (customer_phone && String(customer_phone).trim()) ? String(customer_phone).trim() : customer.phone;
    const finalPhoneNorm = (0, database_1.normalizePhone)(finalPhone);
    const finalAddress = (delivery_address && String(delivery_address).trim())
        ? String(delivery_address).trim()
        : (customer.address ? `${customer.address}${customer.city ? `, ${customer.city}` : ''}`.trim() : (customer.city || ''));
    const initialStartLocation = (start_location && String(start_location).trim()) ? String(start_location).trim() : 'New York Logistics Center';
    const initialEndLocation = (end_location && String(end_location).trim())
        ? String(end_location).trim()
        : (finalAddress || 'Customer Delivery Address');
    const initialLocation = (current_location && String(current_location).trim()) ? String(current_location).trim() : initialStartLocation;
    const totalAmt = Math.max(0, Number(order_amount) || 0);
    const depositAmt = deposit_amount !== undefined && deposit_amount !== ''
        ? Math.max(0, Math.min(totalAmt, Number(deposit_amount) || 0))
        : payment_status === 'Paid'
            ? totalAmt
            : 0;
    const dueBal = Math.max(0, totalAmt - depositAmt);
    const computedPaymentStatus = payment_status || (dueBal === 0 && totalAmt > 0 ? 'Paid' : depositAmt > 0 ? 'Partial' : 'Pending');
    const finalOrderDate = (order_date && String(order_date).trim()) ? String(order_date).trim() : new Date().toISOString();
    const invoiceFlag = invoice_sent ? 1 : 0;
    const staffId = (0, auth_1.canViewAllLeads)(req.user)
        ? (assigned_staff_id || req.user?.id)
        : req.user?.id;
    const orderTx = database_1.db.transaction(() => {
        // 1. Insert order with 3 locations & full billing/shipping details
        database_1.db.prepare(`
      INSERT INTO orders (
        id, order_code, customer_id, customer_name, customer_phone, customer_phone_normalized,
        customer_email, delivery_address, order_date, product_name, product_details, quantity,
        order_amount, payment_status, payment_method, deposit_amount, due_balance, shipping_date,
        invoice_sent, order_status, start_location, current_location, end_location,
        expected_delivery_date, delivery_notes, assigned_staff_id, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, order_code, customer.id, customer.name, finalPhone, finalPhoneNorm, finalEmail, finalAddress || null, finalOrderDate, product_name, product_details || null, Number(quantity) || 1, totalAmt, computedPaymentStatus, payment_method || 'Bank Transfer', depositAmt, dueBal, shipping_date || null, invoiceFlag, initialStatus, initialStartLocation, initialLocation, initialEndLocation, expected_delivery_date || null, delivery_notes || null, staffId || null, req.user?.id);
        // 2. Add initial tracking event
        const trkId = `trk-${Date.now()}`;
        database_1.db.prepare(`
      INSERT INTO order_tracking (
        id, order_id, order_status, location, remarks, is_manual, updated_by_id, updated_by_name
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    `).run(trkId, id, initialStatus, initialLocation, delivery_notes || `Order initiated: ${initialStartLocation} ➔ Destination: ${initialEndLocation}`, req.user?.id, req.user?.name);
        // 3. Update customer aggregate metrics (Total Orders, Total Order Value, Latest Status)
        database_1.db.prepare(`
      UPDATE customers SET
        total_orders = total_orders + 1,
        total_order_value = total_order_value + ?,
        latest_order_date = CURRENT_TIMESTAMP,
        latest_order_status = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(Number(order_amount), initialStatus, customer.id);
    });
    orderTx();
    const createdOrder = database_1.db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    if (createdOrder)
        (0, mongodb_1.syncRecordToMongo)('orders', createdOrder);
    const createdTrk = database_1.db.prepare('SELECT * FROM order_tracking WHERE order_id = ? ORDER BY rowid DESC LIMIT 1').get(id);
    if (createdTrk)
        (0, mongodb_1.syncRecordToMongo)('order_tracking', createdTrk);
    const updatedCustAfterOrder = database_1.db.prepare('SELECT * FROM customers WHERE id = ?').get(customer.id);
    if (updatedCustAfterOrder)
        (0, mongodb_1.syncRecordToMongo)('customers', updatedCustAfterOrder);
    logAudit(req.user?.id, req.user?.name, 'CREATE_ORDER', 'order', id, `Created order ${order_code} for ${customer.name}`);
    return res.status(201).json({ message: 'Order created successfully', id, order_code });
};
exports.createOrder = createOrder;
// MANUAL LOCATION & STATUS UPDATE CONTROLLER (Supports 3 locations and tracking history)
const updateOrderLocationAndStatus = (req, res) => {
    const id = paramId(req.params.id);
    const { current_location, start_location, end_location, order_status, remarks, payment_status, invoice_sent, customer_email, customer_phone, delivery_address, product_details, order_amount, payment_method, deposit_amount, shipping_date } = req.body;
    const order = database_1.db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    if (!order)
        return res.status(404).json({ error: 'Order not found' });
    if (!assertOrderAccess(req.user, order, res))
        return;
    const newStartLocation = (start_location !== undefined && String(start_location).trim()) ? String(start_location).trim() : (order.start_location || 'Central Origin Hub');
    const newEndLocation = (end_location !== undefined && String(end_location).trim()) ? String(end_location).trim() : (order.end_location || 'Customer Delivery Address');
    const newStatus = order_status || order.order_status;
    // If status is Delivered and no specific current_location was given, it is at destination
    let newLocation = (current_location && String(current_location).trim()) ? String(current_location).trim() : order.current_location;
    if (newStatus === 'Delivered' && (!current_location || !String(current_location).trim())) {
        newLocation = newEndLocation;
    }
    const newTotalAmount = order_amount !== undefined ? Math.max(0, Number(order_amount) || 0) : Number(order.order_amount || 0);
    const prevDeposit = order.deposit_amount !== undefined && order.deposit_amount !== null ? Number(order.deposit_amount) : (order.payment_status === 'Paid' ? newTotalAmount : 0);
    const newDeposit = deposit_amount !== undefined ? Math.max(0, Math.min(newTotalAmount, Number(deposit_amount) || 0)) : prevDeposit;
    const newDueBalance = Math.max(0, newTotalAmount - newDeposit);
    const newPayment = payment_status || (newDueBalance === 0 && newTotalAmount > 0 ? 'Paid' : newDeposit > 0 ? 'Partial' : order.payment_status);
    const newPaymentMethod = payment_method !== undefined ? payment_method : (order.payment_method || 'Bank Transfer');
    const newShippingDate = shipping_date !== undefined ? (shipping_date || null) : (order.shipping_date || null);
    const newEmail = customer_email !== undefined ? (customer_email || null) : order.customer_email;
    const newPhone = customer_phone && String(customer_phone).trim() ? String(customer_phone).trim() : order.customer_phone;
    const newPhoneNorm = (0, database_1.normalizePhone)(newPhone);
    const newAddress = delivery_address !== undefined ? (delivery_address || null) : order.delivery_address;
    const newProductDetails = product_details !== undefined ? (product_details || null) : order.product_details;
    const newInvoiceSent = invoice_sent !== undefined ? (invoice_sent ? 1 : 0) : (order.invoice_sent || 0);
    const updateTx = database_1.db.transaction(() => {
        // 1. Update order
        database_1.db.prepare(`
      UPDATE orders SET
        start_location = ?,
        current_location = ?,
        end_location = ?,
        order_status = ?,
        payment_status = ?,
        payment_method = ?,
        order_amount = ?,
        deposit_amount = ?,
        due_balance = ?,
        shipping_date = ?,
        customer_email = ?,
        customer_phone = ?,
        customer_phone_normalized = ?,
        delivery_address = ?,
        product_details = ?,
        invoice_sent = ?,
        last_location_update = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newStartLocation, newLocation, newEndLocation, newStatus, newPayment, newPaymentMethod, newTotalAmount, newDeposit, newDueBalance, newShippingDate, newEmail, newPhone, newPhoneNorm, newAddress, newProductDetails, newInvoiceSent, id);
        // 2. Create permanent tracking entry
        database_1.db.prepare(`
      INSERT INTO order_tracking (
        id, order_id, order_status, location, remarks, is_manual, updated_by_id, updated_by_name
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    `).run(`trk-${Date.now()}`, id, newStatus, newLocation, remarks || `Checkpoint updated: ${newLocation} (Status: ${newStatus})`, req.user?.id, req.user?.name);
        // 3. Update customer's latest order status
        database_1.db.prepare(`
      UPDATE customers SET latest_order_status = ? WHERE id = ?
    `).run(newStatus, order.customer_id);
    });
    updateTx();
    const updatedOrder = database_1.db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    if (updatedOrder)
        (0, mongodb_1.syncRecordToMongo)('orders', updatedOrder);
    const latestTrk = database_1.db.prepare('SELECT * FROM order_tracking WHERE order_id = ? ORDER BY rowid DESC LIMIT 1').get(id);
    if (latestTrk)
        (0, mongodb_1.syncRecordToMongo)('order_tracking', latestTrk);
    const updatedCustAfterLocation = database_1.db.prepare('SELECT * FROM customers WHERE id = ?').get(order.customer_id);
    if (updatedCustAfterLocation)
        (0, mongodb_1.syncRecordToMongo)('customers', updatedCustAfterLocation);
    logAudit(req.user?.id, req.user?.name, 'UPDATE_ORDER_LOCATION', 'order', id, `Updated checkpoint to ${newLocation}, status to ${newStatus}`);
    return res.json({
        message: 'Order location and checkpoint updated successfully',
        start_location: newStartLocation,
        current_location: newLocation,
        end_location: newEndLocation,
        order_status: newStatus,
        payment_status: newPayment,
        invoice_sent: newInvoiceSent
    });
};
exports.updateOrderLocationAndStatus = updateOrderLocationAndStatus;
// ================= FOLLOW-UP MANAGEMENT CONTROLLERS =================
const getFollowUps = (req, res) => {
    const { filter, assigned_user_id, client_date, tag_id } = req.query; // filter: today, upcoming, overdue, all
    const todayDate = (typeof client_date === 'string' && client_date.trim()) || new Date().toISOString().split('T')[0];
    let query = `
    SELECT f.*, 
      u.name as assigned_user_name,
      l.customer_name as lead_name,
      l.phone as lead_phone,
      l.lead_code,
      c.name as customer_name,
      c.phone as customer_phone,
      c.customer_code
    FROM follow_ups f
    LEFT JOIN users u ON f.assigned_user_id = u.id
    LEFT JOIN leads l ON f.lead_id = l.id
    LEFT JOIN customers c ON f.customer_id = c.id
    WHERE 1=1
  `;
    const params = [];
    // Scoped users only see their own follow-ups
    if (!(0, auth_1.canViewAllLeads)(req.user)) {
        query += ` AND (f.assigned_user_id = ? OR (f.assigned_user_id IS NULL AND f.created_by = ?))`;
        params.push(req.user.id, req.user.id);
    }
    else if (assigned_user_id) {
        query += ` AND f.assigned_user_id = ?`;
        params.push(assigned_user_id);
    }
    if (tag_id && String(tag_id) !== 'undefined' && String(tag_id) !== 'null') {
        query += ` AND (
      EXISTS (SELECT 1 FROM lead_tags lt WHERE lt.lead_id = f.lead_id AND lt.tag_id = ?)
      OR EXISTS (SELECT 1 FROM follow_up_tags ft WHERE ft.follow_up_id = f.id AND ft.tag_id = ?)
    )`;
        params.push(tag_id, tag_id);
    }
    if (filter === 'today') {
        query += ` AND (date(f.scheduled_at) = ? OR substr(f.scheduled_at, 1, 10) = ? OR date(f.scheduled_at, 'localtime') = ?) AND f.status IN ('pending', 'rescheduled')`;
        params.push(todayDate, todayDate, todayDate);
    }
    else if (filter === 'upcoming') {
        query += ` AND (date(f.scheduled_at) > ? AND substr(f.scheduled_at, 1, 10) > ?) AND f.status IN ('pending', 'rescheduled')`;
        params.push(todayDate, todayDate);
    }
    else if (filter === 'overdue') {
        query += ` AND (date(f.scheduled_at) < ? OR substr(f.scheduled_at, 1, 10) < ?) AND f.status IN ('pending', 'rescheduled')`;
        params.push(todayDate, todayDate);
    }
    else if (filter === 'completed') {
        query += ` AND f.status = 'completed'`;
    }
    query += ` ORDER BY f.scheduled_at ASC`;
    const followups = database_1.db.prepare(query).all(...params);
    const tagMap = getTagsForFollowUps(followups);
    const data = followups.map((f) => ({ ...f, tags: tagMap[f.id] || [] }));
    return res.json(data);
};
exports.getFollowUps = getFollowUps;
const completeFollowUp = (req, res) => {
    const id = paramId(req.params.id);
    const { outcome, notes, schedule_next, next_scheduled_at, next_purpose, tag_ids } = req.body;
    const fup = database_1.db.prepare('SELECT * FROM follow_ups WHERE id = ?').get(id);
    if (!fup)
        return res.status(404).json({ error: 'Follow-up not found' });
    if (!(0, auth_1.canViewAllLeads)(req.user) && fup.assigned_user_id !== req.user?.id) {
        return res.status(403).json({ error: 'Unauthorized to complete this follow-up' });
    }
    let createdActId = '';
    let createdNextFupId = '';
    const tx = database_1.db.transaction(() => {
        // 1. Mark completed
        database_1.db.prepare(`
      UPDATE follow_ups SET
        status = 'completed',
        outcome = ?,
        notes = COALESCE(?, notes),
        completed_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(outcome || 'Completed', notes || null, id);
        // 2. Add activity if associated with lead
        if (fup.lead_id) {
            createdActId = `act-${Date.now()}`;
            database_1.db.prepare(`
        INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, outcome, user_id, user_name)
        VALUES (?, ?, 'call', 'Follow-up Completed', ?, ?, ?, ?)
      `).run(createdActId, fup.lead_id, notes || fup.purpose, outcome || 'Completed', req.user?.id, req.user?.name);
        }
        // 3. Update tags if passed
        if (Array.isArray(tag_ids)) {
            setFollowUpTags(id, tag_ids, fup.lead_id);
        }
        // 4. If user requested another follow-up immediately
        if (schedule_next && next_scheduled_at) {
            createdNextFupId = `fup-${Date.now()}-next`;
            database_1.db.prepare(`
        INSERT INTO follow_ups (id, lead_id, customer_id, assigned_user_id, scheduled_at, purpose, notes, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(createdNextFupId, fup.lead_id, fup.customer_id, fup.assigned_user_id, next_scheduled_at, next_purpose || 'Subsequent Follow-up', notes || null, req.user?.id);
            if (fup.lead_id) {
                database_1.db.prepare('UPDATE leads SET next_followup_at = ? WHERE id = ?').run(next_scheduled_at, fup.lead_id);
            }
        }
    });
    tx();
    const completedFup = database_1.db.prepare('SELECT * FROM follow_ups WHERE id = ?').get(id);
    if (completedFup)
        (0, mongodb_1.syncRecordToMongo)('follow_ups', completedFup);
    if (createdActId) {
        const actRow = database_1.db.prepare('SELECT * FROM lead_activities WHERE id = ?').get(createdActId);
        if (actRow)
            (0, mongodb_1.syncRecordToMongo)('lead_activities', actRow);
    }
    if (createdNextFupId) {
        const nextFupRow = database_1.db.prepare('SELECT * FROM follow_ups WHERE id = ?').get(createdNextFupId);
        if (nextFupRow)
            (0, mongodb_1.syncRecordToMongo)('follow_ups', nextFupRow);
    }
    if (fup.lead_id && schedule_next && next_scheduled_at) {
        const updatedLead = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(fup.lead_id);
        if (updatedLead)
            (0, mongodb_1.syncRecordToMongo)('leads', updatedLead);
    }
    logAudit(req.user?.id, req.user?.name, 'COMPLETE_FOLLOWUP', 'follow_up', id, `${req.user?.name || 'Employee'} completed follow-up "${fup.purpose}" (${outcome || 'Completed'})`, {
        activityType: 'followup_completed',
        userRole: req.user?.role,
        previousData: { status: fup.status },
        updatedData: { status: 'completed', outcome: outcome || 'Completed' }
    });
    return res.json({ message: 'Follow-up completed successfully' });
};
exports.completeFollowUp = completeFollowUp;
const rescheduleFollowUp = (req, res) => {
    const { id } = req.params;
    const { scheduled_at, notes } = req.body;
    if (!scheduled_at)
        return res.status(400).json({ error: 'New scheduled date/time is required' });
    const fup = database_1.db.prepare('SELECT * FROM follow_ups WHERE id = ?').get(id);
    if (!fup)
        return res.status(404).json({ error: 'Follow-up not found' });
    if (!(0, auth_1.canViewAllLeads)(req.user) && fup.assigned_user_id !== req.user?.id) {
        return res.status(403).json({ error: 'Unauthorized to reschedule this follow-up' });
    }
    database_1.db.prepare(`
    UPDATE follow_ups SET
      scheduled_at = ?,
      notes = COALESCE(?, notes),
      status = 'pending',
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(scheduled_at, notes, id);
    const rescheduledFup = database_1.db.prepare('SELECT * FROM follow_ups WHERE id = ?').get(id);
    if (rescheduledFup)
        (0, mongodb_1.syncRecordToMongo)('follow_ups', rescheduledFup);
    if (fup.lead_id) {
        database_1.db.prepare('UPDATE leads SET next_followup_at = ? WHERE id = ?').run(scheduled_at, fup.lead_id);
        const updatedLead = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(fup.lead_id);
        if (updatedLead)
            (0, mongodb_1.syncRecordToMongo)('leads', updatedLead);
        const actId = `act-${Date.now()}`;
        database_1.db.prepare(`
      INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, user_id, user_name)
      VALUES (?, ?, 'meeting', 'Follow-up Rescheduled', ?, ?, ?)
    `).run(actId, fup.lead_id, `Rescheduled to ${scheduled_at}. ${notes || ''}`, req.user?.id, req.user?.name);
        const actRow = database_1.db.prepare('SELECT * FROM lead_activities WHERE id = ?').get(actId);
        if (actRow)
            (0, mongodb_1.syncRecordToMongo)('lead_activities', actRow);
    }
    logAudit(req.user?.id, req.user?.name, 'RESCHEDULE_FOLLOWUP', 'follow_up', String(id), `${req.user?.name || 'Employee'} rescheduled follow-up "${fup.purpose}" to ${scheduled_at}`, {
        activityType: 'followup_rescheduled',
        userRole: req.user?.role,
        previousData: { scheduled_at: fup.scheduled_at },
        updatedData: { scheduled_at }
    });
    return res.json({ message: 'Follow-up rescheduled successfully' });
};
exports.rescheduleFollowUp = rescheduleFollowUp;
const createFollowUp = (req, res) => {
    const { lead_id, customer_id, assigned_user_id, scheduled_at, purpose, notes, tag_ids } = req.body;
    if (!scheduled_at)
        return res.status(400).json({ error: 'Scheduled date/time is required' });
    if (!purpose)
        return res.status(400).json({ error: 'Purpose is required' });
    const id = `fup-${Date.now()}`;
    const assignedId = (0, auth_1.canViewAllLeads)(req.user)
        ? (assigned_user_id || req.user?.id)
        : req.user?.id;
    if (!assignedId) {
        return res.status(400).json({ error: 'Assigned user is required' });
    }
    database_1.db.prepare(`
    INSERT INTO follow_ups (id, lead_id, customer_id, assigned_user_id, scheduled_at, purpose, notes, status, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `).run(id, lead_id || null, customer_id || null, assignedId, scheduled_at, purpose, notes || null, req.user?.id || null);
    const createdFup = database_1.db.prepare('SELECT * FROM follow_ups WHERE id = ?').get(id);
    if (createdFup)
        (0, mongodb_1.syncRecordToMongo)('follow_ups', createdFup);
    if (Array.isArray(tag_ids)) {
        setFollowUpTags(id, tag_ids, lead_id);
    }
    if (lead_id) {
        database_1.db.prepare('UPDATE leads SET next_followup_at = ? WHERE id = ?').run(scheduled_at, lead_id);
        const updatedLead = database_1.db.prepare('SELECT * FROM leads WHERE id = ?').get(lead_id);
        if (updatedLead)
            (0, mongodb_1.syncRecordToMongo)('leads', updatedLead);
        const actId = `act-${Date.now()}`;
        database_1.db.prepare(`
      INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, user_id, user_name)
      VALUES (?, ?, 'meeting', 'Follow-up Scheduled', ?, ?, ?)
    `).run(actId, lead_id, `Follow-up scheduled for ${scheduled_at}: ${purpose}`, req.user?.id, req.user?.name);
        const actRow = database_1.db.prepare('SELECT * FROM lead_activities WHERE id = ?').get(actId);
        if (actRow)
            (0, mongodb_1.syncRecordToMongo)('lead_activities', actRow);
    }
    logAudit(req.user?.id, req.user?.name, 'CREATE_FOLLOWUP', 'follow_up', id, `${req.user?.name || 'Employee'} scheduled follow-up "${purpose}" for ${scheduled_at}`, {
        activityType: /meeting|demo|visit/i.test(purpose) ? 'meeting_scheduled' : 'followup_scheduled',
        userRole: req.user?.role,
        updatedData: { purpose, scheduled_at, assigned_user_id: assignedId }
    });
    return res.status(201).json({ message: 'Follow-up created successfully', id });
};
exports.createFollowUp = createFollowUp;
const updateFollowUpTags = (req, res) => {
    const id = paramId(req.params.id);
    const { tag_ids } = req.body;
    if (!Array.isArray(tag_ids)) {
        return res.status(400).json({ error: 'tag_ids must be an array of tag IDs' });
    }
    const fup = database_1.db.prepare('SELECT * FROM follow_ups WHERE id = ?').get(id);
    if (!fup)
        return res.status(404).json({ error: 'Follow-up not found' });
    if (!(0, auth_1.canViewAllLeads)(req.user) && fup.assigned_user_id !== req.user?.id) {
        return res.status(403).json({ error: 'Unauthorized to update this follow-up' });
    }
    setFollowUpTags(id, tag_ids, fup.lead_id);
    const updatedTags = getTagsForFollowUps([fup])[id] || [];
    return res.json({ message: 'Tags updated successfully', tags: updatedTags });
};
exports.updateFollowUpTags = updateFollowUpTags;
// ================= GLOBAL SEARCH CONTROLLER =================
const globalSearch = (req, res) => {
    const query = String(req.query.q || '').trim();
    if (!query) {
        return res.json({ customers: [], leads: [], orders: [] });
    }
    const phoneNorm = (0, database_1.normalizePhone)(query);
    const wildcard = `%${query}%`;
    const wildcardNorm = phoneNorm ? `%${phoneNorm}%` : null;
    const digitsOnly = query.replace(/\D/g, '');
    const numberWildcard = digitsOnly ? `%${digitsOnly}%` : null;
    const scoped = !(0, auth_1.canViewAllLeads)(req.user);
    // 1. Search Customers
    let customerSql = `
    SELECT c.*, u.name as assigned_agent_name, l.lead_code as original_lead_code
    FROM customers c
    LEFT JOIN users u ON c.assigned_agent_id = u.id
    LEFT JOIN leads l ON c.linked_lead_id = l.id
    WHERE (
      c.name LIKE ? OR c.customer_code LIKE ? OR c.email LIKE ? OR c.phone LIKE ?
      OR c.company LIKE ? OR c.city LIKE ? OR c.address LIKE ?
  `;
    const custParams = [wildcard, wildcard, wildcard, wildcard, wildcard, wildcard, wildcard];
    if (wildcardNorm) {
        customerSql += ` OR c.phone_normalized LIKE ?`;
        custParams.push(wildcardNorm);
    }
    if (numberWildcard) {
        customerSql += ` OR c.customer_code LIKE ?`;
        custParams.push(numberWildcard);
    }
    customerSql += `)`;
    if (scoped) {
        customerSql += ` AND (c.assigned_agent_id = ? OR (c.assigned_agent_id IS NULL AND c.created_by = ?))`;
        custParams.push(req.user.id, req.user.id);
    }
    customerSql += ` LIMIT 20`;
    const customers = database_1.db.prepare(customerSql).all(...custParams);
    // 2. Search Leads
    let leadSql = `
    SELECT l.*, u.name as assigned_agent_name, fs.name as stage_name, fs.color as stage_color
    FROM leads l
    LEFT JOIN users u ON l.assigned_agent_id = u.id
    LEFT JOIN funnel_stages fs ON l.stage_id = fs.id
    WHERE (
      l.customer_name LIKE ? OR l.lead_code LIKE ? OR l.email LIKE ? OR l.phone LIKE ?
      OR l.company_name LIKE ? OR l.city LIKE ? OR l.lead_source LIKE ?
  `;
    const leadParams = [wildcard, wildcard, wildcard, wildcard, wildcard, wildcard, wildcard];
    if (wildcardNorm) {
        leadSql += ` OR l.phone_normalized LIKE ?`;
        leadParams.push(wildcardNorm);
    }
    if (numberWildcard) {
        leadSql += ` OR l.lead_code LIKE ?`;
        leadParams.push(numberWildcard);
    }
    leadSql += `)`;
    if (scoped) {
        leadSql += ` AND (l.assigned_agent_id = ? OR (l.assigned_agent_id IS NULL AND l.created_by = ?))`;
        leadParams.push(req.user.id, req.user.id);
    }
    leadSql += ` LIMIT 20`;
    const leads = database_1.db.prepare(leadSql).all(...leadParams);
    // 3. Search Orders
    let orderSql = `
    SELECT o.*, c.customer_code, u.name as assigned_staff_name
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    LEFT JOIN users u ON o.assigned_staff_id = u.id
    WHERE (
      o.order_code LIKE ? OR o.customer_name LIKE ? OR o.product_name LIKE ? OR o.customer_phone LIKE ?
      OR o.start_location LIKE ? OR o.current_location LIKE ? OR o.end_location LIKE ? OR c.customer_code LIKE ?
  `;
    const orderParams = [wildcard, wildcard, wildcard, wildcard, wildcard, wildcard, wildcard, wildcard];
    if (wildcardNorm) {
        orderSql += ` OR o.customer_phone_normalized LIKE ?`;
        orderParams.push(wildcardNorm);
    }
    if (numberWildcard) {
        orderSql += ` OR o.order_code LIKE ?`;
        orderParams.push(numberWildcard);
    }
    if (customers.length > 0) {
        const placeholders = customers.map(() => '?').join(',');
        orderSql += ` OR o.customer_id IN (${placeholders})`;
        orderParams.push(...customers.map((c) => c.id));
    }
    orderSql += `)`;
    if (scoped) {
        orderSql += ` AND (o.assigned_staff_id = ? OR o.created_by = ? OR c.assigned_agent_id = ?)`;
        orderParams.push(req.user.id, req.user.id, req.user.id);
    }
    orderSql += ` ORDER BY o.order_date DESC LIMIT 30`;
    const orders = database_1.db.prepare(orderSql).all(...orderParams);
    // Attach all linked orders directly to customer objects for unified representation
    const customersWithOrders = customers.map(c => {
        const custOrders = orders.filter(o => o.customer_id === c.id);
        return {
            ...c,
            linked_orders: custOrders
        };
    });
    return res.json({
        query,
        phone_normalized: phoneNorm,
        customers: customersWithOrders,
        leads,
        orders
    });
};
exports.globalSearch = globalSearch;
// ================= DASHBOARD & ANALYTICS CONTROLLER =================
const getAnalytics = (req, res) => {
    const { range = 'this_month', from, to } = req.query; // today, 7d, 30d, this_month, last_month, all, custom
    let dateFilter = '';
    if (range === 'today') {
        dateFilter = "AND date(created_at) = date('now')";
    }
    else if (range === '7d') {
        dateFilter = "AND date(created_at) >= date('now', '-7 days')";
    }
    else if (range === '30d') {
        dateFilter = "AND date(created_at) >= date('now', '-30 days')";
    }
    else if (range === 'this_month') {
        dateFilter = "AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')";
    }
    else if (range === 'last_month') {
        dateFilter = "AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', '-1 month')";
    }
    else if (range === 'custom' && from && to) {
        // Validate YYYY-MM-DD to avoid SQL injection via query params
        const fromStr = String(from);
        const toStr = String(to);
        const isoDate = /^\d{4}-\d{2}-\d{2}$/;
        if (isoDate.test(fromStr) && isoDate.test(toStr)) {
            dateFilter = `AND date(created_at) >= date('${fromStr}') AND date(created_at) <= date('${toStr}')`;
        }
    }
    const scoped = !(0, auth_1.canViewAllLeads)(req.user);
    const uid = req.user?.id || '';
    if (scoped && !isSafeSqlId(uid)) {
        return res.status(400).json({ error: 'Invalid user context' });
    }
    const leadScope = scoped ? `AND (assigned_agent_id = '${uid}' OR (assigned_agent_id IS NULL AND created_by = '${uid}'))` : '';
    const leadScopeAliased = scoped ? `AND (l.assigned_agent_id = '${uid}' OR (l.assigned_agent_id IS NULL AND l.created_by = '${uid}'))` : '';
    const fupScope = scoped ? `AND (assigned_user_id = '${uid}' OR (assigned_user_id IS NULL AND created_by = '${uid}'))` : '';
    const fupScopeAliased = scoped ? `AND (f.assigned_user_id = '${uid}' OR (f.assigned_user_id IS NULL AND f.created_by = '${uid}'))` : '';
    const orderScope = scoped
        ? `AND (assigned_staff_id = '${uid}' OR created_by = '${uid}' OR customer_id IN (SELECT id FROM customers WHERE assigned_agent_id = '${uid}'))`
        : '';
    const orderScopeAliased = scoped
        ? `AND (o.assigned_staff_id = '${uid}' OR o.created_by = '${uid}' OR o.customer_id IN (SELECT id FROM customers WHERE assigned_agent_id = '${uid}'))`
        : '';
    // 1. Total Leads, New Leads, Hot Leads & Lead Invoices Sent
    const totalLeadsRow = database_1.db.prepare(`SELECT count(*) as count FROM leads WHERE 1=1 ${dateFilter} ${leadScope}`).get();
    const totalLeads = totalLeadsRow.count;
    const leadAliasedDateFilter = dateFilter.replace(/created_at/g, 'l.created_at');
    const newLeadsRow = database_1.db.prepare(`
    SELECT count(*) as count FROM leads l
    LEFT JOIN funnel_stages fs ON fs.id = l.stage_id
    WHERE (l.stage_id = 'stg-1' OR fs.name = 'New Lead') ${leadAliasedDateFilter} ${leadScopeAliased}
  `).get();
    const newLeads = newLeadsRow.count;
    const hotLeadsRow = database_1.db.prepare(`
    SELECT count(DISTINCT l.id) as count FROM leads l
    JOIN lead_tags lt ON lt.lead_id = l.id
    JOIN tags t ON t.id = lt.tag_id
    WHERE LOWER(t.name) LIKE '%hot%' AND t.is_active = 1 ${leadAliasedDateFilter} ${leadScopeAliased}
  `).get();
    const hotLeads = hotLeadsRow.count;
    const leadInvoicesSentRow = database_1.db.prepare(`
    SELECT count(DISTINCT l.id) as count FROM leads l
    WHERE (
      l.stage_id = 'stg-7'
      OR EXISTS (SELECT 1 FROM lead_tags lt JOIN tags t ON t.id = lt.tag_id WHERE lt.lead_id = l.id AND LOWER(t.name) LIKE '%invoice%' AND t.is_active = 1)
      OR EXISTS (SELECT 1 FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE COALESCE(o.invoice_sent, 0) = 1 AND (c.linked_lead_id = l.id OR l.converted_customer_id = o.customer_id))
    ) ${leadAliasedDateFilter} ${leadScopeAliased}
  `).get();
    const leadInvoicesSent = leadInvoicesSentRow.count;
    // Total Calls (all calls: new lead/lead calls + follow-up calls)
    const callActDateFilter = dateFilter.replace(/created_at/g, 'la.created_at');
    const callActScope = scoped ? `AND (la.user_id = '${uid}' OR l.assigned_agent_id = '${uid}')` : '';
    const leadCallStats = database_1.db.prepare(`
    SELECT
      COUNT(*) as total_lead_calls,
      SUM(CASE WHEN la.title = 'Follow-up Completed' THEN 1 ELSE 0 END) as followup_lead_calls
    FROM lead_activities la
    LEFT JOIN leads l ON l.id = la.lead_id
    WHERE la.activity_type = 'call' ${callActDateFilter} ${callActScope}
  `).get();
    const fupCallDateFilter = dateFilter.replace(/created_at/g, 'COALESCE(f.completed_at, f.scheduled_at)');
    const fupOnlyCallsRow = database_1.db.prepare(`
    SELECT COUNT(*) as count FROM follow_ups f
    WHERE f.status = 'completed'
      ${fupCallDateFilter}
      ${fupScopeAliased}
      AND (
        f.lead_id IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM lead_activities la
          WHERE la.lead_id = f.lead_id AND la.activity_type = 'call' AND la.title = 'Follow-up Completed'
        )
      )
  `).get();
    const totalLeadCalls = leadCallStats?.total_lead_calls || 0;
    const followUpCalls = (leadCallStats?.followup_lead_calls || 0) + (fupOnlyCallsRow?.count || 0);
    const newLeadCalls = Math.max(0, totalLeadCalls - (leadCallStats?.followup_lead_calls || 0));
    const totalCalls = totalLeadCalls + (fupOnlyCallsRow?.count || 0);
    // 2. Pending Follow-ups
    const pendingFollowUpsRow = database_1.db.prepare(`
    SELECT count(*) as count FROM follow_ups WHERE status = 'pending' ${fupScope}
  `).get();
    const pendingFollowUps = pendingFollowUpsRow.count;
    const overdueFollowUpsCountRow = database_1.db.prepare(`
    SELECT count(*) as count FROM follow_ups
    WHERE status = 'pending' AND scheduled_at < datetime('now') ${fupScope}
  `).get();
    const overdueFollowUpsCount = overdueFollowUpsCountRow.count;
    // Converted (kept for source/agent sections)
    const convertedLeadsRow = database_1.db.prepare(`SELECT count(*) as count FROM leads WHERE is_converted = 1 ${dateFilter} ${leadScope}`).get();
    const convertedLeads = convertedLeadsRow.count;
    // 3–5. Orders: Invoice Sent / Due Payment / Total Orders
    const orderDateFilter = dateFilter.replace(/created_at/g, 'order_date');
    const totalOrdersRow = database_1.db.prepare(`SELECT count(*) as count, COALESCE(SUM(order_amount), 0) as total_revenue FROM orders WHERE 1=1 ${orderDateFilter} ${orderScope}`).get();
    const totalOrders = totalOrdersRow.count;
    const totalRevenue = totalOrdersRow.total_revenue;
    const invoiceStats = database_1.db.prepare(`
    SELECT
      SUM(CASE WHEN COALESCE(invoice_sent, 0) = 1 THEN 1 ELSE 0 END) as invoices_sent,
      SUM(CASE WHEN COALESCE(invoice_sent, 0) = 0 THEN 1 ELSE 0 END) as invoices_pending
    FROM orders
    WHERE 1=1 ${orderDateFilter} ${orderScope}
  `).get();
    const invoicesSent = invoiceStats?.invoices_sent || 0;
    const invoicesPending = invoiceStats?.invoices_pending || 0;
    const duePaymentRow = database_1.db.prepare(`
    SELECT count(*) as count, COALESCE(SUM(COALESCE(due_balance, MAX(0, order_amount - COALESCE(deposit_amount, 0)))), 0) as due_amount
    FROM orders
    WHERE payment_status IN ('Pending', 'Partial') ${orderDateFilter} ${orderScope}
  `).get();
    const duePayments = duePaymentRow.count;
    const duePaymentAmount = duePaymentRow.due_amount;
    // Lead Conversion Rate
    const conversionRate = totalLeads > 0 ? ((convertedLeads / totalLeads) * 100).toFixed(1) : '0.0';
    // Leads Generated Over Time (Last 14 days)
    const leadsOverTime = database_1.db.prepare(`
    SELECT date(created_at) as date, count(*) as count
    FROM leads
    WHERE date(created_at) >= date('now', '-14 days') ${leadScope}
    GROUP BY date(created_at)
    ORDER BY date ASC
  `).all();
    // Lead Source Performance
    const sourcePerformance = database_1.db.prepare(`
    SELECT lead_source, count(*) as total,
      SUM(CASE WHEN is_converted = 1 THEN 1 ELSE 0 END) as converted_count,
      COALESCE(SUM(estimated_deal_value), 0) as total_deal_value
    FROM leads
    WHERE 1=1 ${dateFilter} ${leadScope}
    GROUP BY lead_source
    ORDER BY total DESC
  `).all();
    // Agent Performance (dynamically includes all active non-admin roles)
    const agentPerformance = database_1.db.prepare(`
    SELECT u.name as agent_name, u.avatar,
      COUNT(l.id) as total_leads,
      SUM(CASE WHEN l.is_converted = 1 THEN 1 ELSE 0 END) as converted_leads,
      COALESCE(SUM(l.estimated_deal_value), 0) as total_deal_value
    FROM users u
    LEFT JOIN leads l ON l.assigned_agent_id = u.id ${dateFilter.replace(/created_at/g, 'l.created_at')}
    WHERE u.role != 'admin' AND (u.status IS NULL OR u.status = 'active') ${scoped ? `AND u.id = '${uid}'` : ''}
    GROUP BY u.id
    ORDER BY converted_leads DESC, total_leads DESC
  `).all();
    // Sales Funnel Overview
    const funnelOverview = database_1.db.prepare(`
    SELECT fs.id, fs.name, fs.color, fs.order_index,
      COUNT(l.id) as lead_count,
      COALESCE(SUM(l.estimated_deal_value), 0) as deal_value
    FROM funnel_stages fs
    LEFT JOIN leads l ON l.stage_id = fs.id AND l.is_converted = 0 ${leadScopeAliased}
    WHERE fs.is_active = 1
    GROUP BY fs.id
    ORDER BY fs.order_index ASC
  `).all();
    // Upcoming & Overdue follow-ups
    const overdueFollowUps = database_1.db.prepare(`
    SELECT f.*, l.customer_name as lead_name, l.phone as lead_phone, u.name as agent_name
    FROM follow_ups f
    LEFT JOIN leads l ON f.lead_id = l.id
    LEFT JOIN users u ON f.assigned_user_id = u.id
    WHERE f.scheduled_at < datetime('now') AND f.status = 'pending' ${fupScopeAliased}
    ORDER BY f.scheduled_at ASC
    LIMIT 5
  `).all();
    const upcomingFollowUps = database_1.db.prepare(`
    SELECT f.*, l.customer_name as lead_name, l.phone as lead_phone, u.name as agent_name
    FROM follow_ups f
    LEFT JOIN leads l ON f.lead_id = l.id
    LEFT JOIN users u ON f.assigned_user_id = u.id
    WHERE f.scheduled_at >= datetime('now') AND f.status = 'pending' ${fupScopeAliased}
    ORDER BY f.scheduled_at ASC
    LIMIT 5
  `).all();
    // Recent Lead Activities
    const recentActivities = database_1.db.prepare(`
    SELECT a.*, l.customer_name as lead_name, l.lead_code
    FROM lead_activities a
    LEFT JOIN leads l ON a.lead_id = l.id
    WHERE 1=1 ${leadScopeAliased}
    ORDER BY a.created_at DESC
    LIMIT 8
  `).all();
    // Recent Orders
    const recentOrders = database_1.db.prepare(`
    SELECT o.*, c.customer_code
    FROM orders o
    LEFT JOIN customers c ON o.customer_id = c.id
    WHERE 1=1 ${orderScopeAliased}
    ORDER BY o.order_date DESC
    LIMIT 6
  `).all();
    return res.json({
        metrics: {
            totalLeads,
            newLeads,
            hotLeads,
            totalCalls,
            newLeadCalls,
            followUpCalls,
            leadInvoicesSent,
            pendingFollowUps,
            overdueFollowUpsCount,
            invoicesSent,
            invoicesPending,
            duePayments,
            duePaymentAmount,
            totalOrders,
            totalRevenue,
            convertedLeads,
            conversionRate
        },
        leadsOverTime,
        sourcePerformance,
        agentPerformance,
        funnelOverview,
        overdueFollowUps,
        upcomingFollowUps,
        recentActivities,
        recentOrders
    });
};
exports.getAnalytics = getAnalytics;
// ================= WEB FORMS CONTROLLERS =================
// Public form retrieval (no auth required)
const getPublicForm = (req, res) => {
    const { idOrSlug } = req.params;
    const form = database_1.db.prepare(`
    SELECT id, title, slug, description, fields, theme_color, button_text, success_message, redirect_url, is_active
    FROM web_forms
    WHERE (id = ? OR slug = ?) AND is_active = 1
  `).get(idOrSlug, idOrSlug);
    if (!form) {
        return res.status(404).json({ error: 'Form not found or is currently inactive.' });
    }
    try {
        form.fields = JSON.parse(form.fields);
    }
    catch {
        form.fields = [];
    }
    return res.json(form);
};
exports.getPublicForm = getPublicForm;
// Public form submission (no auth required)
const submitPublicForm = (req, res) => {
    const { idOrSlug } = req.params;
    const { answers, _hp } = req.body;
    // Honeypot: bots fill hidden fields — silently accept without creating a lead
    if (_hp) {
        return res.json({
            success: true,
            message: 'Thank you! Your information has been received.'
        });
    }
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
        return res.status(400).json({ error: 'Form submission answers are required.' });
    }
    if (Object.keys(answers).length > 80) {
        return res.status(400).json({ error: 'Form submission is too large.' });
    }
    const form = database_1.db.prepare(`
    SELECT * FROM web_forms WHERE (id = ? OR slug = ?) AND is_active = 1
  `).get(idOrSlug, idOrSlug);
    if (!form) {
        return res.status(404).json({ error: 'Form not found or is currently inactive.' });
    }
    let fields = [];
    try {
        fields = JSON.parse(form.fields);
    }
    catch {
        fields = [];
    }
    // Validate required fields
    for (const f of fields) {
        if (f.required) {
            const val = answers[f.id];
            if (val === undefined || val === null || String(val).trim() === '') {
                return res.status(400).json({ error: `Please provide "${f.label}".` });
            }
        }
    }
    // Extract mapped lead fields
    let customer_name = '';
    let phone = '';
    let email = '';
    let company_name = '';
    let city = '';
    let estimated_deal_value = 0;
    let user_notes = '';
    for (const f of fields) {
        const val = answers[f.id];
        if (val === undefined || val === null)
            continue;
        const strVal = String(val).trim();
        if (f.mapToLeadField === 'customer_name' || f.id === 'field_name' || f.id === 'name') {
            if (!customer_name)
                customer_name = strVal;
        }
        else if (f.mapToLeadField === 'phone' || f.id === 'field_phone' || f.id === 'phone') {
            if (!phone)
                phone = strVal;
        }
        else if (f.mapToLeadField === 'email' || f.id === 'field_email' || f.id === 'email') {
            if (!email)
                email = strVal;
        }
        else if (f.mapToLeadField === 'company_name' || f.id === 'field_company' || f.id === 'company') {
            if (!company_name)
                company_name = strVal;
        }
        else if (f.mapToLeadField === 'city' || f.id === 'field_city' || f.id === 'city') {
            if (!city)
                city = strVal;
        }
        else if (f.mapToLeadField === 'estimated_deal_value' || f.id === 'field_budget') {
            const num = Number(val);
            if (!isNaN(num) && num > 0)
                estimated_deal_value = num;
        }
        else if (f.mapToLeadField === 'notes' || f.id === 'field_notes') {
            if (strVal)
                user_notes = user_notes ? `${user_notes}\n${strVal}` : strVal;
        }
    }
    // Fallback customer name if none provided
    if (!customer_name) {
        const firstNonEmpty = fields.find(f => f.type === 'text' && answers[f.id]);
        customer_name = firstNonEmpty ? String(answers[firstNonEmpty.id]).trim() : 'Website Visitor';
    }
    const phone_normalized = (0, database_1.normalizePhone)(phone);
    const lead_id = `lead-${Date.now()}`;
    const lead_code = generateCode('LD', 'leads', 'lead_code');
    const lead_source = form.source_name || 'Website Form';
    const stage_id = form.stage_id || 'stg-1';
    const assigned_agent_id = form.assigned_agent_id || null;
    // Build full activity details formatted text
    const formattedSummary = fields.map(f => {
        const raw = answers[f.id];
        const displayVal = Array.isArray(raw) ? raw.join(', ') : (raw !== undefined && raw !== null ? String(raw) : '—');
        return `• ${f.label}: ${displayVal}`;
    }).join('\n');
    const fullNotes = user_notes
        ? `${user_notes}\n\n[Form: ${form.title}]\n${formattedSummary}`
        : `[Form: ${form.title}]\n${formattedSummary}`;
    const submitTx = database_1.db.transaction(() => {
        // Ensure lead source exists in lead_sources table
        database_1.db.prepare(`
      INSERT OR IGNORE INTO lead_sources (id, name, icon)
      VALUES (?, ?, 'Globe')
    `).run(`src-${lead_source.toLowerCase().replace(/[^a-z0-9]/g, '-')}`, lead_source);
        // Insert lead
        database_1.db.prepare(`
      INSERT INTO leads (
        id, lead_code, customer_name, phone, phone_normalized, email,
        company_name, city, lead_source, assigned_agent_id, stage_id,
        priority, conversion_likelihood, estimated_deal_value, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'High', 'Medium', ?, ?, 'web_form')
    `).run(lead_id, lead_code, customer_name, phone, phone_normalized, email || null, company_name || null, city || null, lead_source, assigned_agent_id, stage_id, estimated_deal_value, fullNotes);
        // Insert lead activity
        database_1.db.prepare(`
      INSERT INTO lead_activities (id, lead_id, activity_type, title, notes, outcome, user_name)
      VALUES (?, ?, 'system', ?, ?, 'Captured', 'Public Web Form')
    `).run(`act-${Date.now()}`, lead_id, `Online Lead Captured: ${form.title}`, formattedSummary);
        // Increment submission counter
        database_1.db.prepare('UPDATE web_forms SET submission_count = submission_count + 1 WHERE id = ?').run(form.id);
        // Audit log
        logAudit('system', 'Public Form', 'CAPTURE_LEAD', 'lead', lead_id, `Captured lead ${customer_name} (${lead_code}) via form "${form.title}"`);
    });
    submitTx();
    return res.json({
        success: true,
        message: form.success_message || 'Thank you! Your information has been received.',
        redirect_url: form.redirect_url || null
    });
};
exports.submitPublicForm = submitPublicForm;
// Admin list all web forms
const getForms = (req, res) => {
    const forms = database_1.db.prepare(`
    SELECT f.*, u.name as assigned_agent_name, s.name as stage_name
    FROM web_forms f
    LEFT JOIN users u ON f.assigned_agent_id = u.id
    LEFT JOIN funnel_stages s ON f.stage_id = s.id
    ORDER BY f.created_at DESC
  `).all();
    const parsed = forms.map(f => {
        try {
            f.fields = JSON.parse(f.fields);
        }
        catch {
            f.fields = [];
        }
        return f;
    });
    return res.json(parsed);
};
exports.getForms = getForms;
// Admin get single form
const getFormById = (req, res) => {
    const { id } = req.params;
    const form = database_1.db.prepare(`
    SELECT f.*, u.name as assigned_agent_name, s.name as stage_name
    FROM web_forms f
    LEFT JOIN users u ON f.assigned_agent_id = u.id
    LEFT JOIN funnel_stages s ON f.stage_id = s.id
    WHERE f.id = ?
  `).get(id);
    if (!form)
        return res.status(404).json({ error: 'Form not found' });
    try {
        form.fields = JSON.parse(form.fields);
    }
    catch {
        form.fields = [];
    }
    return res.json(form);
};
exports.getFormById = getFormById;
// Admin create form
const createForm = (req, res) => {
    const { title, slug, description, source_name, assigned_agent_id, stage_id, fields, theme_color, button_text, success_message, redirect_url } = req.body;
    if (!title || !title.trim()) {
        return res.status(400).json({ error: 'Form title is required' });
    }
    const id = `form-${Date.now()}`;
    const baseSlug = (slug && slug.trim()) ? slug.trim() : title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    let finalSlug = baseSlug || `form-${Math.floor(1000 + Math.random() * 9000)}`;
    // Ensure unique slug
    const existing = database_1.db.prepare('SELECT id FROM web_forms WHERE slug = ?').get(finalSlug);
    if (existing) {
        finalSlug = `${finalSlug}-${Math.floor(100 + Math.random() * 900)}`;
    }
    const fieldsJson = Array.isArray(fields) ? JSON.stringify(fields) : '[]';
    database_1.db.prepare(`
    INSERT INTO web_forms (
      id, title, slug, description, source_name, assigned_agent_id, stage_id,
      fields, theme_color, button_text, success_message, redirect_url, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, title.trim(), finalSlug, description || '', source_name || 'Website Form', assigned_agent_id || null, stage_id || 'stg-1', fieldsJson, theme_color || '#10b981', button_text || 'Submit Inquiry', success_message || 'Thank you! Your information has been received. Our team will contact you shortly.', redirect_url || null, req.user?.id || 'admin');
    logAudit(req.user?.id, req.user?.name, 'CREATE_FORM', 'web_form', id, `Created lead capture form "${title}"`);
    return res.status(201).json({ id, slug: finalSlug, message: 'Form created successfully' });
};
exports.createForm = createForm;
// Admin update form
const updateForm = (req, res) => {
    const { id } = req.params;
    const { title, slug, description, source_name, assigned_agent_id, stage_id, fields, theme_color, button_text, success_message, redirect_url, is_active } = req.body;
    const existing = database_1.db.prepare('SELECT id, slug FROM web_forms WHERE id = ?').get(id);
    if (!existing)
        return res.status(404).json({ error: 'Form not found' });
    let finalSlug = existing.slug;
    if (slug && slug.trim() && slug.trim() !== existing.slug) {
        const slugCheck = database_1.db.prepare('SELECT id FROM web_forms WHERE slug = ? AND id != ?').get(slug.trim(), id);
        if (slugCheck) {
            return res.status(400).json({ error: 'This URL slug is already taken. Please choose another.' });
        }
        finalSlug = slug.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    }
    const fieldsJson = Array.isArray(fields) ? JSON.stringify(fields) : undefined;
    database_1.db.prepare(`
    UPDATE web_forms SET
      title = COALESCE(?, title),
      slug = ?,
      description = COALESCE(?, description),
      source_name = COALESCE(?, source_name),
      assigned_agent_id = ?,
      stage_id = COALESCE(?, stage_id),
      fields = COALESCE(?, fields),
      theme_color = COALESCE(?, theme_color),
      button_text = COALESCE(?, button_text),
      success_message = COALESCE(?, success_message),
      redirect_url = ?,
      is_active = COALESCE(?, is_active),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(title ? title.trim() : null, finalSlug, description !== undefined ? description : null, source_name || null, assigned_agent_id || null, stage_id || null, fieldsJson || null, theme_color || null, button_text || null, success_message || null, redirect_url !== undefined ? redirect_url : null, is_active !== undefined ? is_active : null, id);
    logAudit(req.user?.id, req.user?.name, 'UPDATE_FORM', 'web_form', String(id), `Updated form "${title || existing.id}"`);
    return res.json({ message: 'Form updated successfully' });
};
exports.updateForm = updateForm;
// Admin delete form
const deleteForm = (req, res) => {
    const id = paramId(req.params.id);
    const form = database_1.db.prepare('SELECT title FROM web_forms WHERE id = ?').get(id);
    if (!form)
        return res.status(404).json({ error: 'Form not found' });
    database_1.db.prepare('DELETE FROM web_forms WHERE id = ?').run(id);
    (0, mongodb_1.deleteRecordFromMongo)('web_forms', id);
    logAudit(req.user?.id, req.user?.name, 'DELETE_FORM', 'web_form', String(id), `Deleted form "${form.title}"`);
    return res.json({ message: 'Form deleted successfully' });
};
exports.deleteForm = deleteForm;
// Admin toggle form active/inactive
const toggleFormStatus = (req, res) => {
    const { id } = req.params;
    const form = database_1.db.prepare('SELECT id, title, is_active FROM web_forms WHERE id = ?').get(id);
    if (!form)
        return res.status(404).json({ error: 'Form not found' });
    const newStatus = form.is_active === 1 ? 0 : 1;
    database_1.db.prepare('UPDATE web_forms SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(newStatus, id);
    logAudit(req.user?.id, req.user?.name, 'TOGGLE_FORM', 'web_form', String(id), `${newStatus === 1 ? 'Activated' : 'Deactivated'} form "${form.title}"`);
    return res.json({ message: `Form ${newStatus === 1 ? 'activated' : 'deactivated'} successfully`, is_active: newStatus });
};
exports.toggleFormStatus = toggleFormStatus;
