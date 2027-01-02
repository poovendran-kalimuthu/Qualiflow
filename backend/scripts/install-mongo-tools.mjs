#!/usr/bin/env node
/**
 * Idempotent installer for MongoDB Database Tools (mongodump & mongorestore).
 * Works on Render build commands, GitHub Actions ubuntu-latest, Linux x64, and Windows x64.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, '..');

const TOOLS_VERSION = process.env.MONGODB_TOOLS_VERSION || '100.10.0';

function getArgDir() {
  const arg = process.argv.find((a) => a.startsWith('--dir='));
  if (arg) {
    return path.resolve(arg.slice('--dir='.length));
  }
  return path.join(BACKEND_ROOT, '.bin', 'mongo-tools');
}

function resolveDownloadSpec() {
  if (process.platform === 'linux' && process.arch === 'x64') {
    const file = `mongodb-database-tools-ubuntu2204-x86_64-${TOOLS_VERSION}.tgz`;
    return {
      url: `https://fastdl.mongodb.org/tools/db/${file}`,
      archiveName: file,
      type: 'tgz',
    };
  }
  if (process.platform === 'linux' && process.arch === 'arm64') {
    const file = `mongodb-database-tools-ubuntu2204-arm64-${TOOLS_VERSION}.tgz`;
    return {
      url: `https://fastdl.mongodb.org/tools/db/${file}`,
      archiveName: file,
      type: 'tgz',
    };
  }
  if (process.platform === 'win32' && process.arch === 'x64') {
    const file = `mongodb-database-tools-windows-x86_64-${TOOLS_VERSION}.zip`;
    return {
      url: `https://fastdl.mongodb.org/tools/db/${file}`,
      archiveName: file,
      type: 'zip',
    };
  }
  throw new Error(`Unsupported platform/arch for automatic install: ${process.platform}/${process.arch}`);
}

async function main() {
  const targetDir = getArgDir();
  const binDir = path.join(targetDir, 'bin');
  const ext = process.platform === 'win32' ? '.exe' : '';
  const dumpBin = path.join(binDir, `mongodump${ext}`);
  const restoreBin = path.join(binDir, `mongorestore${ext}`);

  if (fs.existsSync(dumpBin) && fs.existsSync(restoreBin)) {
    const { stdout } = await execFileAsync(dumpBin, ['--version']);
    console.log(`[MongoTools] Already installed: ${String(stdout || '').split('\n')[0].trim()}`);
    return;
  }

  const spec = resolveDownloadSpec();
  console.log(`[MongoTools] Downloading ${spec.archiveName} ...`);

  await fsp.mkdir(targetDir, { recursive: true });
  const archivePath = path.join(targetDir, spec.archiveName);

  const response = await fetch(spec.url);
  if (!response.ok || !response.body) {
    throw new Error(`Failed to download ${spec.url}: HTTP ${response.status}`);
  }

  await pipeline(response.body, fs.createWriteStream(archivePath));

  const extractTmp = path.join(targetDir, '_extract');
  await fsp.rm(extractTmp, { recursive: true, force: true });
  await fsp.mkdir(extractTmp, { recursive: true });

  if (spec.type === 'tgz') {
    await execFileAsync('tar', ['-xzf', archivePath, '-C', extractTmp]);
  } else {
    await execFileAsync('powershell', [
      '-NoProfile',
      '-Command',
      `Expand-Archive -Path '${archivePath.replace(/'/g, "''")}' -DestinationPath '${extractTmp.replace(/'/g, "''")}' -Force`,
    ]);
  }

  const entries = await fsp.readdir(extractTmp);
  const innerDir = entries.find((name) => name.startsWith('mongodb-database-tools'));
  if (!innerDir) {
    throw new Error('Could not locate extracted mongodb-database-tools directory.');
  }

  const extractedBinDir = path.join(extractTmp, innerDir, 'bin');
  await fsp.rm(binDir, { recursive: true, force: true });
  await fsp.mkdir(binDir, { recursive: true });

  for (const tool of ['mongodump', 'mongorestore', 'bsondump']) {
    const src = path.join(extractedBinDir, `${tool}${ext}`);
    const dest = path.join(binDir, `${tool}${ext}`);
    if (fs.existsSync(src)) {
      await fsp.copyFile(src, dest);
      if (process.platform !== 'win32') {
        await fsp.chmod(dest, 0o755);
      }
    }
  }

  await fsp.rm(extractTmp, { recursive: true, force: true });
  await fsp.rm(archivePath, { force: true });

  const { stdout: verOut } = await execFileAsync(dumpBin, ['--version']);
  console.log(`[MongoTools] Installed successfully to ${binDir}`);
  console.log(`[MongoTools] ${String(verOut || '').split('\n')[0].trim()}`);
}

main().catch((err) => {
  console.error('[MongoTools] Installation failed:', err?.message || err);
  process.exit(1);
});
