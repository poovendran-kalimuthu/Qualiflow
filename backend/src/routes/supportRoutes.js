import { Router } from 'express';
import {
  createSupportTicket,
  listSupportTickets,
  replySupportTicket,
  updateSupportTicketStatus,
} from '../controllers/supportController.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const router = Router();

router.get('/', requireDatabase, listSupportTickets);
router.post('/', requireDatabase, createSupportTicket);
router.post('/:id/reply', requireDatabase, replySupportTicket);
router.patch('/:id/status', requireDatabase, updateSupportTicketStatus);

export default router;
