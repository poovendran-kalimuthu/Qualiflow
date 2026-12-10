import { Server } from 'socket.io';
import { verifyAuthToken } from '../middleware/auth.js';
import { normalizeEmail, resolveUserRole } from '../config/rbac.js';
import {
  parseDeviceInfo,
  registerAuditSocketEmitter,
  resolveClientIp,
} from './auditLogger.js';

let ioInstance = null;

// Map<email, Map<socketId, { socket, email, name, role, sessionId, ipAddress, device, connectedAt }>>
const activeConnectionsByEmail = new Map();

export function getActiveSessionsSnapshot() {
  const list = [];
  for (const [, socketMap] of activeConnectionsByEmail.entries()) {
    for (const [socketId, info] of socketMap.entries()) {
      list.push({
        socketId,
        email: info.email,
        name: info.name,
        role: info.role,
        sessionId: info.sessionId,
        ipAddress: info.ipAddress,
        device: info.device,
        connectedAt: info.connectedAt,
      });
    }
  }
  return list;
}

export function getActiveSessionsForEmail(email) {
  const clean = normalizeEmail(email);
  const socketMap = activeConnectionsByEmail.get(clean);
  if (!socketMap) return [];
  return Array.from(socketMap.values()).map((info) => ({
    email: info.email,
    name: info.name,
    role: info.role,
    sessionId: info.sessionId,
    ipAddress: info.ipAddress,
    device: info.device,
    connectedAt: info.connectedAt,
  }));
}

export function emitConcurrentLoginAlert({
  email,
  newSessionId,
  newIp,
  newDevice,
  actorName,
} = {}) {
  const clean = normalizeEmail(email);
  if (!ioInstance || !clean) return 0;

  const existing = getActiveSessionsForEmail(clean).filter(
    (s) => !newSessionId || s.sessionId !== newSessionId
  );
  if (existing.length === 0) return 0;

  ioInstance.to(`user:${clean}`).emit('session:concurrent_login', {
    email: clean,
    name: actorName || clean,
    newSessionId: newSessionId || '',
    ipAddress: newIp || 'Unknown',
    device: newDevice || 'Another device',
    timestamp: new Date().toISOString(),
    message: `Alert: Your account (${clean}) was just logged in from another session (${newDevice || 'Another device'} · ${newIp || 'Unknown IP'}).`,
  });
  return existing.length;
}

export function emitPresenceUpdate() {
  if (!ioInstance) return;
  ioInstance.to('audit:monitors').emit('audit:presence', {
    activeSessions: getActiveSessionsSnapshot(),
  });
}

export function initSocketServer(httpServer, corsOriginFn) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: corsOriginFn || true,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  registerAuditSocketEmitter((auditDoc) => {
    ioInstance?.to('audit:monitors').emit('audit:log', auditDoc);
  });

  ioInstance.use((socket, next) => {
    try {
      const authToken =
        socket.handshake.auth?.token ||
        String(socket.handshake.headers?.authorization || '').replace(/^Bearer\s+/i, '');
      if (!authToken) {
        return next(new Error('Authentication required for Socket.IO'));
      }
      const decoded = verifyAuthToken(authToken);
      const email = normalizeEmail(decoded.email);
      const role = resolveUserRole(email, decoded.role);
      socket.user = {
        id: decoded.sub,
        email,
        name: decoded.name || email,
        role,
        sessionId: decoded.jti || '',
      };
      return next();
    } catch {
      return next(new Error('Invalid or expired JWT token'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const email = socket.user?.email;
    const role = socket.user?.role;
    const ipAddress = resolveClientIp(socket);
    const device = parseDeviceInfo(socket.handshake.headers?.['user-agent'] || '');
    const sessionId = socket.user?.sessionId || socket.id;

    if (email) {
      socket.join(`user:${email}`);
      if (['Administration', 'QC Manager'].includes(role)) {
        socket.join('audit:monitors');
      }

      if (!activeConnectionsByEmail.has(email)) {
        activeConnectionsByEmail.set(email, new Map());
      }
      const userSockets = activeConnectionsByEmail.get(email);

      // Check if another distinct session is already connected for this user
      const otherActive = Array.from(userSockets.values()).filter(
        (entry) => entry.sessionId && sessionId && entry.sessionId !== sessionId
      );

      userSockets.set(socket.id, {
        socket,
        email,
        name: socket.user?.name || email,
        role,
        sessionId,
        ipAddress,
        device,
        connectedAt: new Date().toISOString(),
      });

      if (otherActive.length > 0) {
        const prev = otherActive[0];
        socket.emit('session:concurrent_login', {
          email,
          name: socket.user?.name || email,
          newSessionId: sessionId,
          ipAddress: prev.ipAddress,
          device: prev.device,
          timestamp: new Date().toISOString(),
          message: `Alert: Your account (${email}) is already logged in on another session (${prev.device} · ${prev.ipAddress}).`,
        });
      }

      emitPresenceUpdate();
    }

    socket.on('disconnect', () => {
      if (email && activeConnectionsByEmail.has(email)) {
        const userSockets = activeConnectionsByEmail.get(email);
        userSockets.delete(socket.id);
        if (userSockets.size === 0) {
          activeConnectionsByEmail.delete(email);
        }
        emitPresenceUpdate();
      }
    });
  });

  return ioInstance;
}
