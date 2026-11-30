import mongoose from 'mongoose';

const CONNECTION_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let lastDBError = '';

/**
 * Connect to MongoDB using the configured URI.
 * Logs a warning instead of crashing so health checks can still report status.
 */
export async function connectDB(uri = process.env.MONGODB_URI || process.env.MONGO_URI) {
  if (!uri) {
    lastDBError = 'MONGO_URI is not configured in .env.';
    throw new Error('MONGO_URI (or MONGODB_URI) is not configured in environment variables.');
  }

  if (uri.includes('<db_username>') || uri.includes('<db_password>')) {
    lastDBError = 'Replace <db_username> in .env with your MongoDB Atlas database username.';
    console.error(`[Qualiflow DB] ${lastDBError}`);
    return null;
  }

  try {
    mongoose.set('strictQuery', true);
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
    });
    lastDBError = '';
    console.log(`[Qualiflow DB] Connected to MongoDB: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (error) {
    lastDBError = error.message;
    console.error(`[Qualiflow DB] Initial MongoDB connection failed: ${error.message}`);
    console.error('[Qualiflow DB] Ensure MongoDB is running or update MONGO_URI in .env');
    return null;
  }
}

/**
 * Returns the current Mongoose connection state string.
 */
export function getDBStatus() {
  return CONNECTION_STATES[mongoose.connection.readyState] || 'unknown';
}

export function getLastDBError() {
  return lastDBError;
}
