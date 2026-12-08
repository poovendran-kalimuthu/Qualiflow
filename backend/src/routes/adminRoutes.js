import { Router } from 'express';
import {
  executeDatabaseFlush,
  getAdminFlushSummary,
} from '../controllers/dbFlushController.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.use(requireDatabase);

router.get('/flush/summary', getAdminFlushSummary);
router.post('/flush', executeDatabaseFlush);

export default router;
