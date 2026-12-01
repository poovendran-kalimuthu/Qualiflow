import { Router } from 'express';
import { ensureDBConnected, getDBStatus, getLastDBError } from '../config/db.js';

const router = Router();

router.get('/', async (req, res) => {
  try {
    if (getDBStatus() !== 'connected') {
      await ensureDBConnected({ waitMs: 2500 });
    }
  } catch {
    // Health endpoint reports current status without failing on transient DB errors.
  }
  const dbStatus = getDBStatus();
  const dbError = getLastDBError();
  res.json({
    service: 'Qualiflow QMS API',
    status: 'ok',
    database: dbStatus,
    ...(dbError ? { dbError } : {}),
    timestamp: new Date().toISOString(),
  });
});

export default router;
