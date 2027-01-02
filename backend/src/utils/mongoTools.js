import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { BSON } from 'bson';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, '../..');
const LOCAL_TOOLS_BIN = path.join(BACKEND_ROOT, '.bin', 'mongo-tools', 'bin');
const TMP_TOOLS_BIN = path.join(os.tmpdir(), 'qms-mongo-tools', 'bin');

// MongoDB mongodump archive v0.1 magic bytes (0x8199e26d little-endian)
export const MONGO_ARCHIVE_MAGIC_LE = Buffer.from([0x6d, 0xe2, 0x99, 0x81]);
const ARCHIVE_TERMINATOR_INT32 = -1; // 0xffffffff

export const QMS_CORE_COLLECTION_NAMES = [
  'users',
  'tasks',
  'ncrs',
  'dirs',
  'masterreferences',
  'rbacconfigs',
  'complaints',
  'announcements',
  'supporttickets',
];

export const CONTROL_PLANE_COLLECTIONS = new Set([
  'backuprecords',
  'restorehistories',
  'backupauditlogs',
  'backupsystemstates',
]);

export function redactMongoUri(text = '') {
  return String(text || '')
    .replace(/(mongodb(?:\+srv)?:\/\/)([^@\s"'`]+)@/gi, '$1***:***@')
    .replace(/(--uri(?:=|\s+))(["']?)([^\s"']+)\2/gi, '$1$2<REDACTED_MONGO_URI>$2');
}

export function getPrimaryMongoUri() {
  const uri = String(process.env.MONGO_URI || process.env.MONGODB_URI || '').trim();
  if (!uri) {
    throw new Error('MONGO_URI is not configured in backend environment variables.');
  }
  return uri;
}

export function parseMongoDatabaseName(uri = '', fallback = 'test') {
  const raw = String(uri || '').trim();
  if (!raw) return fallback;
  const match = raw.match(/^mongodb(?:\+srv)?:\/\/[^/?#]+\/([^?#]+)/i);
  if (match && match[1]) {
    const clean = decodeURIComponent(match[1]).replace(/\/+$/, '').trim();
    if (clean) return clean;
  }
  return fallback;
}

export function stripDatabaseFromMongoUri(uri = '') {
  const raw = String(uri || '').trim();
  if (!raw) {
    throw new Error('MongoDB URI is required.');
  }
  const qIdx = raw.indexOf('?');
  const prefix = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
  const query = qIdx >= 0 ? raw.slice(qIdx) : '';
  const schemeEnd = prefix.indexOf('://');
  if (schemeEnd < 0) return raw;
  const slashAfterHost = prefix.indexOf('/', schemeEnd + 3);
  const hostOnly = slashAfterHost >= 0 ? prefix.slice(0, slashAfterHost) : prefix;
  return `${hostOnly}/${query}`;
}

export function buildMongoUriForDatabase(baseUri, targetDbName) {
  const uri = String(baseUri || '').trim();
  const cleanDb = String(targetDbName || '').trim();
  if (!uri) {
    throw new Error('Base MongoDB URI is required.');
  }
  if (!cleanDb || !/^[a-zA-Z0-9_-]{1,63}$/.test(cleanDb)) {
    throw new Error(`Invalid target database name "${cleanDb}".`);
  }

  const qIdx = uri.indexOf('?');
  const prefix = qIdx >= 0 ? uri.slice(0, qIdx) : uri;
  const query = qIdx >= 0 ? uri.slice(qIdx) : '';

  const schemeEnd = prefix.indexOf('://');
  const slashAfterHost = prefix.indexOf('/', schemeEnd + 3);
  const rewrittenPrefix =
    slashAfterHost >= 0
      ? `${prefix.slice(0, slashAfterHost)}/${encodeURIComponent(cleanDb)}`
      : `${prefix.replace(/\/+$/, '')}/${encodeURIComponent(cleanDb)}`;

  return `${rewrittenPrefix}${query}`;
}

export function getConfiguredDatabaseName() {
  if (mongoose.connection?.readyState === 1 && mongoose.connection?.db?.databaseName) {
    return mongoose.connection.db.databaseName;
  }
  const raw = String(process.env.MONGO_URI || process.env.MONGODB_URI || '').trim();
  return parseMongoDatabaseName(raw, 'test');
}

export function getConfiguredStagingTarget() {
  const prodDb = getConfiguredDatabaseName();
  const explicitStagingUri = String(process.env.MONGO_STAGING_URI || '').trim();
  if (explicitStagingUri) {
    const stagingDb =
      String(process.env.MONGO_STAGING_DB || '').trim() ||
      parseMongoDatabaseName(explicitStagingUri, `${prodDb}_staging`);
    return {
      uri: buildMongoUriForDatabase(explicitStagingUri, stagingDb),
      databaseName: stagingDb,
      usesSeparateCluster: true,
    };
  }
  const baseUri = getPrimaryMongoUri();
  const stagingDb = String(process.env.MONGO_STAGING_DB || `${prodDb}_staging`).trim();
  if (stagingDb === prodDb) {
    throw new Error('Staging database name must be different from production database name.');
  }
  return {
    uri: buildMongoUriForDatabase(baseUri, stagingDb),
    databaseName: stagingDb,
    usesSeparateCluster: false,
  };
}

function getToolExeName(toolName) {
  return process.platform === 'win32' ? `${toolName}.exe` : toolName;
}

function findToolInCommonLocations(toolName) {
  const exe = getToolExeName(toolName);
  const envVar =
    toolName === 'mongodump' ? process.env.MONGODUMP_PATH : process.env.MONGORESTORE_PATH;

  const candidates = [];
  if (envVar) candidates.push(envVar);
  if (process.env.MONGODB_TOOLS_BIN_DIR) {
    candidates.push(path.join(process.env.MONGODB_TOOLS_BIN_DIR, exe));
  }
  candidates.push(path.join(LOCAL_TOOLS_BIN, exe));
  candidates.push(path.join(TMP_TOOLS_BIN, exe));

  if (process.platform === 'win32') {
    for (const root of [
      'C:\\Program Files\\MongoDB\\Tools',
      'C:\\Program Files\\MongoDB\\Database Tools',
    ]) {
      if (fs.existsSync(root)) {
        try {
          const versions = fs.readdirSync(root);
          for (const v of versions) {
            candidates.push(path.join(root, v, 'bin', exe));
          }
        } catch {
          // Ignore unreadable dirs
        }
      }
    }
  } else {
    candidates.push(`/usr/local/bin/${exe}`, `/usr/bin/${exe}`);
  }

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return '';
}

export async function resolveMongoToolBinary(toolName) {
  if (!['mongodump', 'mongorestore'].includes(toolName)) {
    throw new Error(`Unsupported MongoDB tool "${toolName}".`);
  }

  const explicitOrLocal = findToolInCommonLocations(toolName);
  if (explicitOrLocal) {
    return explicitOrLocal;
  }

  const exe = getToolExeName(toolName);
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const { stdout } = await execFileAsync(cmd, [exe], { timeout: 5000 });
    const firstLine = String(stdout || '')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    if (firstLine && fs.existsSync(firstLine)) {
      return firstLine;
    }
  } catch {
    // Not in PATH
  }

  return '';
}

let inFlightToolsInstall = null;

function isAutoInstallSupportedPlatform() {
  return (
    (process.platform === 'linux' && (process.arch === 'x64' || process.arch === 'arm64')) ||
    (process.platform === 'win32' && process.arch === 'x64')
  );
}

export async function ensureMongoToolsAvailable({ allowAutoInstall = true } = {}) {
  let dumpPath = await resolveMongoToolBinary('mongodump');
  let restorePath = await resolveMongoToolBinary('mongorestore');

  if (
    (!dumpPath || !restorePath) &&
    allowAutoInstall &&
    isAutoInstallSupportedPlatform() &&
    process.env.AUTO_INSTALL_MONGO_TOOLS !== 'false'
  ) {
    try {
      const installerPath = path.join(BACKEND_ROOT, 'scripts', 'install-mongo-tools.mjs');
      if (fs.existsSync(installerPath)) {
        if (!inFlightToolsInstall) {
          let targetRoot = path.dirname(LOCAL_TOOLS_BIN);
          try {
            fs.mkdirSync(targetRoot, { recursive: true });
            fs.accessSync(targetRoot, fs.constants.W_OK);
          } catch {
            targetRoot = path.dirname(TMP_TOOLS_BIN);
          }
          inFlightToolsInstall = execFileAsync(
            process.execPath,
            [installerPath, `--dir=${targetRoot}`],
            { timeout: 120_000, windowsHide: true }
          ).finally(() => {
            inFlightToolsInstall = null;
          });
        }
        await inFlightToolsInstall;
        dumpPath = await resolveMongoToolBinary('mongodump');
        restorePath = await resolveMongoToolBinary('mongorestore');
      }
    } catch {
      // Handled by availability diagnostics below
    }
  }

  if (!dumpPath || !restorePath) {
    const missing = [!dumpPath && 'mongodump', !restorePath && 'mongorestore']
      .filter(Boolean)
      .join(' & ');
    const err = new Error(
      `MongoDB Database Tools (${missing}) not found. Install MongoDB Database Tools or run "npm --prefix backend run install:mongo-tools".`
    );
    err.code = 'MONGO_TOOLS_MISSING';
    err.status = 500;
    throw err;
  }

  return { mongodump: dumpPath, mongorestore: restorePath };
}

export async function getMongoToolsDiagnostics() {
  const result = {
    available: false,
    platform: process.platform,
    arch: process.arch,
    mongodump: { found: false, path: '', version: '' },
    mongorestore: { found: false, path: '', version: '' },
  };

  for (const name of ['mongodump', 'mongorestore']) {
    try {
      const binPath = await resolveMongoToolBinary(name);
      if (binPath) {
        result[name].found = true;
        result[name].path = path.basename(binPath); // Never expose internal absolute FS layout unnecessarily
        const { stdout } = await execFileAsync(binPath, ['--version'], { timeout: 5000 });
        result[name].version = String(stdout || '').split(/\r?\n/)[0]?.trim() || 'installed';
      }
    } catch (err) {
      result[name].version = err?.message || 'error';
    }
  }

  result.available = result.mongodump.found && result.mongorestore.found;
  return result;
}

export async function runMongodumpArchive({
  uri,
  outputPath,
  timeoutMs = 10 * 60 * 1000,
} = {}) {
  const tools = await ensureMongoToolsAvailable();
  const targetUri = uri || getPrimaryMongoUri();

  const args = [
    `--uri=${targetUri}`,
    `--archive=${outputPath}`,
    '--gzip',
  ];

  try {
    const { stderr, stdout } = await execFileAsync(tools.mongodump, args, {
      timeout: timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true,
    });
    return {
      outputPath,
      logs: redactMongoUri(`${stdout || ''}\n${stderr || ''}`).trim(),
    };
  } catch (err) {
    const detail = redactMongoUri(err?.stderr || err?.message || 'mongodump failed');
    const wrapped = new Error(`mongodump failed: ${detail}`);
    wrapped.status = 500;
    throw wrapped;
  }
}

export async function runMongorestoreArchive({
  uri,
  archivePath,
  sourceDatabase = '',
  targetDatabase = '',
  drop = true,
  dryRun = false,
  excludeCollections = [],
  timeoutMs = 15 * 60 * 1000,
} = {}) {
  const tools = await ensureMongoToolsAvailable();
  const targetUri = uri || getPrimaryMongoUri();

  // Strip database path from --uri when using --nsInclude/--nsFrom/--nsTo; otherwise
  // mongorestore restricts restoration only to namespaces matching the URI db path.
  const effectiveUri =
    sourceDatabase && targetDatabase
      ? stripDatabaseFromMongoUri(targetUri)
      : targetUri;

  const args = [
    `--uri=${effectiveUri}`,
    `--archive=${archivePath}`,
    '--gzip',
  ];

  if (drop && !dryRun) {
    args.push('--drop');
  }
  if (dryRun) {
    args.push('--dryRun');
  }

  if (sourceDatabase && targetDatabase) {
    args.push(`--nsInclude=${sourceDatabase}.*`);
    args.push(`--nsFrom=${sourceDatabase}.*`);
    args.push(`--nsTo=${targetDatabase}.*`);
  }

  for (const col of excludeCollections || []) {
    if (col) {
      if (sourceDatabase) {
        args.push(`--nsExclude=${sourceDatabase}.${col}`);
      } else {
        args.push(`--excludeCollection=${col}`);
      }
    }
  }

  try {
    const { stderr, stdout } = await execFileAsync(tools.mongorestore, args, {
      timeout: timeoutMs,
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true,
    });
    const logs = redactMongoUri(`${stdout || ''}\n${stderr || ''}`).trim();
    const summaryMatch = logs.match(
      /(\d+)\s+document\(s\)\s+restored\s+successfully\.\s+(\d+)\s+document\(s\)\s+failed/i
    );
    const restoredDocuments = summaryMatch ? Number(summaryMatch[1]) : null;
    const failedDocuments = summaryMatch ? Number(summaryMatch[2]) : 0;

    if (failedDocuments > 0) {
      throw new Error(`mongorestore reported ${failedDocuments} failed document(s).`);
    }

    return {
      logs,
      restoredDocuments,
      failedDocuments,
    };
  } catch (err) {
    const detail = redactMongoUri(err?.stderr || err?.message || 'mongorestore failed');
    const wrapped = new Error(`mongorestore failed: ${detail}`);
    wrapped.status = 500;
    throw wrapped;
  }
}

export async function computeFileChecksums(filePath) {
  const sha256 = crypto.createHash('sha256');
  const md5 = crypto.createHash('md5');
  let sizeBytes = 0;

  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => {
      sizeBytes += chunk.length;
      sha256.update(chunk);
      md5.update(chunk);
    });
    stream.on('error', reject);
    stream.on('end', resolve);
  });

  return {
    sizeBytes,
    sha256: sha256.digest('hex'),
    md5: md5.digest('hex'),
  };
}

/**
 * Streams through the .gz archive via zlib.createGunzip() to:
 * 1) Prove the gzip stream is completely valid & untruncated to EOF (CRC32 check)
 * 2) Parse the MongoDB Archive Prelude (Header + CollectionMetadata BSON blocks)
 *    using constant O(1) memory beyond the Prelude header.
 */
export async function inspectMongoArchive(archivePath) {
  const stat = await fsp.stat(archivePath);
  if (!stat.isFile() || stat.size < 20) {
    throw new Error('Archive integrity check failed: file is missing or too small.');
  }

  let preludeParsed = false;
  let preludeBuf = Buffer.alloc(0);
  const MAX_PRELUDE_BYTES = 4 * 1024 * 1024; // Safety guard against malformed header

  let magicValid = false;
  let archiveHeader = null;
  const collections = [];
  const databases = new Set();
  let parseOffset = 0;
  let decompressedBytes = 0;

  function tryAdvancePrelude() {
    if (preludeParsed) return;

    if (parseOffset === 0) {
      if (preludeBuf.length < 4) return;
      const first4 = preludeBuf.subarray(0, 4);
      // Accept standard little-endian magic 0x8199e26d ([6d e2 99 81])
      if (first4.equals(MONGO_ARCHIVE_MAGIC_LE)) {
        magicValid = true;
      } else {
        throw new Error('Archive integrity check failed: not a valid MongoDB archive header.');
      }
      parseOffset = 4;
    }

    while (parseOffset + 4 <= preludeBuf.length) {
      const marker = preludeBuf.readInt32LE(parseOffset);
      if (marker === ARCHIVE_TERMINATOR_INT32) {
        preludeParsed = true;
        preludeBuf = Buffer.alloc(0); // Free prelude memory
        return;
      }
      if (marker < 5 || marker > MAX_PRELUDE_BYTES) {
        throw new Error(
          `Archive integrity check failed: invalid BSON header size (${marker}) in prelude.`
        );
      }
      if (parseOffset + marker > preludeBuf.length) {
        return; // Wait for next gunzip chunk
      }

      const slice = preludeBuf.subarray(parseOffset, parseOffset + marker);
      const doc = BSON.deserialize(slice);
      parseOffset += marker;

      if (!archiveHeader && (doc.version !== undefined || doc.concurrent_collections !== undefined)) {
        archiveHeader = doc;
      } else if (doc.db && doc.collection) {
        databases.add(String(doc.db));
        collections.push({
          db: String(doc.db),
          collection: String(doc.collection),
          type: String(doc.type || 'collection'),
          size: Number(doc.size || 0),
          metadata: typeof doc.metadata === 'string' ? doc.metadata : '',
        });
      }
    }

    if (parseOffset > 0 && preludeBuf.length > 65536) {
      preludeBuf = preludeBuf.subarray(parseOffset);
      parseOffset = 0;
    }
  }

  await new Promise((resolve, reject) => {
    const fileStream = fs.createReadStream(archivePath);
    const gunzip = zlib.createGunzip();

    const fail = (err) => {
      fileStream.destroy();
      gunzip.destroy();
      reject(
        new Error(
          `Archive integrity check failed: ${err?.message || 'corrupted gzip/BSON stream'}`
        )
      );
    };

    fileStream.on('error', fail);
    gunzip.on('error', fail);

    gunzip.on('data', (chunk) => {
      decompressedBytes += chunk.length;
      if (!preludeParsed) {
        if (preludeBuf.length + chunk.length > MAX_PRELUDE_BYTES) {
          fail(new Error('Archive prelude exceeded 4MB safety limit.'));
          return;
        }
        preludeBuf = preludeBuf.length === 0 ? chunk : Buffer.concat([preludeBuf, chunk]);
        try {
          tryAdvancePrelude();
        } catch (parseErr) {
          fail(parseErr);
        }
      }
    });

    gunzip.on('end', () => {
      try {
        tryAdvancePrelude();
        if (!magicValid) {
          reject(new Error('Archive integrity check failed: missing MongoDB archive header.'));
          return;
        }
        if (decompressedBytes < 8) {
          reject(new Error('Archive integrity check failed: empty decompressed payload.'));
          return;
        }
        if (!preludeParsed) {
          reject(new Error('Archive integrity check failed: truncated archive prelude.'));
          return;
        }
        resolve();
      } catch (err) {
        reject(err);
      }
    });

    fileStream.pipe(gunzip);
  });

  const checksums = await computeFileChecksums(archivePath);
  const collectionNames = Array.from(new Set(collections.map((c) => c.collection)));
  const databaseList = Array.from(databases);

  let indexesCount = 0;
  for (const col of collections) {
    if (col.metadata) {
      try {
        const parsedMeta = JSON.parse(col.metadata);
        if (Array.isArray(parsedMeta?.indexes)) {
          indexesCount += parsedMeta.indexes.length;
        }
      } catch {
        // Non-fatal metadata JSON parse
      }
    }
  }

  return {
    valid: true,
    ...checksums,
    decompressedBytes,
    archiveVersion: archiveHeader?.version || '0.1',
    databases: databaseList,
    primaryDatabase: databaseList[0] || '',
    collectionsCount: collectionNames.length,
    collectionNames,
    collections,
    indexesCount,
  };
}

export function validateQmsArchiveCompatibility(inspection, { expectedDatabaseName = '' } = {}) {
  if (!inspection?.valid) {
    throw new Error('Archive failed integrity verification.');
  }
  if (!inspection.databases?.length || !inspection.collectionNames?.length) {
    throw new Error('Backup archive contains no MongoDB collections.');
  }

  const normalizedCols = new Set(inspection.collectionNames.map((c) => c.toLowerCase()));
  const matchedCore = QMS_CORE_COLLECTION_NAMES.filter((name) => normalizedCols.has(name));

  if (!normalizedCols.has('users') || matchedCore.length === 0) {
    throw new Error(
      `Archive does not appear to contain the expected QMS database collections (found: ${inspection.collectionNames.slice(0, 8).join(', ')}).`
    );
  }

  // If expectedDatabaseName provided and multiple DBs exist in archive, enforce match
  if (inspection.databases.length > 1) {
    throw new Error(
      `Archive contains multiple databases (${inspection.databases.join(', ')}). Refusing ambiguous restore.`
    );
  }

  if (
    expectedDatabaseName &&
    inspection.primaryDatabase &&
    inspection.primaryDatabase !== expectedDatabaseName
  ) {
    // Namespace remapping (--nsFrom / --nsTo) handles restored copies seamlessly as long as QMS core collections match,
    // unless archive belongs to a completely foreign non-QMS DB name mismatch flagged explicitly.
    return {
      compatible: true,
      namespaceRemapRequired: true,
      sourceDatabase: inspection.primaryDatabase,
      targetDatabase: expectedDatabaseName,
      matchedCoreCollections: matchedCore,
    };
  }

  return {
    compatible: true,
    namespaceRemapRequired: false,
    sourceDatabase: inspection.primaryDatabase || expectedDatabaseName,
    targetDatabase: expectedDatabaseName || inspection.primaryDatabase,
    matchedCoreCollections: matchedCore,
  };
}
