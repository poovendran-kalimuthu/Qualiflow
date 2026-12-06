import { Router } from 'express';
import {
  getRbacConfig,
  resetRbacConfig,
  updateRbacConfig,
} from '../controllers/rbacController.js';
import { requirePermission } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.get('/', requirePermission('rbac', 'view'), requireDatabase, getRbacConfig);
router.put('/', requirePermission('rbac', 'manage'), requireDatabase, updateRbacConfig);
router.post('/reset', requirePermission('rbac', 'manage'), requireDatabase, resetRbacConfig);

export default router;
