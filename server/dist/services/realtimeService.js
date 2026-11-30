"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.touchUserPresence = touchUserPresence;
exports.isUserCurrentlyOnline = isUserCurrentlyOnline;
exports.getActivePresenceSnapshot = getActivePresenceSnapshot;
exports.broadcastRealtimeEvent = broadcastRealtimeEvent;
exports.registerSseClient = registerSseClient;
exports.recordCentralActivity = recordCentralActivity;
const database_1 = require("../config/database");
const mongodb_1 = require("../config/mongodb");
// Track genuine active sessions in memory (keyed by userId)
const activeSessions = new Map();
const lastDbTouchMap = new Map();
const streamClients = new Set();
const ONLINE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes since actual session/API activity
const DB_TOUCH_THROTTLE_MS = 30 * 1000; // Update users.last_seen_at at most every 30s unless login
function touchUserPresence(user, action = 'Active in CRM', activityType = 'session', forceDbUpdate = false) {
    if (!user?.id || user.id === 'system')
        return;
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const existing = activeSessions.get(user.id);
    activeSessions.set(user.id, {
        userId: user.id,
        userName: user.name || existing?.userName || 'Employee',
        role: user.role || existing?.role || 'agent',
        lastSeenAt: nowIso,
        lastAction: action,
        lastActivityType: activityType,
        streamCount: existing?.streamCount || 0
    });
    const lastTouch = lastDbTouchMap.get(user.id) || 0;
    if (forceDbUpdate || nowMs - lastTouch >= DB_TOUCH_THROTTLE_MS) {
        lastDbTouchMap.set(user.id, nowMs);
        try {
            if (activityType === 'login') {
                database_1.db.prepare('UPDATE users SET last_seen_at = ?, last_login_at = ? WHERE id = ?').run(nowIso, nowIso, user.id);
            }
            else {
                database_1.db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(nowIso, user.id);
            }
        }
        catch (err) {
            console.error('Presence DB update note:', err);
        }
    }
}
function isUserCurrentlyOnline(userId, dbLastSeenAt) {
    const session = activeSessions.get(userId);
    const now = Date.now();
    if (session) {
        const seenMs = new Date(session.lastSeenAt).getTime();
        const online = session.streamCount > 0 || now - seenMs <= ONLINE_WINDOW_MS;
        return {
            online,
            lastSeenAt: session.lastSeenAt,
            lastAction: session.lastAction
        };
    }
    if (dbLastSeenAt) {
        const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dbLastSeenAt.trim())
            ? `${dbLastSeenAt.trim().replace(' ', 'T')}Z`
            : dbLastSeenAt;
        const seenMs = new Date(normalized).getTime();
        if (!Number.isNaN(seenMs)) {
            return {
                online: now - seenMs <= ONLINE_WINDOW_MS,
                lastSeenAt: new Date(seenMs).toISOString()
            };
        }
    }
    return { online: false, lastSeenAt: null };
}
function getActivePresenceSnapshot() {
    const now = Date.now();
    const list = [];
    for (const s of activeSessions.values()) {
        const seenMs = new Date(s.lastSeenAt).getTime();
        if (s.streamCount > 0 || now - seenMs <= ONLINE_WINDOW_MS) {
            list.push(s);
        }
    }
    return list.sort((a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime());
}
function canReceiveUserEvent(subscriber, targetUserId) {
    if (subscriber.role === 'admin')
        return true;
    return subscriber.id === targetUserId;
}
function broadcastRealtimeEvent(eventName, payload, actorUserId) {
    const message = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of streamClients) {
        if (actorUserId && !canReceiveUserEvent(client.user, actorUserId)) {
            continue;
        }
        try {
            client.res.write(message);
        }
        catch {
            streamClients.delete(client);
        }
    }
}
function registerSseClient(res, user) {
    const client = {
        id: `${user.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        res,
        user
    };
    streamClients.add(client);
    const existing = activeSessions.get(user.id);
    const nowIso = new Date().toISOString();
    activeSessions.set(user.id, {
        userId: user.id,
        userName: user.name,
        role: user.role,
        lastSeenAt: nowIso,
        lastAction: existing?.lastAction || 'Connected live monitor',
        lastActivityType: existing?.lastActivityType || 'session',
        streamCount: (existing?.streamCount || 0) + 1
    });
    // Notify listeners of presence update
    broadcastRealtimeEvent('presence', { userId: user.id, online: true, lastSeenAt: nowIso }, user.id);
    return () => {
        streamClients.delete(client);
        const cur = activeSessions.get(user.id);
        if (cur) {
            cur.streamCount = Math.max(0, cur.streamCount - 1);
            cur.lastSeenAt = new Date().toISOString();
            activeSessions.set(user.id, cur);
        }
    };
}
/**
 * Helper to record rich centralized activity log (SQLite + MongoDB + SSE broadcast)
 */
function recordCentralActivity(params) {
    try {
        const id = `aud-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
        const nowIso = new Date().toISOString();
        const uid = params.userId || 'system';
        const uname = params.userName || 'System';
        const prevJson = params.previousData !== undefined ? JSON.stringify(params.previousData) : null;
        const updJson = params.updatedData !== undefined ? JSON.stringify(params.updatedData) : null;
        const metaJson = params.metadata !== undefined ? JSON.stringify(params.metadata) : null;
        database_1.db.prepare(`
      INSERT INTO audit_logs (
        id, user_id, user_name, action, activity_type, entity_type, entity_id,
        details, previous_data, updated_data, metadata, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, uid, uname, params.action, params.activityType, params.entityType, String(params.entityId), params.description, prevJson, updJson, metaJson, nowIso);
        const record = {
            id,
            user_id: uid,
            user_name: uname,
            action: params.action,
            activity_type: params.activityType,
            entity_type: params.entityType,
            entity_id: String(params.entityId),
            details: params.description,
            previous_data: prevJson,
            updated_data: updJson,
            metadata: metaJson,
            created_at: nowIso
        };
        (0, mongodb_1.syncRecordToMongo)('audit_logs', record);
        if (uid !== 'system') {
            touchUserPresence({ id: uid, name: uname, role: params.userRole || 'agent' }, params.description, params.activityType, params.activityType === 'login');
        }
        broadcastRealtimeEvent('activity', {
            id,
            userId: uid,
            employeeName: uname,
            activityType: params.activityType,
            action: params.action,
            description: params.description,
            entityType: params.entityType,
            entityId: String(params.entityId),
            previousData: params.previousData ?? null,
            updatedData: params.updatedData ?? null,
            metadata: params.metadata ?? null,
            timestamp: nowIso
        }, uid);
    }
    catch (err) {
        console.error('Central activity log error:', err);
    }
}
