import { getDBStatus } from '../config/db.js';

export function requireDatabase(req, res, next) {
  if (getDBStatus() !== 'connected') {
    return res.status(503).json({
      error: 'MongoDB is not connected. Start MongoDB or update MONGO_URI in .env.',
    });
  }
  return next();
}
