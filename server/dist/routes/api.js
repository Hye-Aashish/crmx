"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const auth_1 = require("../middleware/auth");
const rateLimit_1 = require("../middleware/rateLimit");
const CRM = __importStar(require("../controllers/crmController"));
const EmployeeAnalytics = __importStar(require("../controllers/employeeAnalyticsController"));
const router = (0, express_1.Router)();
const loginLimiter = (0, rateLimit_1.rateLimit)({
    windowMs: 15 * 60 * 1000,
    max: 20,
    keySuffix: 'login',
    message: 'Too many login attempts. Please wait and try again.'
});
// Public Auth routes
router.get('/health', (_req, res) => {
    res.json({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        database: {
            sqlite: 'connected'
        }
    });
});
router.post('/auth/login', loginLimiter, CRM.login);
// Protected routes (require Bearer Token)
router.use(auth_1.authenticate);
// Auth Me & Real-time Heartbeat
router.get('/auth/me', CRM.getMe);
router.post('/auth/heartbeat', EmployeeAnalytics.heartbeatPresence);
// Employee Activity Tracking, Performance Analytics & Real-Time Stream
router.get('/activity-stream', EmployeeAnalytics.streamEmployeeActivity);
router.get('/employees/analytics', EmployeeAnalytics.getEmployeeOverviewAnalytics);
router.get('/employees/timeline', EmployeeAnalytics.getActivityTimeline);
router.get('/employees/export', EmployeeAnalytics.getEmployeeExportData);
router.get('/employees/:id/activity', EmployeeAnalytics.getEmployeeDetail);
// Structured Tasks Management
router.get('/tasks', EmployeeAnalytics.getTasks);
router.post('/tasks', EmployeeAnalytics.createTask);
router.patch('/tasks/:id', EmployeeAnalytics.updateTaskStatus);
router.delete('/tasks/:id', EmployeeAnalytics.deleteTask);
// MongoDB admin tools (must be authenticated + admin)
router.get('/mongodb/status', (0, auth_1.requireRole)(['admin']), async (req, res) => {
    const { getMongoStatus } = await Promise.resolve().then(() => __importStar(require('../config/mongodb')));
    const mongo = await getMongoStatus();
    res.json(mongo);
});
router.post('/mongodb/sync', (0, auth_1.requireRole)(['admin']), async (req, res) => {
    try {
        const { syncAllToMongo } = await Promise.resolve().then(() => __importStar(require('../config/mongodb')));
        const result = await syncAllToMongo();
        res.json({ message: 'MongoDB synchronized successfully', synced: result });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
});
// Users & Agents
router.get('/users', CRM.getUsers);
router.post('/users', (0, auth_1.requirePermission)('manage_users'), CRM.createUser);
router.put('/users/:id/role', (0, auth_1.requirePermission)('manage_users'), CRM.updateUserRole);
router.delete('/users/:id', (0, auth_1.requirePermission)('manage_users'), CRM.deleteUser);
// Roles & Permissions Management
router.get('/roles', (0, auth_1.requireAnyPermission)(['manage_roles', 'manage_users']), CRM.getRoles);
router.get('/permissions', (0, auth_1.requirePermission)('manage_roles'), CRM.getAvailablePermissions);
router.post('/roles', (0, auth_1.requirePermission)('manage_roles'), CRM.createRole);
router.put('/roles/:id', (0, auth_1.requirePermission)('manage_roles'), CRM.updateRole);
router.put('/roles/:id/permissions', (0, auth_1.requirePermission)('manage_roles'), CRM.updateRolePermissions);
router.delete('/roles/:id', (0, auth_1.requirePermission)('manage_roles'), CRM.deleteRole);
// Sources & Funnel Stages
router.get('/sources', CRM.getSources);
router.post('/sources', (0, auth_1.requirePermission)('manage_roles'), CRM.createSource);
// Lead Tags — authenticated staff can create; catalog edit/delete for managers+ or role managers
router.get('/tags', CRM.getTags);
router.post('/tags', CRM.createTag);
router.put('/tags/:id', (0, auth_1.requireAnyPermission)(['manage_roles'], ['admin', 'manager']), CRM.updateTag);
router.delete('/tags/:id', (0, auth_1.requireAnyPermission)(['manage_roles'], ['admin', 'manager']), CRM.deleteTag);
router.get('/funnel/stages', CRM.getFunnelStages);
// IMPORTANT: static path before parameterized :id
router.put('/funnel/stages/reorder', (0, auth_1.requirePermission)('manage_stages'), CRM.reorderFunnelStages);
router.post('/funnel/stages', (0, auth_1.requirePermission)('manage_stages'), CRM.createFunnelStage);
router.put('/funnel/stages/:id', (0, auth_1.requirePermission)('manage_stages'), CRM.updateFunnelStage);
router.delete('/funnel/stages/:id', (0, auth_1.requirePermission)('manage_stages'), CRM.deleteFunnelStage);
// Leads Management
router.get('/leads', (0, auth_1.requirePermission)('view_leads'), CRM.getLeads);
router.get('/leads/:id', (0, auth_1.requirePermission)('view_leads'), CRM.getLeadById);
router.post('/leads', (0, auth_1.requirePermission)('create_leads'), CRM.createLead);
router.post('/leads/import', (0, auth_1.requirePermission)('create_leads'), CRM.importLeads);
router.put('/leads/:id', (0, auth_1.requirePermission)('edit_leads'), CRM.updateLead);
router.put('/leads/:id/tags', (0, auth_1.requirePermission)('edit_leads'), CRM.updateLeadTags);
router.post('/leads/:id/stage', (0, auth_1.requirePermission)('move_pipeline_stages'), CRM.updateLeadStage);
router.post('/leads/:id/activity', (0, auth_1.requirePermission)('edit_leads'), CRM.addLeadActivity);
router.post('/leads/bulk-assign', (0, auth_1.requirePermission)('bulk_actions'), CRM.bulkAssignLeads);
router.post('/leads/bulk-status', (0, auth_1.requirePermission)('bulk_actions'), CRM.bulkStatusUpdate);
router.post('/leads/:id/convert', (0, auth_1.requirePermission)('convert_leads'), CRM.convertLeadToCustomer);
router.delete('/leads/:id', (0, auth_1.requirePermission)('delete_leads'), CRM.deleteLead);
// Customers Management
router.get('/customers', (0, auth_1.requirePermission)('view_customers'), CRM.getCustomers);
router.get('/customers/:id', (0, auth_1.requirePermission)('view_customers'), CRM.getCustomerById);
router.post('/customers', (0, auth_1.requirePermission)('edit_customers'), CRM.createCustomer);
router.put('/customers/:id', (0, auth_1.requirePermission)('edit_customers'), CRM.updateCustomer);
// Orders & Tracking Management
router.get('/orders', (0, auth_1.requirePermission)('view_orders'), CRM.getOrders);
router.get('/orders/:id', (0, auth_1.requirePermission)('view_orders'), CRM.getOrderById);
router.post('/orders', (0, auth_1.requirePermission)('create_orders'), CRM.createOrder);
router.post('/orders/:id/location', (0, auth_1.requirePermission)('update_order_location'), CRM.updateOrderLocationAndStatus);
// Follow-ups & Reminders
router.get('/follow-ups', (0, auth_1.requirePermission)('manage_followups'), CRM.getFollowUps);
router.post('/follow-ups', (0, auth_1.requirePermission)('manage_followups'), CRM.createFollowUp);
router.put('/follow-ups/:id/complete', (0, auth_1.requirePermission)('manage_followups'), CRM.completeFollowUp);
router.put('/follow-ups/:id/reschedule', (0, auth_1.requirePermission)('manage_followups'), CRM.rescheduleFollowUp);
router.put('/follow-ups/:id/tags', (0, auth_1.requirePermission)('manage_followups'), CRM.updateFollowUpTags);
// Global Phone / Name / ID Search
router.get('/search', CRM.globalSearch);
// Dashboard Analytics
router.get('/analytics/overview', (0, auth_1.requirePermission)('view_analytics'), CRM.getAnalytics);
exports.default = router;
