import './config/env.js';
import http from 'node:http';
import app, { corsOriginChecker } from './app.js';
import { connectDB } from './config/db.js';
import { closeAllSseClients } from './utils/realtimeBus.js';
import { initSocketServer } from './utils/socketServer.js';

const PORT = Number(process.env.PORT) || 5000;

process.on('unhandledRejection', (err) => {
  console.error('[ikin API] Unhandled promise rejection:', err?.stack || err);
});

function startServer(attempt = 0) {
  const server = http.createServer(app);
  const io = initSocketServer(server, corsOriginChecker);

  server.listen(PORT, () => {
    console.log(`[ikin API] Listening on http://localhost:${PORT} (Socket.IO enabled)`);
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
    io?.close?.();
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
  connectDB().catch((error) => {
    console.error(`[ikin DB] Background startup connect error: ${error.message}`);
  });
}

start();
