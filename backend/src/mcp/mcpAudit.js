import crypto from 'node:crypto';
import { McpAuditLog } from '../models/McpAuditLog.js';
import { redactSensitiveData } from './mcpSecurity.js';

export async function recordMcpAudit({
  organizationId = 'default',
  connectionId = '',
  userEmail = '',
  userName = '',
  userRole = '',
  toolName,
  category = 'read',
  status = 'success',
  durationMs = 0,
  args = {},
  resultSummary = '',
  errorMessage = '',
  retentionDays = 90,
}) {
  try {
    const expiresAt = new Date(Date.now() + Math.max(1, Number(retentionDays || 90)) * 86400000);
    await McpAuditLog.create({
      requestId: `MCPR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      organizationId,
      connectionId,
      userEmail,
      userName,
      userRole,
      toolName,
      category,
      status,
      durationMs,
      redactedArgs: redactSensitiveData(args),
      resultSummary: String(resultSummary || '').slice(0, 500),
      errorMessage: String(errorMessage || '').slice(0, 500),
      expiresAt,
    });
  } catch (err) {
    console.warn(`[MCP Audit] Failed to record audit log: ${err?.message || err}`);
  }
}
