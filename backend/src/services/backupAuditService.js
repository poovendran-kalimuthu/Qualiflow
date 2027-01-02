import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { BackupAuditLog } from '../models/BackupAuditLog.js';
import { redactMongoUri } from '../utils/mongoTools.js';

const SENSITIVE_KEY_RE =
  /^(.*(?:uri|token|secret|password|hash|key|credential|auth|cookie|session).*)$/i;

export function sanitizeAuditDetails(value, depth = 0) {
  if (depth > 4) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return redactMongoUri(value).slice(0, 1000);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    return value.slice(0, 40).map((item) => sanitizeAuditDetails(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeAuditDetails(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export async function recordBackupAudit({
  organizationId = 'default',
  action,
  actorId = '',
  actorEmail = '',
  actorRole = '',
  ipAddress = '',
  userAgent = '',
  targetType = 'backup',
  targetId = '',
  status = 'success',
  details = {},
} = {}) {
  try {
    if (mongoose.connection.readyState !== 1) {
      return null;
    }
    const auditId = `AUD-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const doc = await BackupAuditLog.create({
      auditId,
      organizationId,
      action,
      actorId: String(actorId || ''),
      actorEmail: String(actorEmail || '').toLowerCase(),
      actorRole: String(actorRole || ''),
      ipAddress: String(ipAddress || '').slice(0, 120),
      userAgent: String(userAgent || '').slice(0, 240),
      targetType,
      targetId: String(targetId || ''),
      status,
      details: sanitizeAuditDetails(details),
    });
    return doc.toObject();
  } catch (err) {
    console.warn(`[BackupAudit] Non-fatal audit write error: ${redactMongoUri(err?.message || '')}`);
    return null;
  }
}

export function extractRequestMeta(req) {
  const fwd = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return {
    actorId: String(req?.user?.id || ''),
    actorEmail: String(req?.user?.email || '').toLowerCase(),
    actorRole: String(req?.user?.role || ''),
    ipAddress: fwd || req?.ip || '',
    userAgent: String(req?.headers?.['user-agent'] || ''),
  };
}
