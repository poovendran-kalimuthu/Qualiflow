import { Router } from 'express';
import {
  createUser,
  deleteUser,
  listUsers,
  updateUser,
  updateUserRole,
} from '../controllers/userController.js';
import { requirePermission } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.get('/', requirePermission('users', 'view'), requireDatabase, listUsers);
router.post('/', requirePermission('users', 'manage'), requireDatabase, createUser);
router.patch('/:id', requirePermission('users', 'manage'), requireDatabase, updateUser);
router.put('/:id', requirePermission('users', 'manage'), requireDatabase, updateUser);
router.patch('/:id/role', requirePermission('users', 'manage'), requireDatabase, updateUserRole);
router.delete('/:id', requirePermission('users', 'manage'), requireDatabase, deleteUser);

export default router;
