import mongoose from 'mongoose';
import { BackupRecord } from '../models/BackupRecord.js';
import { RestoreHistory } from '../models/RestoreHistory.js';
import { BackupAuditLog } from '../models/BackupAuditLog.js';
import {
  createDatabaseBackup,
  getActiveBackupSnapshot,
  getBackupOverview,
  syncBackupsFromDrive,
} from '../services/backupService.js';
import {
  executeManualRollback,
  getActiveRestoreSnapshot,
  initiateDatabaseRestore,
} from '../services/restoreService.js';
import {
  getInProcessOperationLock,
  getSystemOperationState,
  releaseOperationLock,
  setMaintenanceMode,
} from '../services/backupLockService.js';
import {
  extractRequestMeta,
  recordBackupAudit,
} from '../services/backupAuditService.js';
import {
  generateDriveAuthUrl,
  getAuthorizedDriveClientForBackup,
} from '../services/googleDriveService.js';
import { normalizeEmail } from '../config/rbac.js';

function getOrgId(req) {
  return String(req.user?.organizationId || req.headers['x-organization-id'] || 'default').trim();
}

export async function getBackupOverviewHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const overview = await getBackupOverview(organizationId);
    return res.json({ data: overview });
  } catch (error) {
    return next(error);
  }
}

export async function listBackupsHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const query = { organizationId };
    if (req.query?.status) query.status = String(req.query.status).trim();
    if (req.query?.backupType) query.backupType = String(req.query.backupType).trim();
    if (req.query?.q) {
      const rx = new RegExp(
        String(req.query.q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i'
      );
      query.$or = [
        { backupId: rx },
        { filename: rx },
        { backupDateKey: rx },
        { initiatedBy: rx },
        { databaseName: rx },
      ];
    }

    const page = Math.max(1, Number(req.query?.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query?.limit || 15)));

    const [items, total] = await Promise.all([
      BackupRecord.find(query)
        .sort({ timestamp: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      BackupRecord.countDocuments(query),
    ]);

    return res.json({
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function triggerManualBackupHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const reqMeta = extractRequestMeta(req);

    // Reject early if another backup/restore is currently locked
    const inMem = getInProcessOperationLock();
    const sysState = inMem ? { activeOperation: inMem } : await getSystemOperationState(organizationId);
    if (sysState?.activeOperation?.lockOwner) {
      await recordBackupAudit({
        organizationId,
        action: 'CONCURRENT_OP_BLOCKED',
        ...reqMeta,
        targetType: 'backup',
        targetId: sysState.activeOperation.operationId || '',
        status: 'blocked',
        details: {
          attemptedOperation: 'manual_backup',
          activeOperationType: sysState.activeOperation.operationType,
        },
      });
      return res.status(409).json({
        error: `Another ${sysState.activeOperation.operationType || 'database'} operation (${sysState.activeOperation.operationId}) is currently running.`,
      });
    }

    const params = {
      organizationId,
      backupType: 'manual',
      triggerSource: 'admin_ui',
      initiatedBy: normalizeEmail(req.user?.email || 'admin'),
      initiatedById: String(req.user?.id || ''),
      force: Boolean(req.body?.force),
      reqMeta,
    };

    if (req.body?.async === true) {
      createDatabaseBackup(params).catch((err) => {
        console.error('[Backup] Async manual backup error:', err?.message || err);
      });
      return res.status(202).json({
        data: {
          started: true,
          message: 'Database backup initiated cleanly. Progress updates stream live.',
        },
      });
    }

    const result = await createDatabaseBackup(params);
    return res.status(201).json({ data: result });
  } catch (error) {
    return next(error);
  }
}

export async function syncDriveBackupsHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const result = await syncBackupsFromDrive({
      organizationId,
      reqMeta: extractRequestMeta(req),
    });
    return res.json({ data: result });
  } catch (error) {
    return next(error);
  }
}

export async function downloadBackupHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const idParam = String(req.params.id || '').trim();
    const orFilters = [{ backupId: idParam }];
    if (mongoose.isValidObjectId(idParam)) {
      orFilters.push({ _id: idParam });
    }
    const backup = await BackupRecord.findOne({ organizationId, $or: orFilters }).lean();
    if (!backup) {
      return res.status(404).json({ error: 'Backup record not found.' });
    }
    if (!backup.driveFileId) {
      return res.status(400).json({ error: 'Backup does not have a verified Google Drive file.' });
    }

    const { drive } = await getAuthorizedDriveClientForBackup(organizationId);
    const metaRes = await drive.files.get({
      fileId: backup.driveFileId,
      fields: 'id, name, size, trashed',
    });
    if (!metaRes?.data?.id || metaRes.data.trashed) {
      return res.status(404).json({ error: 'Backup archive not found or deleted in Google Drive.' });
    }

    await recordBackupAudit({
      organizationId,
      action: 'BACKUP_DOWNLOADED',
      ...extractRequestMeta(req),
      targetType: 'backup',
      targetId: backup.backupId,
      status: 'success',
      details: { filename: backup.filename, driveFileId: backup.driveFileId },
    });

    const safeFilename = String(backup.filename || 'QMS_Backup.gz').replace(/[^\w.-]/g, '_');
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Cache-Control', 'no-store');
    if (metaRes.data.size) {
      res.setHeader('Content-Length', String(metaRes.data.size));
    }

    const streamRes = await drive.files.get(
      { fileId: backup.driveFileId, alt: 'media' },
      { responseType: 'stream' }
    );
    streamRes.data.on('error', (streamErr) => {
      console.error('[Backup Download] Stream error:', streamErr?.message);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Failed to stream archive from Google Drive.' });
      } else {
        res.destroy();
      }
    });
    streamRes.data.pipe(res);
  } catch (error) {
    return next(error);
  }
}

export async function recordDriveOpenAuditHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const idParam = String(req.params.id || '').trim();
    const orFilters = [{ backupId: idParam }];
    if (mongoose.isValidObjectId(idParam)) orFilters.push({ _id: idParam });
    const backup = await BackupRecord.findOne({ organizationId, $or: orFilters }).lean();
    if (!backup) {
      return res.status(404).json({ error: 'Backup record not found.' });
    }
    await recordBackupAudit({
      organizationId,
      action: 'BACKUP_OPENED_DRIVE',
      ...extractRequestMeta(req),
      targetType: 'drive',
      targetId: backup.backupId,
      status: 'success',
      details: { filename: backup.filename, driveFileId: backup.driveFileId },
    });
    return res.json({ data: { webViewLink: backup.driveWebViewLink } });
  } catch (error) {
    return next(error);
  }
}

export async function getBackupDriveAuthUrlHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const url = generateDriveAuthUrl({
      organizationId,
      userEmail: normalizeEmail(req.user?.email || ''),
      returnTo: '/admin/database-backup',
    });
    return res.json({ data: { url } });
  } catch (error) {
    return next(error);
  }
}

export async function initiateRestoreHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const backupId = String(req.body?.backupId || '').trim();
    const confirmPhrase = String(req.body?.confirmPhrase || '').trim();
    const targetMode = req.body?.targetMode === 'staging' ? 'staging' : 'production';

    if (!backupId) {
      return res.status(400).json({ error: 'backupId is required.' });
    }

    const { restoreId, snapshot, completion } = await initiateDatabaseRestore({
      organizationId,
      backupId,
      confirmPhrase,
      targetMode,
      actor: req.user,
      reqMeta: extractRequestMeta(req),
    });

    if (req.body?.async === false) {
      const finalSnapshot = await completion;
      return res.json({ data: finalSnapshot });
    }

    completion.catch((err) => {
      console.error(`[Restore ${restoreId}] Failed:`, err?.message || err);
    });

    return res.status(202).json({
      data: {
        started: true,
        restoreId,
        snapshot,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getActiveRestoreStatusHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const inMem = getActiveRestoreSnapshot(organizationId);
    if (inMem) {
      return res.json({ data: inMem });
    }
    const activeDoc = await RestoreHistory.findOne({
      organizationId,
      restorationStatus: { $nin: ['completed', 'failed', 'rolled_back'] },
    })
      .sort({ restoreStartTime: -1 })
      .lean();
    return res.json({ data: activeDoc || null });
  } catch (error) {
    return next(error);
  }
}

export async function getRestoreStatusByIdHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const restoreId = String(req.params.restoreId || '').trim();
    const inMem = getActiveRestoreSnapshot(organizationId);
    if (inMem && inMem.restoreId === restoreId) {
      return res.json({ data: inMem });
    }
    const doc = await RestoreHistory.findOne({ organizationId, restoreId }).lean();
    if (!doc) {
      return res.status(404).json({ error: 'Restore history record not found.' });
    }
    return res.json({ data: doc });
  } catch (error) {
    return next(error);
  }
}

export async function listRestoreHistoryHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const query = { organizationId };
    if (req.query?.status) query.restorationStatus = String(req.query.status).trim();
    if (req.query?.targetMode) query.targetMode = String(req.query.targetMode).trim();

    const page = Math.max(1, Number(req.query?.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query?.limit || 15)));

    const [items, total] = await Promise.all([
      RestoreHistory.find(query)
        .sort({ restoreStartTime: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      RestoreHistory.countDocuments(query),
    ]);

    return res.json({
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function manualRollbackHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const restoreId = String(req.params.restoreId || '').trim();
    const confirmPhrase = String(req.body?.confirmPhrase || '').trim();

    const result = await executeManualRollback({
      organizationId,
      restoreId,
      confirmPhrase,
      actor: req.user,
      reqMeta: extractRequestMeta(req),
    });

    return res.json({ data: result });
  } catch (error) {
    return next(error);
  }
}

export async function disableMaintenanceModeHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const sysState = await getSystemOperationState(organizationId);
    if (sysState?.activeOperation?.operationType === 'restore') {
      return res.status(409).json({
        error: `Cannot disable Maintenance Mode while restoration ${sysState.activeOperation.operationId} is actively running.`,
      });
    }

    await releaseOperationLock({ organizationId, force: true });
    const nextState = await setMaintenanceMode({
      organizationId,
      enabled: false,
      actorEmail: normalizeEmail(req.user?.email || 'admin'),
    });

    await recordBackupAudit({
      organizationId,
      action: 'MAINTENANCE_DISABLED',
      ...extractRequestMeta(req),
      targetType: 'maintenance',
      targetId: 'manual_override',
      status: 'success',
      details: { reason: 'Administrator manually exited maintenance mode.' },
    });

    return res.json({ data: nextState });
  } catch (error) {
    return next(error);
  }
}

export async function listBackupAuditLogsHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const query = { organizationId };
    if (req.query?.action) query.action = String(req.query.action).trim();
    if (req.query?.status) query.status = String(req.query.status).trim();

    const page = Math.max(1, Number(req.query?.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query?.limit || 25)));

    const [items, total] = await Promise.all([
      BackupAuditLog.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      BackupAuditLog.countDocuments(query),
    ]);

    return res.json({
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function clearStaleLockHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const inMem = getInProcessOperationLock();
    if (inMem) {
      return res.status(409).json({
        error: `Cannot clear lock: ${inMem.operationType} (${inMem.operationId}) is actively running on this server instance.`,
      });
    }

    const prev = await getSystemOperationState(organizationId);
    await releaseOperationLock({ organizationId, force: true });

    await recordBackupAudit({
      organizationId,
      action: 'STALE_LOCK_CLEARED',
      ...extractRequestMeta(req),
      targetType: 'system',
      targetId: prev?.activeOperation?.operationId || 'stale_lock',
      status: 'success',
      details: {
        clearedOperationType: prev?.activeOperation?.operationType || '',
        clearedOperationId: prev?.activeOperation?.operationId || '',
      },
    });

    return res.json({ data: { cleared: true } });
  } catch (error) {
    return next(error);
  }
}

export function getActiveBackupHandler(req, res) {
  const organizationId = getOrgId(req);
  return res.json({ data: getActiveBackupSnapshot(organizationId) || null });
}
