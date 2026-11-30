"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateToken = generateToken;
exports.authenticate = authenticate;
exports.requireRole = requireRole;
exports.requirePermission = requirePermission;
exports.requireAnyPermission = requireAnyPermission;
exports.hasPermission = hasPermission;
exports.canViewAllLeads = canViewAllLeads;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const database_1 = require("../config/database");
const realtimeService_1 = require("../services/realtimeService");
const DEFAULT_DEV_SECRET = 'crmx-dev-only-insecure-secret';
const INSECURE_EXAMPLE_SECRET = 'crmx-super-secret-jwt-key-2026';
function resolveJwtSecret() {
    const fromEnv = process.env.JWT_SECRET?.trim();
    if (process.env.NODE_ENV === 'production') {
        if (!fromEnv || fromEnv === INSECURE_EXAMPLE_SECRET || fromEnv === DEFAULT_DEV_SECRET) {
            throw new Error('JWT_SECRET must be set to a strong unique value in production. Do not use the example secret.');
        }
        return fromEnv;
    }
    if (!fromEnv || fromEnv === INSECURE_EXAMPLE_SECRET) {
        console.warn('⚠️  JWT_SECRET is missing or using the published example value. Set a strong JWT_SECRET in server/.env before deploying.');
        return DEFAULT_DEV_SECRET;
    }
    return fromEnv;
}
const JWT_SECRET = resolveJwtSecret();
function generateToken(user) {
    // Keep payload minimal — role/permissions are always reloaded from DB on each request
    return jsonwebtoken_1.default.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
}
function authenticate(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Access denied. No token provided.' });
    }
    const token = authHeader.split(' ')[1];
    try {
        const decoded = jsonwebtoken_1.default.verify(token, JWT_SECRET);
        const dbUser = database_1.db
            .prepare('SELECT id, name, email, role, status FROM users WHERE id = ?')
            .get(decoded.id);
        if (!dbUser) {
            return res.status(401).json({ error: 'Invalid or expired token.' });
        }
        if (dbUser.status && dbUser.status !== 'active') {
            return res.status(403).json({ error: 'Account is inactive. Contact an administrator.' });
        }
        const perms = database_1.db
            .prepare('SELECT permission FROM role_permissions WHERE role_slug = ?')
            .all(dbUser.role);
        req.user = {
            id: dbUser.id,
            name: dbUser.name,
            email: dbUser.email,
            role: dbUser.role,
            permissions: perms.map((p) => p.permission)
        };
        (0, realtimeService_1.touchUserPresence)(req.user);
        next();
    }
    catch (err) {
        return res.status(401).json({ error: 'Invalid or expired token.' });
    }
}
function requireRole(allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: 'Unauthenticated.' });
        }
        if (req.user.role === 'admin' || allowedRoles.includes(req.user.role)) {
            return next();
        }
        return res.status(403).json({ error: 'Forbidden: Insufficient privileges.' });
    };
}
function requirePermission(requiredPermission) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: 'Unauthenticated.' });
        }
        if (req.user.role === 'admin') {
            return next();
        }
        if (req.user.permissions && req.user.permissions.includes(requiredPermission)) {
            return next();
        }
        return res.status(403).json({
            error: `Forbidden: Missing required permission '${requiredPermission}'.`
        });
    };
}
function requireAnyPermission(requiredPermissions, allowedRoles = []) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: 'Unauthenticated.' });
        }
        if (req.user.role === 'admin' || allowedRoles.includes(req.user.role)) {
            return next();
        }
        if (req.user.permissions && requiredPermissions.some((p) => req.user.permissions.includes(p))) {
            return next();
        }
        return res.status(403).json({
            error: `Forbidden: Missing required permission (${requiredPermissions.join(' or ')}).`
        });
    };
}
function hasPermission(user, permission) {
    if (!user)
        return false;
    if (user.role === 'admin')
        return true;
    return !!user.permissions?.includes(permission);
}
/** Only administrators can view CRM-wide records across all users; all other users are scoped to their own data */
function canViewAllLeads(user) {
    return user?.role === 'admin';
}
