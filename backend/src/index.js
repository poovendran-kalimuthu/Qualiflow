import './config/env.js';
import app from './app.js';
import { connectDB } from './config/db.js';

const PORT = Number(process.env.PORT) || 5000;

process.on('unhandledRejection', (err) => {
  console.error('[Qualiflow API] Unhandled promise rejection:', err?.message || err);
});

function startServer(attempt = 0) {
  const server = app.listen(PORT, () => {
    console.log(`[Qualiflow API] Listening on http://localhost:${PORT}`);
  });

  server.on('error', (err) => {
    if (err?.code === 'EADDRINUSE' && attempt < 5) {
      console.warn(
        `[Qualiflow API] Port ${PORT} busy during restart, retrying in 1s (${attempt + 1}/5)...`
      );
      setTimeout(() => startServer(attempt + 1), 1000);
      return;
    }
    console.error(`[Qualiflow API] Server error on port ${PORT}:`, err?.message || err);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

function start() {
  startServer();
  connectDB().catch((error) => {
    console.error(`[Qualiflow DB] Background startup connect error: ${error.message}`);
  });
}

start();
