import { Router } from 'express';
import { listNcrs, reviewNcr } from '../controllers/ncrController.js';
import { requirePermission } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.get('/', requirePermission('tasks', 'view'), requireDatabase, listNcrs);
router.patch('/:id/review', requirePermission('tasks', 'update'), requireDatabase, reviewNcr);

export default router;
