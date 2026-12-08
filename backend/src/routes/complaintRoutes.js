import { Router } from 'express';
import {
  createComplaintProduct,
  deleteComplaint,
  listComplaintProducts,
  listComplaints,
  registerComplaint,
  routeComplaintToDepartment,
  submitComplaintDepartmentReport,
  updateComplaint,
  updateComplaintStatus,
} from '../controllers/complaintController.js';
import { requirePermission } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.get('/', requirePermission('complaints', 'access'), requireDatabase, listComplaints);
router.get('/products', requirePermission('complaints', 'access'), requireDatabase, listComplaintProducts);
router.post('/products', requirePermission('complaints', 'access'), requireDatabase, createComplaintProduct);
router.post('/', requirePermission('complaints', 'access'), requireDatabase, registerComplaint);
router.patch('/:id', requirePermission('complaints', 'access'), requireDatabase, updateComplaint);
router.patch('/:id/status', requirePermission('complaints', 'access'), requireDatabase, updateComplaintStatus);
router.post('/:id/department-route', requirePermission('complaints', 'access'), requireDatabase, routeComplaintToDepartment);
router.post('/:id/department-report', requirePermission('complaints', 'access'), requireDatabase, submitComplaintDepartmentReport);
router.delete('/:id', requirePermission('complaints', 'access'), requireDatabase, deleteComplaint);

export default router;
