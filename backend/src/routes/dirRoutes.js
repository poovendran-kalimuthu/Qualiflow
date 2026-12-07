import { Router } from 'express';
import {
  createDir,
  deleteDir,
  forceDeleteDirs,
  getConsolidatedDirReport,
  listDirs,
  listEligibleTasksForDir,
  requestDirEdit,
  reviewDir,
  updateDir,
} from '../controllers/dirController.js';
import { requirePermission } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

function requireAdministration(req, res, next) {
  if (req.user?.role !== 'Administration') {
    return res.status(403).json({
      error: 'Access denied: only Administration can force delete DIRs.',
    });
  }
  return next();
}

router.get('/', requirePermission('tasks', 'view'), requireDatabase, listDirs);
router.get(
  '/eligible-tasks',
  requirePermission('tasks', 'view'),
  requireDatabase,
  listEligibleTasksForDir
);
router.get(
  '/consolidated',
  requirePermission('tasks', 'view'),
  requireDatabase,
  getConsolidatedDirReport
);
router.post('/', requirePermission('tasks', 'update'), requireDatabase, createDir);
router.post('/force-delete', requireAdministration, requireDatabase, forceDeleteDirs);
router.put('/:id', requirePermission('tasks', 'update'), requireDatabase, updateDir);
router.patch('/:id', requirePermission('tasks', 'update'), requireDatabase, updateDir);
router.post('/:id/request-edit', requirePermission('tasks', 'update'), requireDatabase, requestDirEdit);
router.post('/:id/review', requirePermission('approvals', 'approve'), requireDatabase, reviewDir);
router.delete('/:id', requirePermission('tasks', 'view'), requireDatabase, deleteDir);

export default router;
