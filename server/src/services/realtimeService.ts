import { Response } from 'express';
import { db } from '../config/database';
import { syncRecordToMongo } from '../config/mongodb';
import { AuthUser, canViewAllLeads, hasPermission } from '../middleware/auth';

export interface ActiveSessionInfo {
  userId: string;
  userName: string;
  role: string;
  lastSeenAt: string;
  lastAction: string;
  lastActivityType: string;
  streamCount: number;
}

export interface RealtimeActivityPayload {
  id: string;
  userId: string;
  employeeName: string;
  activityType: string;
  action: string;
  description: string;
  entityType: string;
  entityId: string;
  previousData?: any;
  updatedData?: any;
  metadata?: any;
  timestamp: string;
}

interface StreamClient {
  id: string;
  res: Response;
  user: AuthUser;
}

// Track genuine active sessions in memory (keyed by userId)
const activeSessions = new Map<string, ActiveSessionInfo>();
const lastDbTouchMap = new Map<string, number>();
const streamClients = new Set<StreamClient>();

const ONLINE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes since actual session/API activity
const DB_TOUCH_THROTTLE_MS = 30 * 1000; // Update users.last_seen_at at most every 30s unless login

export function touchUserPresence(
  user: { id: string; name: string; role: string } | undefined,
  action = 'Active in CRM',
  activityType = 'session',
  forceDbUpdate = false
): void {
  if (!user?.id || user.id === 'system') return;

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
        db.prepare('UPDATE users SET last_seen_at = ?, last_login_at = ? WHERE id = ?').run(nowIso, nowIso, user.id);
      } else {
        db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(nowIso, user.id);
      }
    } catch (err) {
      console.error('Presence DB update note:', err);
    }
  }
}

export function isUserCurrentlyOnline(userId: string, dbLastSeenAt?: string | null): { online: boolean; lastSeenAt: string | null; lastAction?: string } {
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

export function getActivePresenceSnapshot(): ActiveSessionInfo[] {
  const now = Date.now();
  const list: ActiveSessionInfo[] = [];
  for (const s of activeSessions.values()) {
    const seenMs = new Date(s.lastSeenAt).getTime();
    if (s.streamCount > 0 || now - seenMs <= ONLINE_WINDOW_MS) {
      list.push(s);
    }
  }
  return list.sort((a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime());
}

function canReceiveUserEvent(subscriber: AuthUser, targetUserId: string): boolean {
  if (subscriber.role === 'admin') return true;
  return subscriber.id === targetUserId;
}

export function broadcastRealtimeEvent(eventName: 'activity' | 'presence', payload: any, actorUserId?: string): void {
  const message = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of streamClients) {
    if (actorUserId && !canReceiveUserEvent(client.user, actorUserId)) {
      continue;
    }
    try {
      client.res.write(message);
    } catch {
      streamClients.delete(client);
    }
  }
}

export function registerSseClient(res: Response, user: AuthUser): () => void {
  const client: StreamClient = {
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
export function recordCentralActivity(params: {
  userId?: string;
  userName?: string;
  userRole?: string;
  action: string;
  activityType: string;
  entityType: string;
  entityId: string | string[];
  description: string;
  previousData?: any;
  updatedData?: any;
  metadata?: any;
}): void {
  try {
    const id = `aud-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const nowIso = new Date().toISOString();
    const uid = params.userId || 'system';
    const uname = params.userName || 'System';
    const prevJson = params.previousData !== undefined ? JSON.stringify(params.previousData) : null;
    const updJson = params.updatedData !== undefined ? JSON.stringify(params.updatedData) : null;
    const metaJson = params.metadata !== undefined ? JSON.stringify(params.metadata) : null;

    db.prepare(`
      INSERT INTO audit_logs (
        id, user_id, user_name, action, activity_type, entity_type, entity_id,
        details, previous_data, updated_data, metadata, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      uid,
      uname,
      params.action,
      params.activityType,
      params.entityType,
      String(params.entityId),
      params.description,
      prevJson,
      updJson,
      metaJson,
      nowIso
    );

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
    syncRecordToMongo('audit_logs', record);

    if (uid !== 'system') {
      touchUserPresence(
        { id: uid, name: uname, role: params.userRole || 'agent' },
        params.description,
        params.activityType,
        params.activityType === 'login'
      );
    }

    broadcastRealtimeEvent(
      'activity',
      {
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
      } satisfies RealtimeActivityPayload,
      uid
    );
  } catch (err) {
    console.error('Central activity log error:', err);
  }
}
