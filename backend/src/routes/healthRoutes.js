import { Router } from 'express';
import { getDBStatus, getLastDBError } from '../config/db.js';

const router = Router();

router.get('/', (req, res) => {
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
