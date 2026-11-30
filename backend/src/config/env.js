import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnv = path.resolve(__dirname, '../../../.env');
const backendEnv = path.resolve(__dirname, '../../.env');

// Prefer the workspace root .env, with fallback to backend/.env if present.
for (const envPath of [rootEnv, backendEnv]) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }
}
