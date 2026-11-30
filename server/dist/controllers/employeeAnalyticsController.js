"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.heartbeatPresence = exports.streamEmployeeActivity = exports.getEmployeeExportData = exports.deleteTask = exports.updateTaskStatus = exports.createTask = exports.getTasks = exports.getActivityTimeline = exports.getEmployeeDetail = exports.getEmployeeOverviewAnalytics = void 0;
const database_1 = require("../config/database");
const mongodb_1 = require("../config/mongodb");
const auth_1 = require("../middleware/auth");
const realtimeService_1 = require("../services/realtimeService");
const DEFAULT_WEIGHTS = {
    leadGenerated: 8,
    callConnected: 6,
    followupCompleted: 10,
    taskCompleted: 12,
    leadConverted: 35,
    overduePenalty: 8
};
function parseWeights(query) {
    const num = (v, fallback) => {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 && n <= 100 ? n : fallback;
    };
    return {
        leadGenerated: num(query.w_lead_gen, DEFAULT_WEIGHTS.leadGenerated),
        callConnected: num(query.w_call_conn, DEFAULT_WEIGHTS.callConnected),
        followupCompleted: num(query.w_followup, DEFAULT_WEIGHTS.followupCompleted),
        taskCompleted: num(query.w_task, DEFAULT_WEIGHTS.taskCompleted),
        leadConverted: num(query.w_convert, DEFAULT_WEIGHTS.leadConverted),
        overduePenalty: num(query.w_overdue, DEFAULT_WEIGHTS.overduePenalty)
    };
}
function isMissedCallOutcome(outcome) {
    if (!outcome)
        return false;
    return /no answer|unanswered|switched off|busy|missed|not reachable|declined/i.test(outcome);
}
function normalizeTimestampIso(val) {
    if (!val)
        return null;
    const trimmed = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
        return `${trimmed.replace(' ', 'T')}Z`;
    }
    return trimmed;
}
function buildDateRangeClause(columnExpr, range, from, to) {
    const isoDate = /^\d{4}-\d{2}-\d{2}$/;
    if (range === 'today') {
        return { sql: `AND date(${columnExpr}) = date('now')`, params: [] };
    }
    if (range === 'yesterday') {
        return { sql: `AND date(${columnExpr}) = date('now', '-1 day')`, params: [] };
    }
    if (range === '7d') {
        return { sql: `AND date(${columnExpr}) >= date('now', '-7 days')`, params: [] };
    }
    if (range === '30d') {
        return { sql: `AND date(${columnExpr}) >= date('now', '-30 days')`, params: [] };
    }
    if (range === 'this_month') {
        return { sql: `AND strftime('%Y-%m', ${columnExpr}) = strftime('%Y-%m', 'now')`, params: [] };
    }
    if (range === 'last_month') {
        return { sql: `AND strftime('%Y-%m', ${columnExpr}) = strftime('%Y-%m', 'now', '-1 month')`, params: [] };
    }
    if (range === 'custom' && from && to && isoDate.test(from) && isoDate.test(to)) {
        return { sql: `AND date(${columnExpr}) >= date(?) AND date(${columnExpr}) <= date(?)`, params: [from, to] };
    }
    return { sql: '', params: [] };
}
function resolveScope(user) {
    const isAdmin = user?.role === 'admin';
    return {
        isAdmin,
        isManager: false,
        canMonitorTeam: isAdmin
    };
}
function getAuthorizedEmployees(user, requestedIdsRaw, department) {
    const scope = resolveScope(user);
    let users = database_1.db
        .prepare(`SELECT u.id, u.name, u.email, u.role, u.phone, u.avatar, u.status,
              COALESCE(u.department, CASE WHEN u.role = 'admin' THEN 'Management' WHEN u.role = 'manager' THEN 'Sales Management' ELSE 'Sales' END) as department,
              COALESCE(u.designation, r.name, u.role) as designation,
              u.last_seen_at, u.last_login_at, u.created_at
       FROM users u
       LEFT JOIN roles r ON r.slug = u.role
       ORDER BY u.name ASC`)
        .all();
    if (!scope.canMonitorTeam) {
        users = users.filter((u) => u.id === user?.id);
    }
    else if (scope.isManager) {
        // Managers monitor non-admin team members (and themselves)
        users = users.filter((u) => u.role !== 'admin' || u.id === user?.id);
    }
    const allAuthorizedEmployees = users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        department: u.department || 'Sales',
        designation: u.designation || u.role,
        avatar: u.avatar,
        status: u.status || 'active',
        ...(0, realtimeService_1.isUserCurrentlyOnline)(u.id, u.last_seen_at)
    }));
    let filtered = users;
    if (department && department.trim()) {
        const dept = department.trim().toLowerCase();
        filtered = filtered.filter((u) => String(u.department || 'Sales').toLowerCase() === dept);
    }
    if (requestedIdsRaw && requestedIdsRaw.trim() && scope.canMonitorTeam) {
        const reqSet = new Set(requestedIdsRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean));
        if (reqSet.size > 0) {
            filtered = filtered.filter((u) => reqSet.has(u.id));
        }
    }
    return {
        scope,
        allAuthorizedEmployees,
        selectedEmployees: filtered
    };
}
function computeEmployeeMetrics(empRows, filters, weights) {
    const empIds = empRows.map((e) => e.id);
    if (empIds.length === 0) {
        return {
            overview: {
                totalActiveEmployees: 0,
                onlineEmployeesNow: 0,
                totalLeadsGenerated: 0,
                totalLeadsAssigned: 0,
                totalLeadsPending: 0,
                totalLeadsFollowedUp: 0,
                totalLeadsConverted: 0,
                totalCallsMade: 0,
                totalConnectedCalls: 0,
                totalMissedCalls: 0,
                totalTasksCompleted: 0,
                totalPendingTasks: 0,
                overdueTasks: 0,
                totalMeetingsScheduled: 0,
                totalMeetingsCompleted: 0
            },
            employees: [],
            charts: {
                employeeComparison: [],
                dailyTrend: [],
                monthlyTrend: [],
                activityBreakdown: []
            }
        };
    }
    const empPlaceholders = empIds.map(() => '?').join(',');
    // Fetch leads touching selected employees (created_by or assigned_agent_id)
    const leadDate = buildDateRangeClause('l.created_at', filters.range, filters.from, filters.to);
    let leadExtraSql = '';
    const leadExtraParams = [];
    if (filters.leadSource) {
        leadExtraSql += ' AND l.lead_source = ?';
        leadExtraParams.push(filters.leadSource);
    }
    if (filters.leadStatus === 'converted') {
        leadExtraSql += ' AND l.is_converted = 1';
    }
    else if (filters.leadStatus === 'lost') {
        leadExtraSql += " AND fs.name = 'Lost'";
    }
    else if (filters.leadStatus === 'pending' || filters.leadStatus === 'active') {
        leadExtraSql += " AND l.is_converted = 0 AND COALESCE(fs.name, '') != 'Lost'";
    }
    else if (filters.leadStatus) {
        leadExtraSql += ' AND l.stage_id = ?';
        leadExtraParams.push(filters.leadStatus);
    }
    const allLeads = database_1.db
        .prepare(`SELECT l.id, l.lead_code, l.customer_name, l.phone, l.lead_source, l.assigned_agent_id,
              l.created_by, l.converted_by, l.stage_id, l.is_converted, l.estimated_deal_value,
              l.last_contacted_at, l.next_followup_at, l.created_at,
              COALESCE(fs.name, '') as stage_name
       FROM leads l
       LEFT JOIN funnel_stages fs ON fs.id = l.stage_id
       WHERE (l.assigned_agent_id IN (${empPlaceholders}) OR l.created_by IN (${empPlaceholders}))
       ${leadDate.sql}
       ${leadExtraSql}`)
        .all(...empIds, ...empIds, ...leadDate.params, ...leadExtraParams);
    // Fetch lead_activities for selected employees
    const actDate = buildDateRangeClause('la.created_at', filters.range, filters.from, filters.to);
    let actTypeSql = '';
    const actTypeParams = [];
    if (filters.activityType) {
        actTypeSql += ' AND la.activity_type = ?';
        actTypeParams.push(filters.activityType);
    }
    const allActivities = database_1.db
        .prepare(`SELECT la.*, l.customer_name as lead_customer_name, l.lead_code, l.phone as lead_phone
       FROM lead_activities la
       LEFT JOIN leads l ON l.id = la.lead_id
       WHERE la.user_id IN (${empPlaceholders})
       ${actDate.sql}
       ${actTypeSql}
       ORDER BY la.created_at DESC`)
        .all(...empIds, ...actDate.params, ...actTypeParams);
    // Fetch follow_ups (existing CRM tasks/callbacks)
    const fupDate = buildDateRangeClause('f.created_at', filters.range, filters.from, filters.to);
    let fupStatusSql = '';
    const fupStatusParams = [];
    if (filters.followupStatus === 'overdue') {
        fupStatusSql += " AND f.status IN ('pending', 'rescheduled') AND datetime(f.scheduled_at) < datetime('now')";
    }
    else if (filters.followupStatus) {
        fupStatusSql += ' AND f.status = ?';
        fupStatusParams.push(filters.followupStatus);
    }
    const allFollowUps = database_1.db
        .prepare(`SELECT f.*, l.customer_name as lead_name, l.lead_code
       FROM follow_ups f
       LEFT JOIN leads l ON l.id = f.lead_id
       WHERE (f.assigned_user_id IN (${empPlaceholders}) OR f.created_by IN (${empPlaceholders}))
       ${fupDate.sql}
       ${fupStatusSql}`)
        .all(...empIds, ...empIds, ...fupDate.params, ...fupStatusParams);
    // Fetch dedicated tasks table
    const taskDate = buildDateRangeClause('t.created_at', filters.range, filters.from, filters.to);
    let taskStatusSql = '';
    const taskStatusParams = [];
    if (filters.taskStatus === 'overdue') {
        taskStatusSql += " AND t.status IN ('pending', 'in_progress') AND t.due_date IS NOT NULL AND datetime(t.due_date) < datetime('now')";
    }
    else if (filters.taskStatus) {
        taskStatusSql += ' AND t.status = ?';
        taskStatusParams.push(filters.taskStatus);
    }
    const allTasks = database_1.db
        .prepare(`SELECT t.*, l.customer_name as lead_name, l.lead_code, c.name as customer_name
       FROM tasks t
       LEFT JOIN leads l ON l.id = t.lead_id
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE (t.assigned_to IN (${empPlaceholders}) OR t.created_by IN (${empPlaceholders}))
       ${taskDate.sql}
       ${taskStatusSql}`)
        .all(...empIds, ...empIds, ...taskDate.params, ...taskStatusParams);
    // Fetch latest audit_logs activity per user
    const auditDate = buildDateRangeClause('created_at', filters.range, filters.from, filters.to);
    const allAuditLogs = database_1.db
        .prepare(`SELECT id, user_id, user_name, action, activity_type, entity_type, entity_id, details, created_at
       FROM audit_logs
       WHERE user_id IN (${empPlaceholders})
       ${auditDate.sql}
       ORDER BY created_at DESC`)
        .all(...empIds, ...auditDate.params);
    const nowMs = Date.now();
    const isPast = (dt) => {
        if (!dt)
            return false;
        const iso = normalizeTimestampIso(dt);
        const ms = iso ? new Date(iso).getTime() : NaN;
        return Number.isFinite(ms) && ms < nowMs;
    };
    // Deduplicated company/selection-level overview totals
    const selectedLeadIdSet = new Set(allLeads.map((l) => l.id));
    const empIdSet = new Set(empIds);
    const totalLeadsGenerated = allLeads.filter((l) => l.created_by && empIdSet.has(l.created_by)).length;
    const assignedLeads = allLeads.filter((l) => l.assigned_agent_id && empIdSet.has(l.assigned_agent_id));
    const totalLeadsAssigned = assignedLeads.length;
    const totalLeadsPending = assignedLeads.filter((l) => !l.is_converted && String(l.stage_name).toLowerCase() !== 'lost').length;
    const totalLeadsConverted = allLeads.filter((l) => l.is_converted === 1 && ((l.assigned_agent_id && empIdSet.has(l.assigned_agent_id)) || (l.converted_by && empIdSet.has(l.converted_by)))).length;
    const followedUpLeadIds = new Set();
    for (const l of assignedLeads) {
        if (l.last_contacted_at)
            followedUpLeadIds.add(l.id);
    }
    for (const a of allActivities) {
        if (a.lead_id && selectedLeadIdSet.has(a.lead_id) && ['call', 'whatsapp', 'email', 'meeting'].includes(a.activity_type)) {
            followedUpLeadIds.add(a.lead_id);
        }
    }
    for (const f of allFollowUps) {
        if (f.lead_id && f.status === 'completed')
            followedUpLeadIds.add(f.lead_id);
    }
    let calls = allActivities.filter((a) => a.activity_type === 'call');
    if (filters.callStatus === 'connected') {
        calls = calls.filter((c) => !isMissedCallOutcome(c.outcome));
    }
    else if (filters.callStatus === 'missed') {
        calls = calls.filter((c) => isMissedCallOutcome(c.outcome));
    }
    const totalCallsMade = calls.length;
    const totalMissedCalls = calls.filter((c) => isMissedCallOutcome(c.outcome)).length;
    const totalConnectedCalls = totalCallsMade - totalMissedCalls;
    // Combine tasks + follow_ups for holistic task metrics
    const combinedTasks = [
        ...allTasks.map((t) => ({
            id: t.id,
            userId: t.assigned_to,
            status: t.status,
            dueDate: t.due_date,
            isMeeting: false
        })),
        ...allFollowUps.map((f) => ({
            id: f.id,
            userId: f.assigned_user_id,
            status: f.status,
            dueDate: f.scheduled_at,
            isMeeting: /meeting|demo|visit/i.test(f.purpose || '')
        }))
    ];
    // Respect taskStatus filter when passed
    const filteredCombinedTasks = filters.taskStatus
        ? combinedTasks.filter((t) => {
            if (filters.taskStatus === 'overdue') {
                return (t.status === 'pending' || t.status === 'in_progress' || t.status === 'rescheduled') && isPast(t.dueDate);
            }
            return t.status === filters.taskStatus;
        })
        : combinedTasks;
    const totalTasksCompleted = filteredCombinedTasks.filter((t) => t.status === 'completed').length;
    const totalPendingTasks = filteredCombinedTasks.filter((t) => t.status === 'pending' || t.status === 'in_progress' || t.status === 'rescheduled').length;
    const overdueTasks = filteredCombinedTasks.filter((t) => (t.status === 'pending' || t.status === 'in_progress' || t.status === 'rescheduled') && isPast(t.dueDate)).length;
    const meetingActivities = allActivities.filter((a) => a.activity_type === 'meeting');
    const meetingFollowUps = allFollowUps.filter((f) => /meeting|demo|visit/i.test(f.purpose || ''));
    const totalMeetingsScheduled = meetingActivities.length + meetingFollowUps.length;
    const totalMeetingsCompleted = meetingFollowUps.filter((f) => f.status === 'completed').length +
        meetingActivities.filter((a) => /completed|done|held|success|confirmed/i.test(a.outcome || a.title || '')).length;
    // Per-employee metrics
    const employeeRows = empRows.map((emp, idx) => {
        const presence = (0, realtimeService_1.isUserCurrentlyOnline)(emp.id, emp.last_seen_at);
        const empLeadsGen = allLeads.filter((l) => l.created_by === emp.id);
        const empLeadsAssigned = allLeads.filter((l) => l.assigned_agent_id === emp.id);
        const empPendingLeads = empLeadsAssigned.filter((l) => !l.is_converted && String(l.stage_name).toLowerCase() !== 'lost');
        const empConvertedLeads = empLeadsAssigned.filter((l) => l.is_converted === 1);
        const empActs = allActivities.filter((a) => a.user_id === emp.id);
        let empCalls = empActs.filter((a) => a.activity_type === 'call');
        if (filters.callStatus === 'connected') {
            empCalls = empCalls.filter((c) => !isMissedCallOutcome(c.outcome));
        }
        else if (filters.callStatus === 'missed') {
            empCalls = empCalls.filter((c) => isMissedCallOutcome(c.outcome));
        }
        const empMissed = empCalls.filter((c) => isMissedCallOutcome(c.outcome)).length;
        const empConnected = empCalls.length - empMissed;
        const empFups = allFollowUps.filter((f) => f.assigned_user_id === emp.id);
        const empFupsCompleted = empFups.filter((f) => f.status === 'completed').length;
        const empTasks = filteredCombinedTasks.filter((t) => t.userId === emp.id);
        const empTasksCompleted = empTasks.filter((t) => t.status === 'completed').length;
        const empPendingTasks = empTasks.filter((t) => t.status === 'pending' || t.status === 'in_progress' || t.status === 'rescheduled').length;
        const empOverdueTasks = empTasks.filter((t) => (t.status === 'pending' || t.status === 'in_progress' || t.status === 'rescheduled') && isPast(t.dueDate)).length;
        const empMeetingsScheduled = empActs.filter((a) => a.activity_type === 'meeting').length +
            empFups.filter((f) => /meeting|demo|visit/i.test(f.purpose || '')).length;
        const empMeetingsCompleted = empFups.filter((f) => /meeting|demo|visit/i.test(f.purpose || '') && f.status === 'completed').length +
            empActs.filter((a) => a.activity_type === 'meeting' && /completed|done|held|success|confirmed/i.test(a.outcome || a.title || '')).length;
        const latestAudit = allAuditLogs.find((a) => a.user_id === emp.id);
        const latestAct = empActs[0];
        let lastActivityText = presence.lastAction || 'No activity in selected range';
        let lastActivityAt = presence.lastSeenAt || null;
        const auditMs = latestAudit?.created_at ? new Date(normalizeTimestampIso(latestAudit.created_at)).getTime() : 0;
        const actMs = latestAct?.created_at ? new Date(normalizeTimestampIso(latestAct.created_at)).getTime() : 0;
        const presMs = presence.lastSeenAt ? new Date(presence.lastSeenAt).getTime() : 0;
        if (auditMs >= actMs && auditMs >= presMs && latestAudit) {
            lastActivityText = latestAudit.details || latestAudit.action;
            lastActivityAt = normalizeTimestampIso(latestAudit.created_at);
        }
        else if (actMs >= auditMs && actMs >= presMs && latestAct) {
            lastActivityText = latestAct.title + (latestAct.lead_customer_name ? ` (${latestAct.lead_customer_name})` : '');
            lastActivityAt = normalizeTimestampIso(latestAct.created_at);
        }
        const conversionRate = empLeadsAssigned.length > 0
            ? Number(((empConvertedLeads.length / empLeadsAssigned.length) * 100).toFixed(1))
            : 0;
        // Productivity Score distinguishing activity volume from actual outcomes
        const rawScore = empLeadsGen.length * weights.leadGenerated +
            empConnected * weights.callConnected +
            empFupsCompleted * weights.followupCompleted +
            empTasksCompleted * weights.taskCompleted +
            empConvertedLeads.length * weights.leadConverted -
            empOverdueTasks * weights.overduePenalty;
        const productivityScore = Math.max(0, Math.round(rawScore));
        return {
            employeeId: emp.id,
            employeeCode: `EMP-${String(idx + 1).padStart(3, '0')}`,
            name: emp.name,
            email: emp.email,
            role: emp.role,
            department: emp.department || 'Sales',
            designation: emp.designation || emp.role,
            avatar: emp.avatar,
            status: emp.status || 'active',
            isOnline: presence.online,
            lastSeenAt: presence.lastSeenAt,
            lastActivity: lastActivityText,
            lastActivityAt,
            leadsGenerated: empLeadsGen.length,
            leadsAssigned: empLeadsAssigned.length,
            callsMade: empCalls.length,
            connectedCalls: empConnected,
            missedCalls: empMissed,
            followupsCompleted: empFupsCompleted,
            pendingLeads: empPendingLeads.length,
            convertedLeads: empConvertedLeads.length,
            tasksCompleted: empTasksCompleted,
            pendingTasks: empPendingTasks,
            overdueTasks: empOverdueTasks,
            meetingsScheduled: empMeetingsScheduled,
            meetingsCompleted: empMeetingsCompleted,
            conversionRate,
            productivityScore
        };
    });
    // Daily trend (last 14 days within filter)
    const dailyMap = new Map();
    const touchDay = (isoOrSql) => {
        if (!isoOrSql)
            return null;
        const d = String(isoOrSql).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d))
            return null;
        if (!dailyMap.has(d)) {
            dailyMap.set(d, { date: d, leads: 0, calls: 0, tasks: 0, conversions: 0, activities: 0 });
        }
        return dailyMap.get(d);
    };
    for (const l of allLeads) {
        const row = touchDay(l.created_at);
        if (row) {
            row.leads++;
            if (l.is_converted)
                row.conversions++;
        }
    }
    for (const a of allActivities) {
        const row = touchDay(a.created_at);
        if (row) {
            row.activities++;
            if (a.activity_type === 'call')
                row.calls++;
        }
    }
    for (const t of filteredCombinedTasks) {
        if (t.status === 'completed' && t.dueDate) {
            const row = touchDay(t.dueDate);
            if (row)
                row.tasks++;
        }
    }
    const dailyTrend = Array.from(dailyMap.values())
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-14);
    // Monthly trend
    const monthMap = new Map();
    const touchMonth = (isoOrSql) => {
        if (!isoOrSql)
            return null;
        const m = String(isoOrSql).slice(0, 7);
        if (!/^\d{4}-\d{2}$/.test(m))
            return null;
        if (!monthMap.has(m)) {
            monthMap.set(m, { month: m, leads: 0, calls: 0, conversions: 0, activities: 0 });
        }
        return monthMap.get(m);
    };
    for (const l of allLeads) {
        const row = touchMonth(l.created_at);
        if (row) {
            row.leads++;
            if (l.is_converted)
                row.conversions++;
        }
    }
    for (const a of allActivities) {
        const row = touchMonth(a.created_at);
        if (row) {
            row.activities++;
            if (a.activity_type === 'call')
                row.calls++;
        }
    }
    const monthlyTrend = Array.from(monthMap.values())
        .sort((a, b) => a.month.localeCompare(b.month))
        .slice(-6);
    // Activity breakdown
    const typeCountMap = new Map();
    for (const a of allActivities) {
        typeCountMap.set(a.activity_type, (typeCountMap.get(a.activity_type) || 0) + 1);
    }
    const activityBreakdown = Array.from(typeCountMap.entries())
        .map(([type, count]) => ({ type, count }))
        .sort((a, b) => b.count - a.count);
    const activeEmployeesCount = employeeRows.filter((e) => e.status === 'active').length;
    const onlineNowCount = employeeRows.filter((e) => e.isOnline).length;
    return {
        overview: {
            totalActiveEmployees: activeEmployeesCount,
            onlineEmployeesNow: onlineNowCount,
            totalLeadsGenerated,
            totalLeadsAssigned,
            totalLeadsPending,
            totalLeadsFollowedUp: followedUpLeadIds.size,
            totalLeadsConverted,
            totalCallsMade,
            totalConnectedCalls,
            totalMissedCalls,
            totalTasksCompleted,
            totalPendingTasks,
            overdueTasks,
            totalMeetingsScheduled,
            totalMeetingsCompleted
        },
        employees: employeeRows,
        charts: {
            employeeComparison: employeeRows.map((e) => ({
                id: e.employeeId,
                name: e.name,
                leadsGenerated: e.leadsGenerated,
                leadsAssigned: e.leadsAssigned,
                callsMade: e.callsMade,
                connectedCalls: e.connectedCalls,
                leadsConverted: e.convertedLeads,
                pendingLeads: e.pendingLeads,
                tasksCompleted: e.tasksCompleted,
                conversionRate: e.conversionRate,
                productivityScore: e.productivityScore
            })),
            dailyTrend,
            monthlyTrend,
            activityBreakdown
        }
    };
}
// ================= 1. ADMIN / TEAM EMPLOYEE ANALYTICS OVERVIEW =================
const getEmployeeOverviewAnalytics = (req, res) => {
    const range = String(req.query.range || 'all');
    const from = req.query.from ? String(req.query.from) : undefined;
    const to = req.query.to ? String(req.query.to) : undefined;
    const employeeIds = req.query.employee_ids ? String(req.query.employee_ids) : undefined;
    const department = req.query.department ? String(req.query.department) : undefined;
    const leadStatus = req.query.lead_status ? String(req.query.lead_status) : undefined;
    const leadSource = req.query.lead_source ? String(req.query.lead_source) : undefined;
    const activityType = req.query.activity_type ? String(req.query.activity_type) : undefined;
    const taskStatus = req.query.task_status ? String(req.query.task_status) : undefined;
    const callStatus = req.query.call_status ? String(req.query.call_status) : undefined;
    const followupStatus = req.query.followup_status ? String(req.query.followup_status) : undefined;
    const { scope, allAuthorizedEmployees, selectedEmployees } = getAuthorizedEmployees(req.user, employeeIds, department);
    const weights = parseWeights(req.query);
    const computed = computeEmployeeMetrics(selectedEmployees, { range, from, to, leadStatus, leadSource, activityType, taskStatus, callStatus, followupStatus }, weights);
    const departments = Array.from(new Set(allAuthorizedEmployees.map((e) => e.department).filter(Boolean)));
    const onlinePresence = (0, realtimeService_1.getActivePresenceSnapshot)().filter((p) => allAuthorizedEmployees.some((e) => e.id === p.userId));
    return res.json({
        scope,
        weights,
        departments,
        authorizedEmployees: allAuthorizedEmployees,
        onlinePresence,
        ...computed
    });
};
exports.getEmployeeOverviewAnalytics = getEmployeeOverviewAnalytics;
// ================= 2. INDIVIDUAL EMPLOYEE DETAILED PROFILE =================
const getEmployeeDetail = (req, res) => {
    const targetId = String(req.params.id || '');
    const { scope, selectedEmployees } = getAuthorizedEmployees(req.user, targetId);
    const employee = selectedEmployees.find((e) => e.id === targetId);
    if (!employee) {
        return res.status(scope.canMonitorTeam ? 404 : 403).json({
            error: scope.canMonitorTeam ? 'Employee not found' : 'Forbidden: You can only view your own activity profile.'
        });
    }
    const range = String(req.query.range || 'all');
    const from = req.query.from ? String(req.query.from) : undefined;
    const to = req.query.to ? String(req.query.to) : undefined;
    const weights = parseWeights(req.query);
    const computed = computeEmployeeMetrics([employee], { range, from, to }, weights);
    const empMetric = computed.employees[0];
    const leadDate = buildDateRangeClause('l.created_at', range, from, to);
    const leads = database_1.db
        .prepare(`SELECT l.id, l.lead_code, l.customer_name, l.phone, l.email, l.company_name, l.city,
              l.lead_source, l.priority, l.estimated_deal_value, l.is_converted, l.lost_reason,
              l.next_followup_at, l.last_contacted_at, l.notes, l.created_by, l.assigned_agent_id,
              l.created_at, l.updated_at, fs.name as stage_name, fs.color as stage_color
       FROM leads l
       LEFT JOIN funnel_stages fs ON fs.id = l.stage_id
       WHERE (l.assigned_agent_id = ? OR l.created_by = ?)
       ${leadDate.sql}
       ORDER BY l.created_at DESC
       LIMIT 200`)
        .all(targetId, targetId, ...leadDate.params);
    const actDate = buildDateRangeClause('la.created_at', range, from, to);
    const activities = database_1.db
        .prepare(`SELECT la.*, l.customer_name as lead_customer_name, l.lead_code, l.phone as lead_phone, l.next_followup_at
       FROM lead_activities la
       LEFT JOIN leads l ON l.id = la.lead_id
       WHERE la.user_id = ?
       ${actDate.sql}
       ORDER BY la.created_at DESC
       LIMIT 250`)
        .all(targetId, ...actDate.params);
    const calls = activities
        .filter((a) => a.activity_type === 'call')
        .map((c) => ({
        ...c,
        isConnected: !isMissedCallOutcome(c.outcome),
        created_at_iso: normalizeTimestampIso(c.created_at)
    }));
    const fupDate = buildDateRangeClause('f.created_at', range, from, to);
    const followups = database_1.db
        .prepare(`SELECT f.*, l.customer_name as lead_name, l.lead_code, c.name as customer_name
       FROM follow_ups f
       LEFT JOIN leads l ON l.id = f.lead_id
       LEFT JOIN customers c ON c.id = f.customer_id
       WHERE (f.assigned_user_id = ? OR f.created_by = ?)
       ${fupDate.sql}
       ORDER BY f.scheduled_at DESC`)
        .all(targetId, targetId, ...fupDate.params);
    const taskDate = buildDateRangeClause('t.created_at', range, from, to);
    const structuredTasks = database_1.db
        .prepare(`SELECT t.*, l.customer_name as lead_name, l.lead_code, c.name as customer_name
       FROM tasks t
       LEFT JOIN leads l ON l.id = t.lead_id
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE (t.assigned_to = ? OR t.created_by = ?)
       ${taskDate.sql}
       ORDER BY COALESCE(t.due_date, t.created_at) DESC`)
        .all(targetId, targetId, ...taskDate.params);
    const nowMs = Date.now();
    const isOverdue = (status, dt) => {
        if (!dt || !['pending', 'in_progress', 'rescheduled'].includes(status))
            return false;
        const iso = normalizeTimestampIso(dt);
        const ms = iso ? new Date(iso).getTime() : NaN;
        return Number.isFinite(ms) && ms < nowMs;
    };
    const tasks = [
        ...structuredTasks.map((t) => ({
            id: t.id,
            sourceType: 'task',
            title: t.title,
            description: t.description || '',
            priority: t.priority || 'Medium',
            status: t.status,
            isOverdue: isOverdue(t.status, t.due_date),
            dueDate: normalizeTimestampIso(t.due_date),
            completedAt: normalizeTimestampIso(t.completed_at),
            assignedTo: t.assigned_to,
            createdBy: t.created_by,
            relatedName: t.lead_name || t.customer_name || null,
            relatedCode: t.lead_code || null,
            createdAt: normalizeTimestampIso(t.created_at)
        })),
        ...followups.map((f) => ({
            id: f.id,
            sourceType: 'followup',
            title: f.purpose,
            description: f.notes || f.outcome || '',
            priority: isOverdue(f.status, f.scheduled_at) ? 'High' : 'Medium',
            status: f.status,
            isOverdue: isOverdue(f.status, f.scheduled_at),
            dueDate: normalizeTimestampIso(f.scheduled_at),
            completedAt: normalizeTimestampIso(f.completed_at),
            assignedTo: f.assigned_user_id,
            createdBy: f.created_by,
            relatedName: f.lead_name || f.customer_name || null,
            relatedCode: f.lead_code || null,
            createdAt: normalizeTimestampIso(f.created_at)
        }))
    ];
    const auditDate = buildDateRangeClause('created_at', range, from, to);
    const auditLogs = database_1.db
        .prepare(`SELECT * FROM audit_logs WHERE user_id = ? ${auditDate.sql} ORDER BY created_at DESC LIMIT 150`)
        .all(targetId, ...auditDate.params);
    const durationVals = calls.map((c) => Number(c.duration_seconds)).filter((n) => Number.isFinite(n) && n > 0);
    const avgDurationSeconds = durationVals.length > 0 ? Math.round(durationVals.reduce((a, b) => a + b, 0) / durationVals.length) : 0;
    return res.json({
        employee: {
            ...empMetric,
            lastLoginAt: normalizeTimestampIso(employee.last_login_at)
        },
        leadSummary: {
            generated: leads.filter((l) => l.created_by === targetId).length,
            assigned: leads.filter((l) => l.assigned_agent_id === targetId).length,
            pending: leads.filter((l) => l.assigned_agent_id === targetId && !l.is_converted && l.stage_name !== 'Lost').length,
            contacted: leads.filter((l) => l.assigned_agent_id === targetId && !!l.last_contacted_at).length,
            converted: leads.filter((l) => l.assigned_agent_id === targetId && l.is_converted === 1).length,
            lost: leads.filter((l) => l.assigned_agent_id === targetId && l.stage_name === 'Lost').length
        },
        leads,
        callSummary: {
            total: calls.length,
            connected: calls.filter((c) => c.isConnected).length,
            missed: calls.filter((c) => !c.isConnected).length,
            avgDurationSeconds
        },
        calls,
        taskSummary: {
            created: tasks.filter((t) => t.createdBy === targetId).length,
            assigned: tasks.filter((t) => t.assignedTo === targetId).length,
            completed: tasks.filter((t) => t.status === 'completed').length,
            pending: tasks.filter((t) => ['pending', 'in_progress', 'rescheduled'].includes(t.status)).length,
            overdue: tasks.filter((t) => t.isOverdue).length
        },
        tasks,
        otherActivities: {
            customerUpdates: auditLogs.filter((a) => a.entity_type === 'customer'),
            statusUpdates: auditLogs.filter((a) => ['STAGE_CHANGE', 'UPDATE_LEAD', 'BULK_STATUS'].includes(a.action)),
            notesAdded: activities.filter((a) => a.activity_type === 'note'),
            followupsScheduled: followups,
            meetings: activities.filter((a) => a.activity_type === 'meeting'),
            auditLogs: auditLogs.map((a) => ({
                ...a,
                previous_data: a.previous_data ? safeParseJson(a.previous_data) : null,
                updated_data: a.updated_data ? safeParseJson(a.updated_data) : null,
                metadata: a.metadata ? safeParseJson(a.metadata) : null,
                created_at: normalizeTimestampIso(a.created_at)
            }))
        }
    });
};
exports.getEmployeeDetail = getEmployeeDetail;
function safeParseJson(val) {
    try {
        return JSON.parse(val);
    }
    catch {
        return val;
    }
}
// ================= 3. CENTRALIZED ACTIVITY TIMELINE & AUDIT LOG =================
const getActivityTimeline = (req, res) => {
    const range = String(req.query.range || 'all');
    const from = req.query.from ? String(req.query.from) : undefined;
    const to = req.query.to ? String(req.query.to) : undefined;
    const employeeIds = req.query.employee_ids ? String(req.query.employee_ids) : undefined;
    const department = req.query.department ? String(req.query.department) : undefined;
    const activityType = req.query.activity_type ? String(req.query.activity_type) : undefined;
    const search = req.query.search ? String(req.query.search).trim() : '';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 25));
    const { selectedEmployees } = getAuthorizedEmployees(req.user, employeeIds, department);
    const empIds = selectedEmployees.map((e) => e.id);
    if (empIds.length === 0) {
        return res.json({ data: [], pagination: { total: 0, page, limit, totalPages: 0 } });
    }
    const empPlaceholders = empIds.map(() => '?').join(',');
    const auditDate = buildDateRangeClause('a.created_at', range, from, to);
    let auditSql = `
    SELECT a.id, a.user_id, a.user_name, a.action,
           COALESCE(a.activity_type, LOWER(a.action)) as activity_type,
           a.entity_type, a.entity_id, a.details as description,
           a.previous_data, a.updated_data, a.metadata, a.created_at
    FROM audit_logs a
    WHERE a.user_id IN (${empPlaceholders})
    ${auditDate.sql}
  `;
    const auditParams = [...empIds, ...auditDate.params];
    if (activityType) {
        auditSql += ` AND (COALESCE(a.activity_type, '') = ? OR LOWER(a.action) = ?)`;
        auditParams.push(activityType, activityType.toLowerCase());
    }
    if (search) {
        const s = `%${search}%`;
        auditSql += ` AND (a.user_name LIKE ? OR a.details LIKE ? OR a.action LIKE ? OR a.entity_type LIKE ?)`;
        auditParams.push(s, s, s, s);
    }
    // Also include lead_activities that don't have a matching audit log
    const actDate = buildDateRangeClause('la.created_at', range, from, to);
    let actSql = `
    SELECT la.id, la.user_id, la.user_name, UPPER(la.activity_type) as action,
           la.activity_type, 'lead' as entity_type, la.lead_id as entity_id,
           TRIM(la.title || CASE WHEN l.customer_name IS NOT NULL THEN ' — ' || l.customer_name ELSE '' END || CASE WHEN la.outcome IS NOT NULL THEN ' (' || la.outcome || ')' ELSE '' END) as description,
           NULL as previous_data, NULL as updated_data, NULL as metadata, la.created_at
    FROM lead_activities la
    LEFT JOIN leads l ON l.id = la.lead_id
    WHERE la.user_id IN (${empPlaceholders})
    ${actDate.sql}
  `;
    const actParams = [...empIds, ...actDate.params];
    if (activityType) {
        actSql += ` AND la.activity_type = ?`;
        actParams.push(activityType);
    }
    if (search) {
        const s = `%${search}%`;
        actSql += ` AND (la.user_name LIKE ? OR la.title LIKE ? OR la.notes LIKE ? OR l.customer_name LIKE ?)`;
        actParams.push(s, s, s, s);
    }
    const combinedSql = `
    SELECT * FROM (
      ${auditSql}
      UNION ALL
      ${actSql}
    )
    ORDER BY datetime(created_at) DESC
  `;
    const allParams = [...auditParams, ...actParams];
    const totalRow = database_1.db.prepare(`SELECT COUNT(*) as total FROM (${combinedSql})`).get(...allParams);
    const offset = (page - 1) * limit;
    const rows = database_1.db.prepare(`${combinedSql} LIMIT ? OFFSET ?`).all(...allParams, limit, offset);
    const formatted = rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        employeeName: r.user_name || 'Employee',
        action: r.action,
        activityType: r.activity_type,
        entityType: r.entity_type,
        entityId: r.entity_id,
        description: r.description,
        previousData: r.previous_data ? safeParseJson(r.previous_data) : null,
        updatedData: r.updated_data ? safeParseJson(r.updated_data) : null,
        metadata: r.metadata ? safeParseJson(r.metadata) : null,
        timestamp: normalizeTimestampIso(r.created_at)
    }));
    return res.json({
        data: formatted,
        pagination: {
            total: totalRow.total,
            page,
            limit,
            totalPages: Math.ceil(totalRow.total / limit)
        }
    });
};
exports.getActivityTimeline = getActivityTimeline;
// ================= 4. TASKS CRUD (Structured Tasks alongside Follow-ups) =================
const getTasks = (req, res) => {
    const { scope } = getAuthorizedEmployees(req.user);
    const { assigned_to, status } = req.query;
    let sql = `
    SELECT t.*, u.name as assigned_to_name, l.customer_name as lead_name, l.lead_code, c.name as customer_name
    FROM tasks t
    LEFT JOIN users u ON u.id = t.assigned_to
    LEFT JOIN leads l ON l.id = t.lead_id
    LEFT JOIN customers c ON c.id = t.customer_id
    WHERE 1=1
  `;
    const params = [];
    if (!scope.canMonitorTeam) {
        sql += ' AND t.assigned_to = ?';
        params.push(req.user.id);
    }
    else if (assigned_to) {
        sql += ' AND t.assigned_to = ?';
        params.push(String(assigned_to));
    }
    if (status === 'overdue') {
        sql += " AND t.status IN ('pending', 'in_progress') AND t.due_date IS NOT NULL AND datetime(t.due_date) < datetime('now')";
    }
    else if (status) {
        sql += ' AND t.status = ?';
        params.push(String(status));
    }
    sql += ' ORDER BY COALESCE(t.due_date, t.created_at) ASC';
    const rows = database_1.db.prepare(sql).all(...params);
    return res.json(rows);
};
exports.getTasks = getTasks;
const createTask = (req, res) => {
    const { title, description, priority, due_date, assigned_to, lead_id, customer_id } = req.body;
    if (!title || !String(title).trim()) {
        return res.status(400).json({ error: 'Task title is required' });
    }
    const { scope } = getAuthorizedEmployees(req.user);
    const assignee = scope.canMonitorTeam ? (assigned_to || req.user?.id) : req.user?.id;
    if (!assignee) {
        return res.status(400).json({ error: 'Assigned employee is required' });
    }
    const id = `tsk-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const nowIso = new Date().toISOString();
    database_1.db.prepare(`
    INSERT INTO tasks (id, title, description, priority, status, due_date, assigned_to, created_by, lead_id, customer_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)
  `).run(id, String(title).trim(), description || null, priority || 'Medium', due_date || null, assignee, req.user?.id || 'system', lead_id || null, customer_id || null, nowIso, nowIso);
    const created = database_1.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (created)
        (0, mongodb_1.syncRecordToMongo)('tasks', created);
    const assigneeRow = database_1.db.prepare('SELECT name FROM users WHERE id = ?').get(assignee);
    (0, realtimeService_1.recordCentralActivity)({
        userId: req.user?.id,
        userName: req.user?.name,
        userRole: req.user?.role,
        action: 'CREATE_TASK',
        activityType: 'task_created',
        entityType: 'task',
        entityId: id,
        description: `${req.user?.name || 'Staff'} assigned task "${String(title).trim()}" to ${assigneeRow?.name || 'Employee'}`,
        updatedData: { title: String(title).trim(), priority: priority || 'Medium', assigned_to: assigneeRow?.name || assignee, due_date },
        metadata: { taskId: id, assigneeId: assignee }
    });
    return res.status(201).json(created);
};
exports.createTask = createTask;
const updateTaskStatus = (req, res) => {
    const id = String(req.params.id || '');
    const { status, priority, description, due_date } = req.body;
    const existing = database_1.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!existing)
        return res.status(404).json({ error: 'Task not found' });
    const { scope } = getAuthorizedEmployees(req.user);
    if (!scope.canMonitorTeam && existing.assigned_to !== req.user?.id && existing.created_by !== req.user?.id) {
        return res.status(403).json({ error: 'Forbidden' });
    }
    const nextStatus = status || existing.status;
    const completedAt = nextStatus === 'completed' ? new Date().toISOString() : existing.completed_at;
    const nowIso = new Date().toISOString();
    database_1.db.prepare(`
    UPDATE tasks SET
      status = ?,
      priority = COALESCE(?, priority),
      description = COALESCE(?, description),
      due_date = COALESCE(?, due_date),
      completed_at = ?,
      updated_at = ?
    WHERE id = ?
  `).run(nextStatus, priority || null, description !== undefined ? description : null, due_date || null, completedAt, nowIso, id);
    const updated = database_1.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (updated)
        (0, mongodb_1.syncRecordToMongo)('tasks', updated);
    (0, realtimeService_1.recordCentralActivity)({
        userId: req.user?.id,
        userName: req.user?.name,
        userRole: req.user?.role,
        action: nextStatus === 'completed' ? 'COMPLETE_TASK' : 'UPDATE_TASK',
        activityType: nextStatus === 'completed' ? 'task_completed' : 'task_updated',
        entityType: 'task',
        entityId: id,
        description: `${req.user?.name || 'Employee'} updated task "${existing.title}" from ${existing.status} to ${nextStatus}`,
        previousData: { status: existing.status, priority: existing.priority },
        updatedData: { status: nextStatus, priority: updated.priority }
    });
    return res.json(updated);
};
exports.updateTaskStatus = updateTaskStatus;
const deleteTask = (req, res) => {
    const id = String(req.params.id || '');
    const existing = database_1.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!existing)
        return res.status(404).json({ error: 'Task not found' });
    const { scope } = getAuthorizedEmployees(req.user);
    if (!scope.canMonitorTeam && existing.created_by !== req.user?.id) {
        return res.status(403).json({ error: 'Forbidden' });
    }
    database_1.db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    (0, mongodb_1.deleteRecordFromMongo)('tasks', id);
    return res.json({ message: 'Task deleted' });
};
exports.deleteTask = deleteTask;
// ================= 5. STRUCTURED EXPORT PAYLOAD =================
const getEmployeeExportData = (req, res) => {
    const range = String(req.query.range || 'all');
    const from = req.query.from ? String(req.query.from) : undefined;
    const to = req.query.to ? String(req.query.to) : undefined;
    const employeeIds = req.query.employee_ids ? String(req.query.employee_ids) : undefined;
    const department = req.query.department ? String(req.query.department) : undefined;
    const leadStatus = req.query.lead_status ? String(req.query.lead_status) : undefined;
    const leadSource = req.query.lead_source ? String(req.query.lead_source) : undefined;
    const activityType = req.query.activity_type ? String(req.query.activity_type) : undefined;
    const taskStatus = req.query.task_status ? String(req.query.task_status) : undefined;
    const callStatus = req.query.call_status ? String(req.query.call_status) : undefined;
    const followupStatus = req.query.followup_status ? String(req.query.followup_status) : undefined;
    const { scope, selectedEmployees } = getAuthorizedEmployees(req.user, employeeIds, department);
    if (scope.canMonitorTeam && !(0, auth_1.hasPermission)(req.user, 'export_reports') && req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Forbidden: Missing export_reports permission.' });
    }
    const weights = parseWeights(req.query);
    const computed = computeEmployeeMetrics(selectedEmployees, { range, from, to, leadStatus, leadSource, activityType, taskStatus, callStatus, followupStatus }, weights);
    const empIds = selectedEmployees.map((e) => e.id);
    if (empIds.length === 0) {
        return res.json({ overview: computed.overview, employees: [], leads: [], calls: [], tasks: [], timeline: [] });
    }
    const ph = empIds.map(() => '?').join(',');
    const leadDate = buildDateRangeClause('l.created_at', range, from, to);
    const leads = database_1.db
        .prepare(`SELECT l.lead_code, l.customer_name, l.phone, l.lead_source, l.priority, l.estimated_deal_value,
              l.is_converted, l.created_at, fs.name as stage_name, u.name as assigned_agent_name,
              cu.name as generated_by_name
       FROM leads l
       LEFT JOIN funnel_stages fs ON fs.id = l.stage_id
       LEFT JOIN users u ON u.id = l.assigned_agent_id
       LEFT JOIN users cu ON cu.id = l.created_by
       WHERE (l.assigned_agent_id IN (${ph}) OR l.created_by IN (${ph}))
       ${leadDate.sql}
       ORDER BY l.created_at DESC
       LIMIT 500`)
        .all(...empIds, ...empIds, ...leadDate.params);
    const actDate = buildDateRangeClause('la.created_at', range, from, to);
    const calls = database_1.db
        .prepare(`SELECT la.id, la.user_name as employee_name, la.title, la.outcome, la.notes, la.duration_seconds,
              la.created_at, l.customer_name, l.lead_code, l.phone
       FROM lead_activities la
       LEFT JOIN leads l ON l.id = la.lead_id
       WHERE la.user_id IN (${ph}) AND la.activity_type = 'call'
       ${actDate.sql}
       ORDER BY la.created_at DESC
       LIMIT 500`)
        .all(...empIds, ...actDate.params);
    const fupDate = buildDateRangeClause('f.created_at', range, from, to);
    const followups = database_1.db
        .prepare(`SELECT f.id, f.purpose as title, f.status, f.scheduled_at as due_date, f.completed_at, f.outcome,
              u.name as employee_name, l.customer_name as related_lead
       FROM follow_ups f
       LEFT JOIN users u ON u.id = f.assigned_user_id
       LEFT JOIN leads l ON l.id = f.lead_id
       WHERE f.assigned_user_id IN (${ph}) ${fupDate.sql}
       ORDER BY f.scheduled_at DESC
       LIMIT 500`)
        .all(...empIds, ...fupDate.params);
    const taskDate = buildDateRangeClause('t.created_at', range, from, to);
    const structuredTasks = database_1.db
        .prepare(`SELECT t.id, t.title, t.status, t.priority, t.due_date, t.completed_at, t.description as outcome,
              u.name as employee_name, COALESCE(l.customer_name, c.name) as related_lead
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assigned_to
       LEFT JOIN leads l ON l.id = t.lead_id
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE t.assigned_to IN (${ph}) ${taskDate.sql}
       ORDER BY COALESCE(t.due_date, t.created_at) DESC
       LIMIT 500`)
        .all(...empIds, ...taskDate.params);
    const auditDate = buildDateRangeClause('created_at', range, from, to);
    const timeline = database_1.db
        .prepare(`SELECT user_name as employee_name, action, COALESCE(activity_type, action) as activity_type,
              entity_type, details as description, created_at as timestamp
       FROM audit_logs
       WHERE user_id IN (${ph}) ${auditDate.sql}
       ORDER BY created_at DESC
       LIMIT 500`)
        .all(...empIds, ...auditDate.params);
    return res.json({
        generatedAt: new Date().toISOString(),
        overview: computed.overview,
        employees: computed.employees,
        leads,
        calls,
        tasks: [...structuredTasks, ...followups],
        timeline
    });
};
exports.getEmployeeExportData = getEmployeeExportData;
// ================= 6. REAL-TIME SSE STREAM & HEARTBEAT =================
const streamEmployeeActivity = (req, res) => {
    if (!req.user) {
        return res.status(401).json({ error: 'Unauthenticated' });
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    const cleanup = (0, realtimeService_1.registerSseClient)(res, req.user);
    const isAdmin = req.user.role === 'admin';
    const presenceSnapshot = isAdmin
        ? (0, realtimeService_1.getActivePresenceSnapshot)()
        : (0, realtimeService_1.getActivePresenceSnapshot)().filter((p) => p.userId === req.user.id);
    res.write(`event: connected\ndata: ${JSON.stringify({
        userId: req.user.id,
        onlinePresence: presenceSnapshot
    })}\n\n`);
    const keepAlive = setInterval(() => {
        try {
            res.write(': ping\n\n');
        }
        catch {
            clearInterval(keepAlive);
        }
    }, 25000);
    req.on('close', () => {
        clearInterval(keepAlive);
        cleanup();
        res.end();
    });
};
exports.streamEmployeeActivity = streamEmployeeActivity;
const heartbeatPresence = (req, res) => {
    if (!req.user)
        return res.status(401).json({ error: 'Unauthenticated' });
    const action = req.body?.action ? String(req.body.action) : 'Active in CRM';
    (0, realtimeService_1.touchUserPresence)(req.user, action, 'heartbeat', true);
    return res.json({ ok: true, lastSeenAt: new Date().toISOString() });
};
exports.heartbeatPresence = heartbeatPresence;
