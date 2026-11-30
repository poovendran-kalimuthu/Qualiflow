import { Router } from 'express';
import {
  acceptTask,
  createTask,
  deleteTask,
  listAssignees,
  listTasks,
  submitTaskIir,
  updateTask,
} from '../controllers/taskController.js';
import { requirePermission } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.get('/', requirePermission('tasks', 'view'), requireDatabase, listTasks);
router.get('/assignees', requirePermission('tasks', 'create'), requireDatabase, listAssignees);
router.post('/', requirePermission('tasks', 'create'), requireDatabase, createTask);
router.post('/:id/accept', requirePermission('tasks', 'update'), requireDatabase, acceptTask);
router.patch('/:id', requirePermission('tasks', 'update'), requireDatabase, updateTask);
router.put('/:id', requirePermission('tasks', 'update'), requireDatabase, updateTask);
router.put('/:id/iir', requirePermission('tasks', 'update'), requireDatabase, submitTaskIir);
router.patch('/:id/iir', requirePermission('tasks', 'update'), requireDatabase, submitTaskIir);
router.delete('/:id', requirePermission('tasks', 'delete'), requireDatabase, deleteTask);

export default router;
