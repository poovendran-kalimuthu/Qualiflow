import { ensureDBConnected, getLastDBError } from '../config/db.js';

export async function requireDatabase(req, res, next) {
  try {
    const connected = await ensureDBConnected();
    if (!connected) {
      return res.status(503).json({
        retryable: true,
        error:
          getLastDBError() || 'MongoDB is not connected. Start MongoDB or update MONGO_URI in .env.',
      });
    }
    return next();
  } catch (error) {
    return res.status(503).json({
      retryable: true,
      error:
        error?.message ||
        getLastDBError() ||
        'MongoDB is not connected. Start MongoDB or update MONGO_URI in .env.',
    });
  }
}
