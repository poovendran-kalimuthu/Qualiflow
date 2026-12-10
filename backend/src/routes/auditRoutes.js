import { Router } from 'express';
import { listAuditLogs } from '../controllers/auditController.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.get('/', requireDatabase, listAuditLogs);

export default router;
