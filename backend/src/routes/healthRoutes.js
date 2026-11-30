import { Router } from 'express';
import { ensureDBConnected, getDBStatus, getLastDBError } from '../config/db.js';

const router = Router();

router.get('/', async (req, res) => {
  if (getDBStatus() !== 'connected') {
    await ensureDBConnected({ waitMs: 2500 });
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
