import { Router } from 'express';
import {
  acknowledgeAnnouncement,
  createAnnouncement,
  deleteAnnouncement,
  listAnnouncements,
  toggleAnnouncementStatus,
  updateAnnouncement,
} from '../controllers/announcementController.js';
import { requirePermission } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.get('/', requirePermission('tasks', 'view'), requireDatabase, listAnnouncements);
router.post('/', requirePermission('tasks', 'view'), requireDatabase, createAnnouncement);
router.put('/:id', requirePermission('tasks', 'view'), requireDatabase, updateAnnouncement);
router.post('/:id/acknowledge', requirePermission('tasks', 'view'), requireDatabase, acknowledgeAnnouncement);
router.patch('/:id/status', requirePermission('tasks', 'view'), requireDatabase, toggleAnnouncementStatus);
router.delete('/:id', requirePermission('tasks', 'view'), requireDatabase, deleteAnnouncement);

export default router;
