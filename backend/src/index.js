import './config/env.js';
import app from './app.js';
import { connectDB } from './config/db.js';

const PORT = Number(process.env.PORT) || 5000;

function start() {
  app.listen(PORT, () => {
    console.log(`[Qualiflow API] Listening on http://localhost:${PORT}`);
  });
  connectDB().catch((error) => {
    console.error(`[Qualiflow DB] Background startup connect error: ${error.message}`);
  });
}

start();
