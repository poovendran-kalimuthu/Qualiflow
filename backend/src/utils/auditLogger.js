import { AuditLog } from '../models/AuditLog.js';
import { getDBStatus } from '../config/db.js';
import { normalizeEmail } from '../config/rbac.js';

export function parseDeviceInfo(userAgent = '') {
  const ua = String(userAgent || '');
  if (!ua) return 'Unknown Device';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/PostmanRuntime/i.test(ua)) browser = 'Postman';
  else if (/curl\//i.test(ua)) browser = 'cURL';

  let os = '';
  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return os ? `${browser} · ${os}` : browser;
}

export function resolveClientIp(reqOrSocket) {
  const headers = reqOrSocket?.headers || reqOrSocket?.handshake?.headers || {};
  const forwarded = String(headers['x-forwarded-for'] || '').split(',')[0].trim();
  const raw =
    forwarded ||
    reqOrSocket?.ip ||
    reqOrSocket?.handshake?.address ||
    reqOrSocket?.socket?.remoteAddress ||
    '';
  return String(raw).replace(/^::ffff:/, '').trim() || '127.0.0.1';
}

let socketEmitAuditCallback = null;

export function registerAuditSocketEmitter(fn) {
  socketEmitAuditCallback = fn;
}

export async function recordAuditLog({
  userId = '',
  email = '',
  name = '',
  role = '',
  eventType,
  authMethod = 'jwt',
  sessionId = '',
  ipAddress = '',
  userAgent = '',
  device = '',
  status = 'Success',
  details = '',
  metadata = {},
} = {}) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail || !eventType) return null;
  if (getDBStatus() !== 'connected') return null;

  try {
    const doc = await AuditLog.create({
      userId: String(userId || ''),
      email: cleanEmail,
      name: String(name || '').trim(),
      role: String(role || '').trim(),
      eventType,
      authMethod,
      sessionId: String(sessionId || ''),
      ipAddress: String(ipAddress || '').trim(),
      userAgent: String(userAgent || '').slice(0, 300),
      device: device || parseDeviceInfo(userAgent),
      status,
      details: String(details || '').trim(),
      metadata,
    });

    if (typeof socketEmitAuditCallback === 'function') {
      socketEmitAuditCallback(doc.toObject ? doc.toObject() : doc);
    }
    return doc;
  } catch (err) {
    console.warn(`[Qualiflow Audit] Failed to write audit log: ${err.message}`);
    return null;
  }
}
