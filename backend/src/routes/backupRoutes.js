import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireDatabase } from '../middleware/requireDatabase.js';
import { extractRequestMeta, recordBackupAudit } from '../services/backupAuditService.js';
import {
  clearStaleLockHandler,
  disableMaintenanceModeHandler,
  downloadBackupHandler,
  getActiveBackupHandler,
  getActiveRestoreStatusHandler,
  getBackupDriveAuthUrlHandler,
  getBackupOverviewHandler,
  getRestoreStatusByIdHandler,
  initiateRestoreHandler,
  listBackupAuditLogsHandler,
  listBackupsHandler,
  listRestoreHistoryHandler,
  manualRollbackHandler,
  recordDriveOpenAuditHandler,
  syncDriveBackupsHandler,
  triggerManualBackupHandler,
} from '../controllers/backupController.js';

const router = Router();

const backupLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many backup/restore requests. Please wait a moment.' },
});

export async function requireBackupAdministrator(req, res, next) {
  if (req.user?.role !== 'Administration') {
    const reqMeta = extractRequestMeta(req);
    await recordBackupAudit({
      organizationId: String(req.user?.organizationId || 'default'),
      action: 'UNAUTHORIZED_ACCESS_ATTEMPT',
      ...reqMeta,
      targetType: 'system',
      targetId: req.originalUrl || req.path,
      status: 'blocked',
      details: {
        method: req.method,
        path: req.originalUrl || req.path,
        attemptedRole: req.user?.role || 'Unknown',
      },
    }).catch(() => {});

    return res.status(403).json({
      error: `Access denied: Database Backup & Restore operations require Administration privileges (current role: "${req.user?.role || 'Unknown'}").`,
    });
  }
  return next();
}

router.use(backupLimiter);
router.use(requireBackupAdministrator);
router.use(requireDatabase);

router.get('/overview', getBackupOverviewHandler);
router.get('/active', getActiveBackupHandler);
router.get('/list', listBackupsHandler);
router.post('/trigger', triggerManualBackupHandler);
router.post('/sync-drive', syncDriveBackupsHandler);
router.get('/drive/auth-url', getBackupDriveAuthUrlHandler);

router.get('/:id/download', downloadBackupHandler);
router.post('/:id/open-drive-audit', recordDriveOpenAuditHandler);

router.post('/restore', initiateRestoreHandler);
router.get('/restore/active', getActiveRestoreStatusHandler);
router.get('/restore/:restoreId/status', getRestoreStatusByIdHandler);
router.post('/restore/:restoreId/rollback', manualRollbackHandler);
router.get('/restores', listRestoreHistoryHandler);
router.get('/audit-logs', listBackupAuditLogsHandler);

router.post('/maintenance/disable', disableMaintenanceModeHandler);
router.post('/lock/clear', clearStaleLockHandler);

export default router;
