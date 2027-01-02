import { Router } from 'express';
import { ensureDBConnected, getDBStatus, getLastDBError } from '../config/db.js';
import { getInMemoryMaintenanceMode } from '../middleware/maintenanceMode.js';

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
  const maintenance = getInMemoryMaintenanceMode();
  res.json({
    service: 'ikin QMS API',
    status: 'ok',
    database: dbStatus,
    maintenanceMode: maintenance.enabled,
    ...(maintenance.enabled ? { maintenance } : {}),
    ...(dbError ? { dbError } : {}),
    timestamp: new Date().toISOString(),
  });
});

export default router;
