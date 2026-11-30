"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const dotenv_1 = __importDefault(require("dotenv"));
const database_1 = require("./config/database");
const mongodb_1 = require("./config/mongodb");
const api_1 = __importDefault(require("./routes/api"));
dotenv_1.default.config();
const app = (0, express_1.default)();
const PORT = process.env.PORT || 5000;
const isProd = process.env.NODE_ENV === 'production';
function resolveCorsOrigin() {
    const raw = process.env.CLIENT_URL?.trim();
    if (raw) {
        const list = raw.split(',').map((s) => s.trim()).filter(Boolean);
        return list.length === 1 ? list[0] : list;
    }
    if (isProd) {
        console.warn('⚠️  CLIENT_URL is not set — CORS will deny browser origins in production.');
        return false;
    }
    // Local dev defaults
    return ['http://localhost:5173', 'http://127.0.0.1:5173'];
}
app.use((0, cors_1.default)({
    origin: resolveCorsOrigin(),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express_1.default.json({ limit: '100kb' }));
(0, database_1.initDatabase)();
app.use('/api', api_1.default);
async function startServer() {
    try {
        await (0, mongodb_1.connectMongoDB)();
    }
    catch (err) {
        console.error('MongoDB startup error:', err);
    }
    app.listen(PORT, () => {
        console.log(`🚀 CRM Backend Server running at http://localhost:${PORT}`);
    });
}
startServer();
