import './config/env.js';
import app from './app.js';
import { connectDB } from './config/db.js';
import { syncMaintenanceStateFromDb } from './services/backupLockService.js';
import { closeAllSseClients } from './utils/realtimeBus.js';

const PORT = Number(process.env.PORT) || 5000;

process.on('unhandledRejection', (err) => {
  console.error('[ikin API] Unhandled promise rejection:', err?.stack || err);
});

function startServer(attempt = 0) {
  const server = app.listen(PORT, () => {
    console.log(`[ikin API] Listening on http://localhost:${PORT}`);
  });

  server.on('error', (err) => {
    if (err?.code === 'EADDRINUSE' && attempt < 5) {
      console.warn(
        `[ikin API] Port ${PORT} busy during restart, retrying in 1s (${attempt + 1}/5)...`
      );
      setTimeout(() => startServer(attempt + 1), 1000);
      return;
    }
    console.error(`[ikin API] Server error on port ${PORT}:`, err?.message || err);
  });

  const shutdown = () => {
    closeAllSseClients();
    server.close(() => process.exit(0));
    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections();
    }
    setTimeout(() => process.exit(0), 500).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

function start() {
  startServer();
  connectDB()
    .then(() => syncMaintenanceStateFromDb())
    .catch((error) => {
      console.error(`[ikin DB] Background startup connect error: ${error.message}`);
    });
}

start();
