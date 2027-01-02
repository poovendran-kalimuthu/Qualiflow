import mongoose from 'mongoose';

const CONNECTION_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

const RECONNECT_DELAYS_MS = [2000, 4000, 8000, 15000, 30000];

let lastDBError = '';
let lastUri = '';
let inFlightConnect = null;
let reconnectTimer = null;
let reconnectAttempt = 0;
let listenersAttached = false;
let autoReconnectEnabled = true;

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function scheduleReconnect() {
  if (!autoReconnectEnabled || !lastUri || reconnectTimer || inFlightConnect) {
    return;
  }
  if (mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2) {
    return;
  }

  const delayMs =
    RECONNECT_DELAYS_MS[Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
  reconnectAttempt += 1;

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectDB(lastUri, { autoReconnect: autoReconnectEnabled }).catch(() => {});
  }, delayMs);

  reconnectTimer.unref?.();
}

function attachConnectionListeners() {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('connected', () => {
    lastDBError = '';
    reconnectAttempt = 0;
    clearReconnectTimer();
    console.log('Connected Database:', mongoose.connection.name);
    console.log('MongoDB Host:', mongoose.connection.host);
  });

  mongoose.connection.on('reconnected', () => {
    lastDBError = '';
    reconnectAttempt = 0;
    clearReconnectTimer();
    console.log('[Qualiflow DB] Reconnected to MongoDB');
  });

  mongoose.connection.on('error', (error) => {
    lastDBError = error?.message || 'MongoDB connection error.';
    console.error(`[Qualiflow DB] MongoDB connection error: ${lastDBError}`);
  });

  mongoose.connection.on('disconnected', () => {
    if (!lastDBError) {
      lastDBError = 'MongoDB connection dropped. Attempting to reconnect.';
    }
    console.warn('[Qualiflow DB] MongoDB disconnected');
    scheduleReconnect();
  });
}

/**
 * Connect to MongoDB using the configured URI.
 * Deduplicates concurrent connect calls and schedules automatic reconnect on failure/drop.
 */
export async function connectDB(
  uri = process.env.MONGODB_URI || process.env.MONGO_URI,
  { autoReconnect = true } = {}
) {
  autoReconnectEnabled = autoReconnect;
  attachConnectionListeners();

  if (!uri) {
    lastDBError = 'MONGO_URI is not configured in .env.';
    throw new Error('MONGO_URI (or MONGODB_URI) is not configured in environment variables.');
  }

  if (uri.includes('<db_username>') || uri.includes('<db_password>')) {
    lastDBError = 'Replace <db_username> in .env with your MongoDB Atlas database username.';
    console.error(`[Qualiflow DB] ${lastDBError}`);
    return null;
  }

  lastUri = uri;

  if (mongoose.connection.readyState === 1) {
    lastDBError = '';
    clearReconnectTimer();
    return mongoose.connection;
  }

  if (inFlightConnect) {
    return inFlightConnect;
  }

  clearReconnectTimer();

  inFlightConnect = (async () => {
    try {
      mongoose.set('strictQuery', true);
      const conn = await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 15000,
        connectTimeoutMS: 15000,
        socketTimeoutMS: 45000,
        heartbeatFrequencyMS: 10000,
        maxPoolSize: 15,
        minPoolSize: process.env.NODE_ENV === 'production' ? 2 : 0,
        maxIdleTimeMS: 60000,
        compressors: ['zlib'],
        family: 4,
        retryWrites: true,
        retryReads: true,
      });
      lastDBError = '';
      reconnectAttempt = 0;
      console.log(
        `[Qualiflow DB] Connected to MongoDB: ${conn.connection.host}/${conn.connection.name}`
      );
      return conn;
    } catch (error) {
      lastDBError = error.message;
      console.error(`[Qualiflow DB] MongoDB connection failed: ${error.message}`);
      scheduleReconnect();
      return null;
    } finally {
      inFlightConnect = null;
    }
  })();

  return inFlightConnect;
}

/**
 * Ensures MongoDB is connected, awaiting any in-flight handshake or triggering reconnect.
 * Optionally bounds how long the caller waits while the reconnect attempt continues in background.
 */
export async function ensureDBConnected({ waitMs = 0 } = {}) {
  if (mongoose.connection.readyState === 1) {
    return true;
  }

  const targetUri = lastUri || process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!targetUri || targetUri.includes('<db_username>') || targetUri.includes('<db_password>')) {
    return false;
  }

  const attemptPromise =
    mongoose.connection.readyState === 2
      ? inFlightConnect || mongoose.connection.asPromise().catch(() => null)
      : connectDB(targetUri, { autoReconnect: true }).catch(() => null);

  if (waitMs > 0) {
    let waitTimer;
    try {
      await Promise.race([
        attemptPromise,
        new Promise((resolve) => {
          waitTimer = setTimeout(resolve, waitMs);
          waitTimer.unref?.();
        }),
      ]);
    } finally {
      if (waitTimer) clearTimeout(waitTimer);
    }
  } else {
    await attemptPromise;
  }

  return mongoose.connection.readyState === 1;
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
