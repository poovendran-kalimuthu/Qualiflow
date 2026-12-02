import { Router } from 'express';
import { registerSseClient } from '../utils/realtimeBus.js';

const router = Router();

router.get('/', registerSseClient);

export default router;
