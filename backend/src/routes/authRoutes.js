import { Router } from 'express';
import {
  getAuthConfig,
  getCurrentUser,
  loginWithGoogle,
  loginWithPassword,
  logoutSession,
  setMyPassword,
} from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/config', getAuthConfig);
router.post('/login', loginWithPassword);
router.post('/google', loginWithGoogle);
router.post('/logout', requireAuth, logoutSession);
router.post('/password', requireAuth, setMyPassword);
router.get('/me', requireAuth, getCurrentUser);

export default router;
