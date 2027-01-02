import express from 'express';
import cors from 'cors';
import compression from 'compression';
import morgan from 'morgan';
import { requireAuth } from './middleware/auth.js';
import { enforceMaintenanceMode } from './middleware/maintenanceMode.js';
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import taskRoutes from './routes/taskRoutes.js';
import ncrRoutes from './routes/ncrRoutes.js';
import rbacRoutes from './routes/rbacRoutes.js';
import dirRoutes from './routes/dirRoutes.js';
import healthRoutes from './routes/healthRoutes.js';
import eventRoutes from './routes/eventRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import backupRoutes from './routes/backupRoutes.js';
import supportRoutes from './routes/supportRoutes.js';
import complaintRoutes from './routes/complaintRoutes.js';
import announcementRoutes from './routes/announcementRoutes.js';
import automationRoutes from './routes/automationRoutes.js';
import mcpOAuthRoutes from './mcp/mcpOAuthRoutes.js';
import mcpRoutes from './mcp/mcpRoutes.js';
import mcpAdminRoutes from './mcp/mcpAdminRoutes.js';

const app = express();
app.set('trust proxy', 1);

const allowedOrigins = (process.env.CORS_ORIGINS || 'https://ikinqms.poovendran.in,http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

for (const extraEnv of [
  'https://ikinqms.poovendran.in',
  process.env.FRONTEND_APP_URL,
  process.env.MCP_PUBLIC_BASE_URL,
  process.env.RENDER_EXTERNAL_URL,
]) {
  const clean = String(extraEnv || '').trim().replace(/\/+$/, '');
  if (clean && !allowedOrigins.includes(clean)) {
    allowedOrigins.push(clean);
  }
}

const DEV_LAN_ORIGIN_RE =
  /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/i;

app.use(
  cors((req, callback) => {
    const origin = req.headers.origin ? String(req.headers.origin).replace(/\/+$/, '') : '';
    const protoHeader = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim();
    const host = req.get('host');
    const sameOrigin = host ? `${protoHeader || req.protocol || 'https'}://${host}` : '';
    const isDevLan =
      process.env.NODE_ENV !== 'production' && DEV_LAN_ORIGIN_RE.test(origin);
    const isAllowed =
      !origin ||
      allowedOrigins.includes(origin) ||
      (sameOrigin && origin === sameOrigin) ||
      origin === 'https://chatgpt.com' ||
      origin === 'https://chat.openai.com' ||
      isDevLan;

    if (isAllowed) {
      return callback(null, { origin: true });
    }
    return callback(new Error(`Origin ${origin} not allowed by CORS`));
  })
);
app.use(
  compression({
    threshold: 1024,
    filter(req, res) {
      if (req.path.startsWith('/api/events')) return false;
      return compression.filter(req, res);
    },
  })
);
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/events')) return next();
  const startNs = process.hrtime.bigint();
  const originalWriteHead = res.writeHead;
  res.writeHead = function timedWriteHead(...args) {
    if (!res.headersSent) {
      const durMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      res.setHeader('Server-Timing', `api;dur=${durMs.toFixed(1)}`);
      res.setHeader('X-Response-Time', `${durMs.toFixed(1)}ms`);
    }
    return originalWriteHead.apply(this, args);
  };
  return next();
});
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(morgan('dev'));

app.get('/', (req, res) => {
  res.json({
    name: 'ikin QMS Backend',
    version: '1.0.0',
    endpoints: ['/api/health', '/api/events', '/api/auth', '/api/users', '/api/tasks'],
  });
});

app.use('/api/health', healthRoutes);
app.use('/api/events', requireAuth, eventRoutes);
app.use('/api', enforceMaintenanceMode);
app.use('/api/auth', authRoutes);
app.use('/api/users', requireAuth, userRoutes);
app.use('/api/rbac', requireAuth, rbacRoutes);
app.use('/api/tasks', requireAuth, taskRoutes);
app.use('/api/ncrs', requireAuth, ncrRoutes);
app.use('/api/dirs', requireAuth, dirRoutes);
app.use('/api/support', requireAuth, supportRoutes);
app.use('/api/complaints', requireAuth, complaintRoutes);
app.use('/api/announcements', requireAuth, announcementRoutes);
app.use('/api/automation', automationRoutes);
app.use('/api/backups', requireAuth, backupRoutes);
app.use('/api/mcp', mcpAdminRoutes);
app.use('/', mcpOAuthRoutes);
app.use('/mcp', enforceMaintenanceMode, mcpRoutes);
app.use('/api/admin', requireAuth, adminRoutes);

app.use((req, res) => {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
});

app.use((err, req, res, next) => {
  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors).map((e) => e.message);
    return res.status(400).json({ error: 'Validation failed', details });
  }
  if (err.name === 'CastError') {
    return res.status(400).json({ error: `Invalid ${err.path || 'field'} value.` });
  }
  if (err.code === 11000) {
    const fields = Object.keys(err.keyPattern || {});
    return res.status(409).json({ error: `Duplicate value for ${fields.join(', ')}` });
  }
  if (
    err.name === 'MongoNetworkError' ||
    err.name === 'MongoServerSelectionError' ||
    err.name === 'MongoTopologyClosedError' ||
    /buffering timed out|topology was destroyed|client must be connected/i.test(err.message || '')
  ) {
    return res.status(503).json({
      error: err.message || 'Database connection interrupted. Please try again.',
    });
  }
  if (err.message?.includes('not allowed by CORS')) {
    return res.status(403).json({ error: err.message });
  }
  console.error(err);
  return res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

export default app;
