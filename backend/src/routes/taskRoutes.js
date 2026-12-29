import { Router } from 'express';
import {
  acceptTask,
  approveVirPartDispatchStatus,
  createMasterReference,
  createTask,
  deleteMasterReference,
  deleteTask,
  forceDeleteTasks,
  importMasterReferencesFromExcel,
  listAssignees,
  listMasterReferences,
  listTasks,
  submitTaskIir,
  updateMasterFormatVars,
  updateMasterReference,
  updateTask,
} from '../controllers/taskController.js';
import { requirePermission } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

function requireAdministration(req, res, next) {
  if (req.user?.role !== 'Administration') {
    return res.status(403).json({
      error: 'Access denied: only Administration can force delete multiple tasks.',
    });
  }
  return next();
}

router.get('/', requirePermission('tasks', 'view'), requireDatabase, listTasks);
router.get('/master-references', requirePermission('tasks', 'view'), requireDatabase, listMasterReferences);
router.post('/master-references', requirePermission('tasks', 'create'), requireDatabase, createMasterReference);
router.post('/master-references/import-excel', requirePermission('tasks', 'create'), requireDatabase, importMasterReferencesFromExcel);
router.put('/master-references/format-vars', requirePermission('tasks', 'create'), requireDatabase, updateMasterFormatVars);
router.patch('/master-references/:id', requirePermission('tasks', 'create'), requireDatabase, updateMasterReference);
router.delete('/master-references/:id', requirePermission('tasks', 'create'), requireDatabase, deleteMasterReference);
router.get('/assignees', requirePermission('tasks', 'create'), requireDatabase, listAssignees);
router.post('/', requirePermission('tasks', 'create'), requireDatabase, createTask);
router.post('/force-delete', requireAdministration, requireDatabase, forceDeleteTasks);
router.post('/:id/accept', requirePermission('tasks', 'update'), requireDatabase, acceptTask);
router.patch('/:id', requirePermission('tasks', 'update'), requireDatabase, updateTask);
router.put('/:id', requirePermission('tasks', 'update'), requireDatabase, updateTask);
router.put('/:id/iir', requirePermission('tasks', 'update'), requireDatabase, submitTaskIir);
router.patch('/:id/iir', requirePermission('tasks', 'update'), requireDatabase, submitTaskIir);
router.patch('/:id/vir-parts/:partKey/dispatch-status', requirePermission('tasks', 'update'), requireDatabase, approveVirPartDispatchStatus);
router.delete('/:id', requirePermission('tasks', 'delete'), requireDatabase, deleteTask);

export default router;
