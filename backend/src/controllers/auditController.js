import { AuditLog, AUDIT_EVENT_TYPES } from '../models/AuditLog.js';
import { getActiveSessionsSnapshot } from '../utils/socketServer.js';

function escapeRegExp(val = '') {
  return String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function listAuditLogs(req, res, next) {
  try {
    if (!['Administration', 'QC Manager'].includes(req.user?.role)) {
      return res.status(403).json({
        error: 'Access denied: only Administration and QC Manager can view user audit logs.',
      });
    }

    const query = {};
    if (req.query?.eventType && AUDIT_EVENT_TYPES.includes(req.query.eventType)) {
      query.eventType = req.query.eventType;
    }
    if (req.query?.status && ['Success', 'Warning', 'Failed'].includes(req.query.status)) {
      query.status = req.query.status;
    }
    if (req.query?.email) {
      query.email = String(req.query.email).trim().toLowerCase();
    }
    if (req.query?.q) {
      const regex = new RegExp(escapeRegExp(String(req.query.q).trim()), 'i');
      query.$or = [
        { email: regex },
        { name: regex },
        { role: regex },
        { ipAddress: regex },
        { device: regex },
        { details: regex },
        { eventType: regex },
      ];
    }

    const limit = Math.min(500, Math.max(10, Number(req.query?.limit) || 150));
    const logs = await AuditLog.find(query).sort({ createdAt: -1 }).limit(limit).lean();
    const activeSessions = getActiveSessionsSnapshot();

    return res.json({
      data: logs,
      activeSessions,
    });
  } catch (error) {
    return next(error);
  }
}
