import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireAuth } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';
import {
  cancelExecutionHandler,
  disconnectDriveHandler,
  getAutomationOverview,
  getAutomationSettings,
  getDriveAuthUrlHandler,
  getExecutionDetailHandler,
  googleDriveOAuthCallback,
  listDriveFoldersHandler,
  listExecutionLogsHandler,
  listGeneratedReportsHandler,
  retryExecutionHandler,
  runAutomationForDateHandler,
  runAutomationManualHandler,
  selectDriveRootFolderHandler,
  testDriveConnectionHandler,
  triggerScheduledAutomationHandler,
  updateAutomationSettings,
} from '../controllers/automationController.js';

const router = Router();

const automationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many automation requests. Please wait a moment.' },
});

function requireAutomationAdmin(req, res, next) {
  if (
    !req.user?.permissions?.automation?.manage &&
    !['Administration', 'QC Manager'].includes(req.user?.role)
  ) {
    return res.status(403).json({
      error: 'Access denied: you do not have permission to manage Automation Center.',
    });
  }
  return next();
}

router.use(automationLimiter);

// Secret-protected external scheduler endpoint (GitHub Actions)
router.post('/cron/trigger', requireDatabase, triggerScheduledAutomationHandler);

// Signed-state Google OAuth callback
router.get('/drive/callback', requireDatabase, googleDriveOAuthCallback);

// Authenticated admin routes
router.use(requireAuth, requireAutomationAdmin, requireDatabase);

router.get('/overview', getAutomationOverview);
router.get('/settings', getAutomationSettings);
router.put('/settings', updateAutomationSettings);

router.get('/drive/auth-url', getDriveAuthUrlHandler);
router.post('/drive/disconnect', disconnectDriveHandler);
router.post('/drive/test', testDriveConnectionHandler);
router.get('/drive/folders', listDriveFoldersHandler);
router.put('/drive/folder', selectDriveRootFolderHandler);

router.post('/run', runAutomationManualHandler);
router.post('/run-date', runAutomationForDateHandler);
router.post('/executions/:id/retry', retryExecutionHandler);
router.post('/executions/:id/cancel', cancelExecutionHandler);

router.get('/executions', listExecutionLogsHandler);
router.get('/executions/:id', getExecutionDetailHandler);
router.get('/reports', listGeneratedReportsHandler);

export default router;
