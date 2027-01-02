import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import http from 'node:http';
import { BSON } from 'bson';

import app from '../src/app.js';
import { signAuthToken } from '../src/middleware/auth.js';
import { enforceMaintenanceMode } from '../src/middleware/maintenanceMode.js';
import {
  buildMongoUriForDatabase,
  inspectMongoArchive,
  MONGO_ARCHIVE_MAGIC_LE,
  parseMongoDatabaseName,
  redactMongoUri,
  stripDatabaseFromMongoUri,
  validateQmsArchiveCompatibility,
} from '../src/utils/mongoTools.js';
import { sanitizeAuditDetails } from '../src/services/backupAuditService.js';
import {
  computeNextBackupScheduleIST,
  createDatabaseBackup,
  formatBackupTimestampIST,
} from '../src/services/backupService.js';
import {
  acquireOperationLock,
  releaseOperationLock,
  setMaintenanceMode,
} from '../src/services/backupLockService.js';
import {
  ensureDateFolderHierarchy,
  uploadBackupStreamToDrive,
} from '../src/services/googleDriveService.js';
import { runDatabaseRestore } from '../src/services/restoreService.js';

const tempDirs = [];

async function makeTempDir(prefix = 'qms-test-') {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/**
 * Constructs an authentic binary MongoDB `mongodump --archive --gzip` file:
 * 4-byte Magic (0x8199e26d LE) + Prelude (Header BSON + CollectionMetadata BSONs + 0xffffffff)
 * + payload marker + 0xffffffff EOF.
 */
function buildAuthenticMongoArchiveBuffer({ db = 'qualiflow', collections = ['users', 'tasks', 'ncrs'] } = {}) {
  const chunks = [MONGO_ARCHIVE_MAGIC_LE];

  const headerBson = Buffer.from(
    BSON.serialize({
      version: '0.1',
      concurrent_collections: 4,
    })
  );
  chunks.push(headerBson);

  for (const colName of collections) {
    const metaBson = Buffer.from(
      BSON.serialize({
        db,
        collection: colName,
        type: 'collection',
        size: 128,
        metadata: JSON.stringify({
          indexes: [{ v: 2, key: { _id: 1 }, name: '_id_' }],
        }),
      })
    );
    chunks.push(metaBson);
  }

  // Prelude terminator (int32 -1)
  const term = Buffer.alloc(4);
  term.writeInt32LE(-1, 0);
  chunks.push(term);

  // Sample collection document chunk + terminator
  const doc = Buffer.from(BSON.serialize({ _id: 'sample-doc-1', ok: true }));
  chunks.push(doc);
  chunks.push(term);

  return zlib.gzipSync(Buffer.concat(chunks));
}

function createFakeDriveClient({ md5Override = null } = {}) {
  const folders = new Map();
  const files = new Map();
  let seq = 1;

  return {
    _folders: folders,
    _files: files,
    files: {
      list: async ({ q = '' }) => {
        if (q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
          const nameMatch = q.match(/name = '([^']+)'/);
          const parentMatch = q.match(/'([^']+)' in parents/);
          const targetName = nameMatch?.[1] || '';
          const parentId = parentMatch?.[1] || 'root';
          const found = Array.from(folders.values()).filter(
            (f) => f.name === targetName && f.parentId === parentId
          );
          return { data: { files: found } };
        }
        const nameMatch = q.match(/name = '([^']+)'/);
        const parentMatch = q.match(/'([^']+)' in parents/);
        const targetName = nameMatch?.[1] || '';
        const parentId = parentMatch?.[1] || '';
        const found = Array.from(files.values()).filter(
          (f) => f.name === targetName && f.parentId === parentId && !f.trashed
        );
        return { data: { files: found } };
      },
      create: async ({ requestBody, media }) => {
        const id = `drive-id-${seq++}`;
        if (requestBody.mimeType === 'application/vnd.google-apps.folder') {
          const rec = {
            id,
            name: requestBody.name,
            parentId: requestBody.parents?.[0] || 'root',
            webViewLink: `https://drive.google.com/drive/folders/${id}`,
            trashed: false,
          };
          folders.set(id, rec);
          return { data: rec };
        }
        // Drain stream and compute actual MD5 + size
        const chunks = [];
        for await (const c of media.body) chunks.push(c);
        const buf = Buffer.concat(chunks);
        const md5 = md5Override || crypto.createHash('md5').update(buf).digest('hex');
        const rec = {
          id,
          name: requestBody.name,
          parentId: requestBody.parents?.[0] || 'root',
          webViewLink: `https://drive.google.com/file/d/${id}/view`,
          size: String(buf.length),
          md5Checksum: md5,
          content: buf,
          trashed: false,
        };
        files.set(id, rec);
        return { data: rec };
      },
      get: async ({ fileId, alt }) => {
        const file = files.get(fileId);
        if (!file) throw new Error(`File ${fileId} not found`);
        if (alt === 'media') {
          const { Readable } = await import('node:stream');
          return { data: Readable.from(file.content) };
        }
        return { data: file };
      },
    },
  };
}

async function startTestServer() {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

afterEach(async () => {
  await setMaintenanceMode({ enabled: false }).catch(() => {});
  await releaseOperationLock({ force: true }).catch(() => {});
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('1. Automated Backup Scheduling & IST Naming', () => {
  it('computes daily 11:55 PM IST schedule deterministically regardless of host timezone', () => {
    // 2026-12-31 20:00:00 IST = 14:30:00 UTC (before 23:55 IST)
    const beforeTrigger = new Date('2026-12-31T14:30:00.000Z');
    const nextBefore = computeNextBackupScheduleIST(beforeTrigger, '23:55');
    assert.equal(nextBefore.toISOString(), '2026-12-31T18:25:00.000Z');

    // 2026-12-31 23:56:00 IST = 18:26:00 UTC (after 23:55 IST -> rolls to next day)
    const afterTrigger = new Date('2026-12-31T18:26:00.000Z');
    const nextAfter = computeNextBackupScheduleIST(afterTrigger, '23:55');
    assert.equal(nextAfter.toISOString(), '2027-01-01T18:25:00.000Z');
  });

  it('formats backup filenames & Drive folder parts cleanly in IST', () => {
    // 2026-12-31 18:25:00 UTC == 2026-12-31 23:55:00 IST
    const utcMoment = new Date('2026-12-31T18:25:00.000Z');
    const parts = formatBackupTimestampIST(utcMoment);
    assert.equal(parts.year, '2026');
    assert.equal(parts.monthName, 'December');
    assert.equal(parts.ddMmYyyy, '31-12-2026');
    assert.equal(parts.backupFilename, 'QMS_Backup_31-12-2026_23-55.gz');
    assert.equal(parts.preRestoreFilename, 'QMS_PreRestore_31-12-2026_23-55.gz');
  });

  it('verifies GitHub Actions workflow runs at 25 18 * * * UTC independently of Render', async () => {
    const wfPath = path.resolve(process.cwd(), '../.github/workflows/daily-db-backup.yml');
    const yml = await fsp.readFile(wfPath, 'utf8');
    assert.match(yml, /cron:\s*['"]25 18 \* \* \*['"]/);
    assert.match(yml, /run-backup\.mjs/);
    assert.doesNotMatch(yml, /RENDER_API_URL/);
  });
});

describe('2. Google Drive Folder Creation, Upload Verification & Duplicate Prevention', () => {
  it('builds QMS Database Backups/Year/Month/Date hierarchy and prevents duplicate uploads', async () => {
    const dir = await makeTempDir();
    const archivePath = path.join(dir, 'QMS_Backup_31-12-2026_23-55.gz');
    const gz = buildAuthenticMongoArchiveBuffer();
    await fsp.writeFile(archivePath, gz);
    const md5 = crypto.createHash('md5').update(gz).digest('hex');

    const fakeDrive = createFakeDriveClient();
    const folderRes = await ensureDateFolderHierarchy({
      drive: fakeDrive,
      rootFolderName: 'QMS Database Backups',
      reportDate: '2026-12-31',
    });

    assert.equal(folderRes.rootFolder.name, 'QMS Database Backups');
    assert.equal(folderRes.yearFolder.name, '2026');
    assert.equal(folderRes.monthFolder.name, 'December');
    assert.equal(folderRes.dateFolder.name, '31-12-2026');

    const firstUpload = await uploadBackupStreamToDrive({
      drive: fakeDrive,
      folderId: folderRes.folderId,
      fileName: 'QMS_Backup_31-12-2026_23-55.gz',
      filePath: archivePath,
      expectedMd5: md5,
      skipIfDuplicate: true,
    });
    assert.equal(firstUpload.verified, true);
    assert.equal(firstUpload.duplicatePrevented, false);
    assert.equal(fakeDrive._files.size, 1);

    const secondUpload = await uploadBackupStreamToDrive({
      drive: fakeDrive,
      folderId: folderRes.folderId,
      fileName: 'QMS_Backup_31-12-2026_23-55.gz',
      filePath: archivePath,
      expectedMd5: md5,
      skipIfDuplicate: true,
    });
    assert.equal(secondUpload.duplicatePrevented, true);
    assert.equal(secondUpload.driveFileId, firstUpload.driveFileId);
    assert.equal(fakeDrive._files.size, 1);
  });

  it('rejects upload when Google Drive MD5 verification mismatches', async () => {
    const dir = await makeTempDir();
    const archivePath = path.join(dir, 'corrupt-upload.gz');
    await fsp.writeFile(archivePath, buildAuthenticMongoArchiveBuffer());

    const fakeDrive = createFakeDriveClient({ md5Override: '00000000000000000000000000000000' });
    await assert.rejects(
      uploadBackupStreamToDrive({
        drive: fakeDrive,
        folderId: 'folder-1',
        fileName: 'corrupt-upload.gz',
        filePath: archivePath,
        expectedMd5: 'ffffffffffffffffffffffffffffffff',
        skipIfDuplicate: true,
      }),
      /MD5 mismatch/
    );
  });
});

describe('3. Backup Integrity & QMS Namespace Validation', () => {
  it('validates authentic MongoDB BSON archive streams and detects corruption or foreign DBs', async () => {
    const dir = await makeTempDir();
    const validPath = path.join(dir, 'valid.gz');
    await fsp.writeFile(validPath, buildAuthenticMongoArchiveBuffer({
      db: 'qualiflow',
      collections: ['users', 'tasks', 'ncrs', 'dirs'],
    }));

    const inspection = await inspectMongoArchive(validPath);
    assert.equal(inspection.valid, true);
    assert.deepEqual(inspection.databases, ['qualiflow']);
    assert.equal(inspection.collectionsCount, 4);
    assert.equal(inspection.indexesCount, 4);

    const compat = validateQmsArchiveCompatibility(inspection, {
      expectedDatabaseName: 'qualiflow',
    });
    assert.equal(compat.compatible, true);

    // Truncated / corrupted gzip file fails integrity check
    const badPath = path.join(dir, 'corrupt.gz');
    const fullBytes = await fsp.readFile(validPath);
    await fsp.writeFile(badPath, fullBytes.subarray(0, fullBytes.length - 10));
    await assert.rejects(inspectMongoArchive(badPath), /Archive integrity check failed/);

    // Foreign non-QMS database rejected
    const foreignPath = path.join(dir, 'foreign.gz');
    await fsp.writeFile(
      foreignPath,
      buildAuthenticMongoArchiveBuffer({ db: 'unrelated_app', collections: ['invoices', 'carts'] })
    );
    const foreignInspect = await inspectMongoArchive(foreignPath);
    assert.throws(
      () => validateQmsArchiveCompatibility(foreignInspect, { expectedDatabaseName: 'qualiflow' }),
      /expected QMS database collections/
    );
  });

  it('parses & rewrites MongoDB database URIs cleanly and redacts credentials everywhere', () => {
    const rawUri = 'mongodb+srv://adminUser:SuperSecret99@cluster0.test.mongodb.net/qualiflow?retryWrites=true&w=majority';
    assert.equal(parseMongoDatabaseName(rawUri), 'qualiflow');
    const stagingUri = buildMongoUriForDatabase(rawUri, 'qualiflow_staging');
    assert.equal(
      stagingUri,
      'mongodb+srv://adminUser:SuperSecret99@cluster0.test.mongodb.net/qualiflow_staging?retryWrites=true&w=majority'
    );
    assert.equal(
      stripDatabaseFromMongoUri(rawUri),
      'mongodb+srv://adminUser:SuperSecret99@cluster0.test.mongodb.net/?retryWrites=true&w=majority'
    );

    const redacted = redactMongoUri(`Error connecting to ${rawUri} during restore`);
    assert.ok(!redacted.includes('SuperSecret99'));
    assert.ok(redacted.includes('***:***@'));

    const sanitized = sanitizeAuditDetails({
      mongoUri: rawUri,
      refreshToken: 'ya29.secretToken',
      nested: { note: `Using ${rawUri}` },
    });
    assert.equal(sanitized.mongoUri, '[REDACTED]');
    assert.equal(sanitized.refreshToken, '[REDACTED]');
    assert.ok(!sanitized.nested.note.includes('SuperSecret99'));
  });
});

describe('4. Complete Backup, Restoration, Obsolete Collection Removal & Failure Recovery', () => {
  it('creates a manual backup via injected mongodump & Drive client cleanly', async () => {
    const fakeDrive = createFakeDriveClient();
    const res = await createDatabaseBackup({
      backupType: 'manual',
      triggerSource: 'admin_ui',
      initiatedBy: 'admin@ikin.test',
      deps: {
        getMongoUri: () => 'mongodb://127.0.0.1:27017/qualiflow',
        getAuthorizedDriveClientForBackup: async () => ({ drive: fakeDrive }),
        runMongodumpArchive: async ({ outputPath }) => {
          await fsp.writeFile(outputPath, buildAuthenticMongoArchiveBuffer());
          return { outputPath, logs: 'dumped 3 collections' };
        },
      },
    });

    assert.equal(res.skippedDuplicate, false);
    assert.equal(res.backup.uploadVerified, true);
    assert.ok(res.backup.driveFileId);
    assert.ok(res.backup.driveWebViewLink.includes(res.backup.driveFileId));
    assert.equal(res.backup.collectionsCount, 3);
  });

  it('executes 10-stage restore, drops obsolete collections, and creates pre-restore Drive snapshot', async () => {
    const dir = await makeTempDir();
    const selectedPath = path.join(dir, 'QMS_Backup_01-12-2026_23-55.gz');
    const selectedArchive = buildAuthenticMongoArchiveBuffer({
      db: 'qualiflow',
      collections: ['users', 'tasks', 'ncrs'],
    });
    await fsp.writeFile(selectedPath, selectedArchive);

    const fakeDrive = createFakeDriveClient();
    let liveCollections = new Set(['users', 'tasks', 'ncrs', 'obsolete_collection_xyz', 'temp_junk_col']);
    let stagingDbChecked = false;
    let restoreCallCount = 0;

    const fakeDbAdapter = async (uri, dbName, fn) => {
      if (dbName.includes('_restore_tmp_')) {
        stagingDbChecked = true;
        return fn({ dropDatabase: async () => {} });
      }
      return fn({
        listCollections: () => ({
          toArray: async () => Array.from(liveCollections).map((name) => ({ name })),
        }),
        dropCollection: async (name) => {
          liveCollections.delete(name);
        },
      });
    };

    const result = await runDatabaseRestore({
      backupId: 'BKP-HIST-001',
      confirmPhrase: 'RESTORE',
      targetMode: 'production',
      actor: { id: 'admin-1', email: 'admin@ikin.test', name: 'Admin', role: 'Administration' },
      deps: {
        selectedBackup: {
          backupId: 'BKP-HIST-001',
          filename: 'QMS_Backup_01-12-2026_23-55.gz',
          timestamp: new Date('2026-12-01T18:25:00.000Z'),
          driveFileId: 'drive-src-1',
        },
        localSourceArchivePath: selectedPath,
        getProdUri: () => 'mongodb://127.0.0.1:27017/qualiflow',
        getStagingTarget: () => ({ uri: 'mongodb://127.0.0.1:27017/qualiflow_staging', databaseName: 'qualiflow_staging' }),
        getAuthorizedDriveClientForBackup: async () => ({ drive: fakeDrive }),
        withDirectMongoDb: fakeDbAdapter,
        backupDeps: {
          getMongoUri: () => 'mongodb://127.0.0.1:27017/qualiflow',
          getAuthorizedDriveClientForBackup: async () => ({ drive: fakeDrive }),
          runMongodumpArchive: async ({ outputPath }) => {
            await fsp.writeFile(outputPath, buildAuthenticMongoArchiveBuffer());
            return { outputPath, logs: 'pre-restore ok' };
          },
        },
        runMongorestoreArchive: async ({ targetDatabase }) => {
          restoreCallCount += 1;
          if (targetDatabase === 'qualiflow') {
            liveCollections = new Set([...liveCollections, 'users', 'tasks', 'ncrs']);
          }
          return { logs: `restored ${targetDatabase}` };
        },
        verifyTargetDatabase: async ({ expectedCollectionNames }) => ({
          restoredCollections: expectedCollectionNames.map((n) => ({ name: n, documents: 5, indexes: 1 })),
          integrityCheck: { passed: true, databaseConnected: true, collectionsCount: expectedCollectionNames.length, details: 'ok' },
        }),
      },
    });

    assert.equal(result.restorationStatus, 'completed');
    assert.equal(result.progressPercent, 100);
    assert.equal(stagingDbChecked, true);
    assert.equal(restoreCallCount, 2); // temp pre-flight + production restore
    assert.ok(result.preRestoreBackupRef.driveFileId);
    assert.deepEqual(
      result.droppedObsoleteCollections.sort(),
      ['obsolete_collection_xyz', 'temp_junk_col']
    );
    assert.equal(liveCollections.has('obsolete_collection_xyz'), false);
    assert.equal(liveCollections.has('temp_junk_col'), false);
    assert.equal(liveCollections.has('users'), true);
  });

  it('triggers automatic rollback from pre-restore backup and never reports success when restore verification fails', async () => {
    const dir = await makeTempDir();
    const selectedPath = path.join(dir, 'selected.gz');
    await fsp.writeFile(selectedPath, buildAuthenticMongoArchiveBuffer());

    const fakeDrive = createFakeDriveClient();
    const restoredTargets = [];

    await assert.rejects(
      runDatabaseRestore({
        backupId: 'BKP-HIST-FAIL',
        confirmPhrase: 'RESTORE',
        targetMode: 'production',
        actor: { id: 'admin-1', email: 'admin@ikin.test', role: 'Administration' },
        deps: {
          selectedBackup: {
            backupId: 'BKP-HIST-FAIL',
            filename: 'QMS_Backup_FAIL.gz',
            timestamp: new Date(),
            driveFileId: 'drive-src-fail',
          },
          localSourceArchivePath: selectedPath,
          enableTempDbPreflight: false,
          getProdUri: () => 'mongodb://127.0.0.1:27017/qualiflow',
          getStagingTarget: () => ({ uri: 'mongodb://127.0.0.1:27017/qualiflow_staging', databaseName: 'qualiflow_staging' }),
          getAuthorizedDriveClientForBackup: async () => ({ drive: fakeDrive }),
          withDirectMongoDb: async (_u, _d, fn) =>
            fn({ listCollections: () => ({ toArray: async () => [] }), dropCollection: async () => {} }),
          backupDeps: {
            getMongoUri: () => 'mongodb://127.0.0.1:27017/qualiflow',
            getAuthorizedDriveClientForBackup: async () => ({ drive: fakeDrive }),
            runMongodumpArchive: async ({ outputPath }) => {
              await fsp.writeFile(outputPath, buildAuthenticMongoArchiveBuffer());
              return { outputPath, logs: 'pre-restore dump ok' };
            },
          },
          runMongorestoreArchive: async ({ archivePath, targetDatabase }) => {
            restoredTargets.push({ archive: path.basename(archivePath), targetDatabase });
            return { logs: 'ok' };
          },
          verifyTargetDatabase: async () => {
            throw new Error('Critical QMS verification failed intentionally');
          },
        },
      }),
      /Critical QMS verification failed intentionally/
    );

    // Must have executed 2 mongorestore calls: 1) failed selected restore, 2) rollback using pre-restore backup!
    assert.equal(restoredTargets.length, 2);
    assert.ok(restoredTargets[1].archive.startsWith('QMS_PreRestore_'));
  });
});

describe('5. Security Permissions, Confirmation Phrase, Concurrent Locks & Maintenance Mode', () => {
  it('blocks non-Admin roles with 403 and enforces RESTORE confirmation & maintenance 503', async () => {
    const server = await startTestServer();
    try {
      const qcManagerToken = signAuthToken({
        id: 'mgr-1',
        email: 'manager@ikin.test',
        name: 'QC Manager',
        role: 'QC Manager',
      });
      const adminToken = signAuthToken({
        id: 'adm-1',
        email: 'admin@ikin.test',
        name: 'Admin',
        role: 'Administration',
      });

      // 1) Unauthorized access check (QC Manager must get 403)
      const unauthRes = await fetch(`${server.baseUrl}/api/backups/overview`, {
        headers: { Authorization: `Bearer ${qcManagerToken}` },
      });
      assert.equal(unauthRes.status, 403);

      // 1b) Unauthorized access check on restore endpoint
      const unauthRestore = await fetch(`${server.baseUrl}/api/backups/restore`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${qcManagerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ backupId: 'BKP-1', confirmPhrase: 'RESTORE' }),
      });
      assert.equal(unauthRestore.status, 403);

      // 1c) RESTORE phrase confirmation check inside restore service
      await assert.rejects(
        runDatabaseRestore({
          backupId: 'BKP-1',
          confirmPhrase: 'wrong',
          targetMode: 'staging',
          actor: { id: 'adm-1', email: 'admin@ikin.test', role: 'Administration' },
        }),
        (err) => err.status === 400 && /RESTORE/.test(err.message)
      );

      // 1d) Staging test restore preserves production & does not trigger maintenance mode
      const dir = await makeTempDir();
      const stageArchive = path.join(dir, 'stage.gz');
      await fsp.writeFile(stageArchive, buildAuthenticMongoArchiveBuffer());
      let stageRestoredDb = '';
      const stagingRes = await runDatabaseRestore({
        backupId: 'BKP-STAGE-1',
        confirmPhrase: 'RESTORE',
        targetMode: 'staging',
        actor: { id: 'adm-1', email: 'admin@ikin.test', role: 'Administration' },
        deps: {
          skipPreRestoreOnStaging: true,
          selectedBackup: {
            backupId: 'BKP-STAGE-1',
            filename: 'QMS_Backup_Stage.gz',
            timestamp: new Date(),
            driveFileId: 'drive-stg-1',
          },
          localSourceArchivePath: stageArchive,
          getProdUri: () => 'mongodb://127.0.0.1:27017/qualiflow',
          getStagingTarget: () => ({ uri: 'mongodb://127.0.0.1:27017/qualiflow_staging', databaseName: 'qualiflow_staging' }),
          withDirectMongoDb: async (_u, _d, fn) =>
            fn({ listCollections: () => ({ toArray: async () => [] }), dropCollection: async () => {} }),
          runMongorestoreArchive: async ({ targetDatabase }) => {
            stageRestoredDb = targetDatabase;
            return { logs: 'ok' };
          },
          verifyTargetDatabase: async ({ expectedCollectionNames }) => ({
            restoredCollections: expectedCollectionNames.map((n) => ({ name: n, documents: 3, indexes: 1 })),
            integrityCheck: { passed: true, databaseConnected: true, collectionsCount: 3, details: 'ok' },
          }),
        },
      });
      assert.equal(stagingRes.restorationStatus, 'completed');
      assert.equal(stageRestoredDb, 'qualiflow_staging');

      // 2) Concurrent operation lock check
      await acquireOperationLock({
        operationType: 'backup',
        operationId: 'BKP-LOCK-TEST',
        initiatedBy: 'test-runner',
      });
      await assert.rejects(
        acquireOperationLock({
          operationType: 'restore',
          operationId: 'RST-LOCK-TEST',
          initiatedBy: 'test-runner',
        }),
        (err) => err.status === 409 && err.code === 'CONCURRENT_OPERATION_LOCKED'
      );
      await releaseOperationLock({ force: true });

      // 3) Maintenance mode blocks app writes with 503 while allowing reads & emergency rollback routes
      await setMaintenanceMode({ enabled: true, reason: 'Testing maintenance', restoreId: 'RST-1' });
      const blockedWrite = await fetch(`${server.baseUrl}/api/tasks`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Blocked task' }),
      });
      assert.equal(blockedWrite.status, 503);
      const blockedJson = await blockedWrite.json();
      assert.equal(blockedJson.maintenanceMode, true);

      // Verify middleware allows rollback route during maintenance directly
      let passed = false;
      enforceMaintenanceMode(
        { method: 'POST', originalUrl: '/api/backups/restore/RST-1/rollback' },
        { status: () => ({ json: () => {} }) },
        () => {
          passed = true;
        }
      );
      assert.equal(passed, true);
    } finally {
      await server.close();
    }
  });
});
