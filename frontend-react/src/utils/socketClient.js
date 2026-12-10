import { io } from 'socket.io-client';

function resolveSocketUrl() {
  const raw = String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!raw || raw.startsWith('/')) {
    return typeof window !== 'undefined' ? window.location.origin : '';
  }
  return raw.replace(/\/api$/i, '');
}

let socket = null;

export function connectQmsSocket(token, handlers = {}) {
  if (!token || typeof window === 'undefined') return null;

  if (socket) {
    try {
      socket.disconnect();
    } catch {
      // Ignore cleanup errors
    }
    socket = null;
  }

  const url = resolveSocketUrl();
  socket = io(url, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1500,
    reconnectionAttempts: 10,
  });

  if (typeof handlers.onConcurrentLogin === 'function') {
    socket.on('session:concurrent_login', handlers.onConcurrentLogin);
  }
  if (typeof handlers.onAuditLog === 'function') {
    socket.on('audit:log', handlers.onAuditLog);
  }
  if (typeof handlers.onPresence === 'function') {
    socket.on('audit:presence', handlers.onPresence);
  }

  return socket;
}

export function disconnectQmsSocket() {
  if (!socket) return;
  try {
    socket.disconnect();
  } catch {
    // Ignore disconnect errors
  }
  socket = null;
}
