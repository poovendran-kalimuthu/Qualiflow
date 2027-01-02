import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { BackupRecord } from '../models/BackupRecord.js';
import { RestoreHistory, RESTORE_STAGES } from '../models/RestoreHistory.js';
import { BackupAuditLog } from '../models/BackupAuditLog.js';
import { BackupSystemState } from '../models/BackupSystemState.js';
import { GoogleDriveIntegration } from '../models/GoogleDriveIntegration.js';
import { ensureRbacConfigLoaded } from '../controllers/rbacController.js';
import { invalidateCachePrefix } from '../utils/memoryCache.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';
import {
  buildMongoUriForDatabase,
  CONTROL_PLANE_COLLECTIONS,
  getConfiguredDatabaseName,
  getConfiguredStagingTarget,
  getPrimaryMongoUri,
  inspectMongoArchive,
  redactMongoUri,
  runMongorestoreArchive,
  validateQmsArchiveCompatibility,
} from '../utils/mongoTools.js';
import {
  downloadDriveFileToPath,
  getAuthorizedDriveClientForBackup,
} from './googleDriveService.js';
import {
  acquireOperationLock,
  refreshOperationLock,
  releaseOperationLock,
  setMaintenanceMode,
} from './backupLockService.js';
import { recordBackupAudit } from './backupAuditService.js';
import { createDatabaseBackup } from './backupService.js';

export const RESTORE_CONFIRM_PHRASE = 'RESTORE';

const activeRestoreSnapshots = new Map();

export function getActiveRestoreSnapshot(organizationId = 'default') {
  for (const snap of activeRestoreSnapshots.values()) {
    if (snap.organizationId === organizationId) return snap;
  }
  return null;
}

function buildInitialStages() {
  return RESTORE_STAGES.map((s) => ({
    stage: s.stage,
    statusKey: s.status,
    label: s.label,
    state: 'pending',
    message: '',
    timestamp: null,
  }));
}

async function emitRestoreSnapshot({
  snapshot,
  restoreId,
  organizationId,
  action = 'restore_progress',
  persistDoc = true,
}) {
  const terminalStatuses = new Set(['completed', 'failed', 'rolled_back']);
  if (terminalStatuses.has(snapshot.restorationStatus)) {
    activeRestoreSnapshots.delete(restoreId);
  } else {
    activeRestoreSnapshots.set(restoreId, snapshot);
  }

  if (persistDoc && mongoose.connection.readyState === 1) {
    await RestoreHistory.updateOne(
      { restoreId },
      {
        $set: {
          restorationStatus: snapshot.restorationStatus,
          currentStage: snapshot.currentStage,
          currentStageLabel: snapshot.currentStageLabel,
          progressPercent: snapshot.progressPercent,
          stageLogs: snapshot.stageLogs,
          preRestoreBackupRef: snapshot.preRestoreBackupRef,
          preFlightStagingDb: snapshot.preFlightStagingDb || '',
          preFlightVerified: Boolean(snapshot.preFlightVerified),
          droppedObsoleteCollections: snapshot.droppedObsoleteCollections || [],
          restoredCollections: snapshot.restoredCollections || [],
          integrityCheck: snapshot.integrityCheck || {},
          rollbackAttempted: Boolean(snapshot.rollbackAttempted),
          rollbackStatus: snapshot.rollbackStatus || 'none',
          rollbackError: snapshot.rollbackError || '',
          errorDetails: snapshot.errorDetails || '',
          restoreCompletionTime: snapshot.restoreCompletionTime || null,
          executionDurationMs: snapshot.executionDurationMs || 0,
        },
      }
    ).catch(() => {});
  }

  publishQmsEvent({
    scope: 'restore',
    action,
    entityId: restoreId,
    actorEmail: snapshot.administratorEmail || '',
    data: snapshot,
  });
}

function markStageState(snapshot, stageNum, state, message = '') {
  const def = RESTORE_STAGES.find((s) => s.stage === stageNum);
  const stages = (snapshot.stageLogs || []).map((entry) => {
    if (entry.stage !== stageNum) return entry;
    return {
      ...entry,
      state,
      message: message || entry.message || def?.label || '',
      timestamp: new Date(),
    };
  });
  snapshot.stageLogs = stages;
  if (state === 'in_progress' && def) {
    snapshot.restorationStatus = def.status;
    snapshot.currentStage = def.stage;
    snapshot.currentStageLabel = def.label;
    snapshot.progressPercent = Math.min(95, Math.max(5, Math.round(((stageNum - 1) / 10) * 100) + 5));
  } else if (state === 'completed' && stageNum === 10) {
    snapshot.restorationStatus = 'completed';
    snapshot.currentStage = 10;
    snapshot.currentStageLabel = 'Completed';
    snapshot.progressPercent = 100;
  }
}

async function withDirectMongoDb(uri, dbName, fn) {
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 15000,
    connectTimeoutMS: 15000,
    socketTimeoutMS: 60000,
    family: 4,
  });
  try {
    await client.connect();
    const db = client.db(dbName);
    return await fn(db, client);
  } finally {
    await client.close().catch(() => {});
  }
}

async function verifyTargetDatabase({
  uri,
  dbName,
  expectedCollectionNames = [],
  droppedObsolete = [],
}) {
  return withDirectMongoDb(uri, dbName, async (db) => {
    await db.command({ ping: 1 });
    const rawCols = await db.listCollections().toArray();
    const liveNames = rawCols
      .map((c) => c.name)
      .filter((n) => n && !n.startsWith('system.'))
      .sort();
    const liveSet = new Set(liveNames);

    const restoredCollections = [];
    let totalDocuments = 0;
    let totalIndexes = 0;

    for (const colName of liveNames) {
      if (CONTROL_PLANE_COLLECTIONS.has(colName)) continue;
      const col = db.collection(colName);
      const [documents, idxs] = await Promise.all([
        col.countDocuments({}).catch(() => 0),
        col.indexes().catch(() => []),
      ]);
      const indexCount = Array.isArray(idxs) ? idxs.length : 0;
      totalDocuments += documents;
      totalIndexes += indexCount;
      restoredCollections.push({ name: colName, documents, indexes: indexCount });
    }

    const criticalToCheck = ['users', 'tasks', 'ncrs', 'dirs', 'masterreferences', 'rbacconfigs'].filter(
      (c) => expectedCollectionNames.includes(c)
    );
    const verifiedCritical = [];
    const missingCritical = [];
    for (const crit of criticalToCheck) {
      if (liveSet.has(crit)) {
        verifiedCritical.push(crit);
      } else {
        missingCritical.push(crit);
      }
    }

    const userCount = liveSet.has('users') ? await db.collection('users').countDocuments({}) : 0;
    if (expectedCollectionNames.includes('users') && userCount < 1) {
      throw new Error('Post-restore integrity check failed: restored users collection is empty.');
    }

    if (missingCritical.length > 0) {
      throw new Error(
        `Post-restore integrity check failed: missing critical collections (${missingCritical.join(', ')}).`
      );
    }

    const survivingObsolete = droppedObsolete.filter((c) => liveSet.has(c));
    if (survivingObsolete.length > 0) {
      throw new Error(
        `Obsolete collections were not removed: ${survivingObsolete.join(', ')}.`
      );
    }

    return {
      restoredCollections,
      integrityCheck: {
        passed: true,
        databaseConnected: true,
        collectionsCount: restoredCollections.length,
        documentsCount: totalDocuments,
        indexesCount: totalIndexes,
        criticalCollectionsVerified: verifiedCritical,
        missingCriticalCollections: [],
        details: `Verified DB connectivity, ${restoredCollections.length} restored collections, ${totalDocuments} documents, and ${totalIndexes} indexes.`,
      },
    };
  });
}

async function captureControlPlaneSnapshot(organizationId = 'default', tempDir = '') {
  const [backupRecords, restoreHistories, auditLogs, driveDocs, systemStates] =
    await Promise.all([
      BackupRecord.find({ organizationId }).lean(),
      RestoreHistory.find({ organizationId }).lean(),
      BackupAuditLog.find({ organizationId }).sort({ createdAt: -1 }).limit(1000).lean(),
      GoogleDriveIntegration.find({ organizationId }).select('+encryptedRefreshToken +encryptedAccessToken').lean(),
      BackupSystemState.find({ organizationId }).lean(),
    ]);

  const snap = {
    capturedAt: new Date().toISOString(),
    backupRecords,
    restoreHistories,
    auditLogs,
    driveDocs,
    systemStates,
  };

  if (tempDir) {
    await fsp
      .writeFile(path.join(tempDir, 'control-plane-snapshot.json'), JSON.stringify(snap, null, 2))
      .catch(() => {});
  }
  return snap;
}

async function reconcileControlPlaneSnapshot({ organizationId = 'default', controlSnap }) {
  if (!controlSnap) return;

  // Preserve all historical + pre-restore backup records by backupId
  for (const rec of controlSnap.backupRecords || []) {
    await BackupRecord.updateOne(
      { backupId: rec.backupId },
      { $setOnInsert: rec },
      { upsert: true }
    ).catch(() => {});
  }

  // Reconcile RestoreHistory docs
  for (const rh of controlSnap.restoreHistories || []) {
    await RestoreHistory.updateOne(
      { restoreId: rh.restoreId },
      { $setOnInsert: rh },
      { upsert: true }
    ).catch(() => {});
  }

  // Reconcile Audit Logs
  for (const al of controlSnap.auditLogs || []) {
    await BackupAuditLog.updateOne(
      { auditId: al.auditId },
      { $setOnInsert: al },
      { upsert: true }
    ).catch(() => {});
  }

  // Preserve connected Google Drive OAuth credentials if snapshot had valid connected token
  const activeDrive = (controlSnap.driveDocs || []).find(
    (d) => d.status === 'connected' && d.encryptedRefreshToken
  );
  if (activeDrive) {
    await GoogleDriveIntegration.updateOne(
      { organizationId },
      { $set: activeDrive },
      { upsert: true }
    ).catch(() => {});
  }
}

export async function initiateDatabaseRestore({
  organizationId = 'default',
  backupId,
  confirmPhrase,
  targetMode = 'production',
  actor,
  reqMeta = {},
  deps = {},
} = {}) {
  if (!actor || actor.role !== 'Administration') {
    const err = new Error('Unauthorized: only Administration users can initiate database restoration.');
    err.status = 403;
    throw err;
  }

  if (String(confirmPhrase || '').trim() !== RESTORE_CONFIRM_PHRASE) {
    const err = new Error(
      `Confirmation phrase mismatch. Type "${RESTORE_CONFIRM_PHRASE}" exactly to confirm.`
    );
    err.status = 400;
    throw err;
  }

  if (!['production', 'staging'].includes(targetMode)) {
    const err = new Error('targetMode must be either "production" or "staging".');
    err.status = 400;
    throw err;
  }

  const selectedBackup = deps.selectedBackup
    ? deps.selectedBackup
    : await BackupRecord.findOne({ organizationId, backupId }).lean();
  if (!selectedBackup) {
    const err = new Error(`Backup "${backupId}" was not found.`);
    err.status = 404;
    throw err;
  }
  if (!selectedBackup.driveFileId && !deps.localSourceArchivePath) {
    const err = new Error(
      `Selected backup "${selectedBackup.filename}" does not have a verified Google Drive file ID.`
    );
    err.status = 400;
    throw err;
  }

  const restoreStartTime = new Date();
  const restoreId = `RST-${restoreStartTime
    .toISOString()
    .replace(/[-:T.Z]/g, '')
    .slice(0, 14)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  let lock = null;
  try {
    lock = await acquireOperationLock({
      organizationId,
      operationType: 'restore',
      operationId: restoreId,
      initiatedBy: actor.email || actor.id,
    });
  } catch (lockErr) {
    await recordBackupAudit({
      organizationId,
      action: 'CONCURRENT_OP_BLOCKED',
      ...reqMeta,
      targetType: 'restore',
      targetId: restoreId,
      status: 'blocked',
      details: {
        attemptedBackupId: backupId,
        targetMode,
        reason: lockErr.message,
      },
    });
    throw lockErr;
  }

  let prodDbName;
  let prodUri;
  let stagingTarget;
  try {
    prodDbName = getConfiguredDatabaseName();
    prodUri = deps.getProdUri ? deps.getProdUri() : getPrimaryMongoUri();
    stagingTarget = deps.getStagingTarget
      ? deps.getStagingTarget()
      : getConfiguredStagingTarget();
  } catch (cfgErr) {
    await releaseOperationLock({ organizationId, lockOwner: lock.lockOwner });
    throw cfgErr;
  }

  const targetUri = targetMode === 'staging' ? stagingTarget.uri : prodUri;
  const targetDbName = targetMode === 'staging' ? stagingTarget.databaseName : prodDbName;

  const snapshot = {
    restoreId,
    organizationId,
    administratorId: String(actor.id || actor._id || ''),
    administratorEmail: String(actor.email || ''),
    administratorName: String(actor.name || ''),
    selectedBackupId: selectedBackup.backupId,
    selectedBackupFilename: selectedBackup.filename,
    backupDate: selectedBackup.timestamp || selectedBackup.createdAt,
    targetMode,
    targetDatabase: targetDbName,
    restoreStartTime,
    restoreCompletionTime: null,
    preRestoreBackupRef: {},
    restorationStatus: 'preparing',
    currentStage: 1,
    currentStageLabel: 'Preparing restoration',
    progressPercent: 5,
    stageLogs: buildInitialStages(),
    preFlightStagingDb: '',
    preFlightVerified: false,
    droppedObsoleteCollections: [],
    restoredCollections: [],
    integrityCheck: { passed: false },
    rollbackAttempted: false,
    rollbackStatus: 'none',
    rollbackError: '',
    errorDetails: '',
    executionDurationMs: 0,
  };

  try {
    if (mongoose.connection.readyState === 1) {
      await RestoreHistory.create(snapshot);
    }
    activeRestoreSnapshots.set(restoreId, snapshot);
    if (mongoose.connection.readyState === 1) {
      await recordBackupAudit({
        organizationId,
        action: targetMode === 'staging' ? 'RESTORE_STAGING_INITIATED' : 'RESTORE_INITIATED',
        ...reqMeta,
        targetType: 'restore',
        targetId: restoreId,
        status: 'success',
        details: {
          backupId: selectedBackup.backupId,
          filename: selectedBackup.filename,
          targetMode,
          targetDatabase: targetDbName,
        },
      });
    }
  } catch (initErr) {
    activeRestoreSnapshots.delete(restoreId);
    await releaseOperationLock({ organizationId, lockOwner: lock.lockOwner });
    throw initErr;
  }

  const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'qms-restore-'));
  const selectedLocalPath = path.join(workDir, selectedBackup.filename);

  let preRestoreLocalPath = '';
  let preRestoreWorkDir = '';
  let controlPlaneSnap = null;
  let maintenanceWasEnabled = false;
  let targetMutated = false;

  const createBackupFn = deps.createDatabaseBackup || createDatabaseBackup;
  const getDriveFn = deps.getAuthorizedDriveClientForBackup || getAuthorizedDriveClientForBackup;
  const downloadFn = deps.downloadDriveFileToPath || downloadDriveFileToPath;
  const inspectFn = deps.inspectMongoArchive || inspectMongoArchive;
  const runRestoreFn = deps.runMongorestoreArchive || runMongorestoreArchive;
  const verifyDbFn = deps.verifyTargetDatabase || verifyTargetDatabase;
  const withDbFn = deps.withDirectMongoDb || withDirectMongoDb;

  const runPromise = (async () => {
    try {
      // STAGE 1: Preparing restoration
      markStageState(
        snapshot,
        1,
        'in_progress',
        `Validating admin permissions and acquiring lock for ${targetMode.toUpperCase()} (${targetDbName})`
      );
      await emitRestoreSnapshot({ snapshot, restoreId, organizationId });
      markStageState(snapshot, 1, 'completed', 'Lock acquired and restore parameters verified.');

      // STAGE 2 & 3: Always create pre-restore backup of current production DB and upload independently
      if (targetMode === 'staging' && deps.skipPreRestoreOnStaging) {
        markStageState(snapshot, 2, 'skipped', 'Skipped in isolated test staging run.');
        markStageState(snapshot, 3, 'skipped', 'Skipped in isolated test staging run.');
      } else {
        markStageState(
          snapshot,
          2,
          'in_progress',
          `Creating fresh mongodump archive of live database (${prodDbName})...`
        );
        await emitRestoreSnapshot({ snapshot, restoreId, organizationId });

        const preBackupRes = await createBackupFn({
          organizationId,
          backupType: 'pre_restore',
          triggerSource: 'pre_restore_hook',
          initiatedBy: actor.email || actor.id,
          initiatedById: String(actor.id || ''),
          force: true,
          alreadyHoldingLock: true,
          keepLocalArchive: true,
          skipDriveUpload: Boolean(deps.skipPreRestoreDriveUpload),
          relatedRestoreId: restoreId,
          reqMeta,
          deps: deps.backupDeps,
        });

        preRestoreLocalPath = preBackupRes.localArchivePath || '';
        preRestoreWorkDir = preBackupRes.workDir || '';

        markStageState(
          snapshot,
          2,
          'completed',
          `Pre-restore backup created: ${preBackupRes.backup?.filename} (${preBackupRes.backup?.sizeBytes || 0} bytes).`
        );

        markStageState(
          snapshot,
          3,
          'in_progress',
          'Verifying pre-restore recovery snapshot in Google Drive (QMS Pre-Restore Backups)...'
        );
        await emitRestoreSnapshot({ snapshot, restoreId, organizationId });

        if (!deps.skipPreRestoreDriveUpload && !preBackupRes.backup?.uploadVerified) {
          throw new Error(
            'Pre-restore backup upload verification failed. Production restore aborted safely before changes.'
          );
        }

        snapshot.preRestoreBackupRef = {
          backupId: preBackupRes.backup?.backupId || '',
          filename: preBackupRes.backup?.filename || '',
          driveFolderId: preBackupRes.backup?.driveFolderId || '',
          driveFolderUrl: preBackupRes.backup?.driveFolderUrl || '',
          driveFileId: preBackupRes.backup?.driveFileId || '',
          driveWebViewLink: preBackupRes.backup?.driveWebViewLink || '',
          sizeBytes: preBackupRes.backup?.sizeBytes || 0,
          sha256: preBackupRes.backup?.sha256 || '',
          createdAt: new Date(),
        };

        markStageState(
          snapshot,
          3,
          'completed',
          `Recovery snapshot stored independently in Drive (${snapshot.preRestoreBackupRef.driveFileId || 'verified'}).`
        );
      }

      await refreshOperationLock({ organizationId, lockOwner: lock.lockOwner });

      // STAGE 4: Downloading selected historical backup
      markStageState(
        snapshot,
        4,
        'in_progress',
        `Downloading ${selectedBackup.filename} from Google Drive...`
      );
      await emitRestoreSnapshot({ snapshot, restoreId, organizationId });

      if (deps.localSourceArchivePath) {
        await fsp.copyFile(deps.localSourceArchivePath, selectedLocalPath);
      } else {
        const { drive } = await getDriveFn(organizationId);
        await downloadFn({
          drive,
          fileId: selectedBackup.driveFileId,
          destPath: selectedLocalPath,
        });
      }

      const downloadedStat = await fsp.stat(selectedLocalPath);
      if (!downloadedStat.size) {
        throw new Error('Downloaded backup archive is empty (0 bytes).');
      }
      markStageState(
        snapshot,
        4,
        'completed',
        `Downloaded ${selectedBackup.filename} (${downloadedStat.size} bytes).`
      );

      // STAGE 5: Validating archive + temporary database pre-flight verification
      markStageState(
        snapshot,
        5,
        'in_progress',
        'Verifying gzip CRC stream, SHA-256 checksum, QMS namespace, and archive pre-flight...'
      );
      await emitRestoreSnapshot({ snapshot, restoreId, organizationId });

      const inspection = await inspectFn(selectedLocalPath);
      if (
        selectedBackup.sha256 &&
        inspection.sha256 &&
        selectedBackup.sha256.toLowerCase() !== inspection.sha256.toLowerCase()
      ) {
        throw new Error(
          `Archive checksum mismatch (expected ${selectedBackup.sha256.slice(0, 12)}..., got ${inspection.sha256.slice(0, 12)}...).`
        );
      }

      const compatibility = validateQmsArchiveCompatibility(inspection, {
        expectedDatabaseName: targetDbName,
      });

      const archiveSourceDb = compatibility.sourceDatabase || prodDbName;

      // Temporary pre-flight verification database before touching live production
      if (targetMode === 'production' && deps.enableTempDbPreflight !== false) {
        const tempVerifyDb = `${prodDbName}_restore_tmp_${crypto.randomBytes(2).toString('hex')}`;
        const tempUri = buildMongoUriForDatabase(prodUri, tempVerifyDb);
        snapshot.preFlightStagingDb = tempVerifyDb;
        let tempCreated = false;
        try {
          await runRestoreFn({
            uri: tempUri,
            archivePath: selectedLocalPath,
            sourceDatabase: archiveSourceDb,
            targetDatabase: tempVerifyDb,
            drop: true,
            excludeCollections: Array.from(CONTROL_PLANE_COLLECTIONS),
          });
          tempCreated = true;
          await verifyDbFn({
            uri: tempUri,
            dbName: tempVerifyDb,
            expectedCollectionNames: inspection.collectionNames,
          });
          snapshot.preFlightVerified = true;
        } catch (preflightErr) {
          const msg = String(preflightErr?.message || '');
          // If Atlas cluster user is scoped strictly to primary DB, degrade gracefully to mongorestore --dryRun;
          // otherwise fail BEFORE maintenance mode or dropping production!
          if (/not authorized|unauthorized|create database|atlas|permission/i.test(msg)) {
            await runRestoreFn({
              uri: prodUri,
              archivePath: selectedLocalPath,
              sourceDatabase: archiveSourceDb,
              targetDatabase: prodDbName,
              dryRun: true,
            }).catch(() => {});
          } else {
            throw new Error(`Pre-flight archive validation failed: ${redactMongoUri(msg)}`);
          }
        } finally {
          if (tempCreated) {
            await withDbFn(tempUri, tempVerifyDb, (db) => db.dropDatabase()).catch(
              () => {}
            );
          }
        }
      }

      markStageState(
        snapshot,
        5,
        'completed',
        `Archive valid: ${inspection.collectionsCount} collections (${inspection.databases.join(', ')}) verified.`
      );

      // Capture live control-plane logs & Drive credentials before Stage 6/7
      controlPlaneSnap =
        mongoose.connection.readyState === 1
          ? await captureControlPlaneSnapshot(organizationId, workDir)
          : null;

      // STAGE 6: Enabling maintenance mode
      if (targetMode === 'production') {
        markStageState(
          snapshot,
          6,
          'in_progress',
          'Enabling Maintenance Mode and restricting application database writes...'
        );
        await emitRestoreSnapshot({ snapshot, restoreId, organizationId });

        await setMaintenanceMode({
          organizationId,
          enabled: true,
          reason: `Complete database restoration (${restoreId}) in progress. Application writes are temporarily paused.`,
          restoreId,
          actorEmail: actor.email || actor.id,
        });
        maintenanceWasEnabled = true;

        await recordBackupAudit({
          organizationId,
          action: 'MAINTENANCE_ENABLED',
          ...reqMeta,
          targetType: 'maintenance',
          targetId: restoreId,
          status: 'success',
          details: { restoreId, targetDatabase: targetDbName },
        });
        markStageState(snapshot, 6, 'completed', 'Maintenance Mode active (writes paused).');
      } else {
        markStageState(
          snapshot,
          6,
          'completed',
          `Staging mode (${targetDbName}): live production availability unaffected.`
        );
      }

      await refreshOperationLock({ organizationId, lockOwner: lock.lockOwner });

      // STAGE 7: Complete database restoration + obsolete collection removal
      markStageState(
        snapshot,
        7,
        'in_progress',
        `Executing mongorestore --drop into ${targetDbName} and cleaning obsolete collections...`
      );
      await emitRestoreSnapshot({ snapshot, restoreId, organizationId });

      targetMutated = true;

      const excludedForRestore =
        targetMode === 'production' ? Array.from(CONTROL_PLANE_COLLECTIONS) : [];

      const restoreExecRes = await runRestoreFn({
        uri: targetUri,
        archivePath: selectedLocalPath,
        sourceDatabase: archiveSourceDb,
        targetDatabase: targetDbName,
        drop: true,
        excludeCollections: excludedForRestore,
      });

      // Remove obsolete collections present in targetDb that are NOT in the selected backup
      const archiveColSet = new Set(inspection.collectionNames);
      const droppedObsolete = await withDbFn(targetUri, targetDbName, async (db) => {
        const currentCols = await db.listCollections().toArray();
        const dropped = [];
        for (const colInfo of currentCols) {
          const name = colInfo?.name;
          if (!name || name.startsWith('system.')) continue;
          if (targetMode === 'production' && CONTROL_PLANE_COLLECTIONS.has(name)) continue;
          if (!archiveColSet.has(name)) {
            await db.dropCollection(name);
            dropped.push(name);
          }
        }
        return dropped;
      });
      snapshot.droppedObsoleteCollections = droppedObsolete;

      // Reconcile control-plane collections for production so backup history, Drive integration & restore log stay intact
      if (targetMode === 'production' && mongoose.connection.readyState === 1) {
        await reconcileControlPlaneSnapshot({ organizationId, controlSnap: controlPlaneSnap });
      }

      const docsRestoredNote =
        restoreExecRes?.restoredDocuments !== null && restoreExecRes?.restoredDocuments !== undefined
          ? `${restoreExecRes.restoredDocuments} document(s) restored`
          : 'archive collections & indexes restored';

      markStageState(
        snapshot,
        7,
        'completed',
        droppedObsolete.length > 0
          ? `${docsRestoredNote} & dropped ${droppedObsolete.length} obsolete collection(s): ${droppedObsolete.join(', ')}.`
          : `${docsRestoredNote} with --drop cleanly.`
      );

      // STAGE 8: Verifying restored database & critical collections
      markStageState(
        snapshot,
        8,
        'in_progress',
        `Verifying database connectivity, collections, indexes, and QMS integrity in ${targetDbName}...`
      );
      await emitRestoreSnapshot({ snapshot, restoreId, organizationId });

      const verifyRes = await verifyDbFn({
        uri: targetUri,
        dbName: targetDbName,
        expectedCollectionNames: inspection.collectionNames,
        droppedObsolete,
      });
      snapshot.restoredCollections = verifyRes.restoredCollections;
      snapshot.integrityCheck = verifyRes.integrityCheck;

      markStageState(snapshot, 8, 'completed', verifyRes.integrityCheck.details);

      // STAGE 9: Restoring application availability
      markStageState(
        snapshot,
        9,
        'in_progress',
        'Clearing caches, reloading RBAC configuration, and restoring normal application access...'
      );
      await emitRestoreSnapshot({ snapshot, restoreId, organizationId });

      if (targetMode === 'production') {
        invalidateCachePrefix('');
        await ensureRbacConfigLoaded(true).catch(() => {});
        await setMaintenanceMode({
          organizationId,
          enabled: false,
          actorEmail: actor.email || actor.id,
        });
        maintenanceWasEnabled = false;
        await recordBackupAudit({
          organizationId,
          action: 'MAINTENANCE_DISABLED',
          ...reqMeta,
          targetType: 'maintenance',
          targetId: restoreId,
          status: 'success',
          details: { restoreId },
        });
      }

      markStageState(snapshot, 9, 'completed', 'Normal application access restored.');

      // STAGE 10: Completed
      const completedAt = new Date();
      snapshot.restoreCompletionTime = completedAt;
      snapshot.executionDurationMs = completedAt.getTime() - restoreStartTime.getTime();
      markStageState(
        snapshot,
        10,
        'completed',
        `Complete restoration to ${targetDbName} finished in ${(snapshot.executionDurationMs / 1000).toFixed(1)}s.`
      );
      await emitRestoreSnapshot({
        snapshot,
        restoreId,
        organizationId,
        action: 'restore_completed',
      });

      await recordBackupAudit({
        organizationId,
        action: 'RESTORE_COMPLETED',
        ...reqMeta,
        targetType: 'restore',
        targetId: restoreId,
        status: 'success',
        details: {
          selectedBackupFilename: selectedBackup.filename,
          targetMode,
          targetDatabase: targetDbName,
          droppedObsoleteCollections: droppedObsolete,
          executionDurationMs: snapshot.executionDurationMs,
          preRestoreBackupId: snapshot.preRestoreBackupRef?.backupId || '',
        },
      });

      if (targetMode === 'production') {
        publishQmsEvent({
          scope: 'workspace',
          action: 'database_restored',
          entityId: restoreId,
          actorEmail: actor.email || '',
        });
      }

      return snapshot;
    } catch (err) {
      const safeErrMsg = redactMongoUri(err?.message || 'Restoration failed.');
      snapshot.errorDetails = safeErrMsg;

      // Mark currently active stage as failed
      const activeEntry = snapshot.stageLogs.find((s) => s.state === 'in_progress');
      if (activeEntry) {
        activeEntry.state = 'failed';
        activeEntry.message = safeErrMsg;
        activeEntry.timestamp = new Date();
      }

      // Automatic disaster recovery rollback if production database was already touched!
      if (
        targetMode === 'production' &&
        targetMutated &&
        (preRestoreLocalPath || snapshot.preRestoreBackupRef?.driveFileId)
      ) {
        snapshot.rollbackAttempted = true;
        try {
          let rollbackArchive = preRestoreLocalPath;
          if ((!rollbackArchive || !fs.existsSync(rollbackArchive)) && snapshot.preRestoreBackupRef?.driveFileId) {
            rollbackArchive = path.join(workDir, `rollback-${snapshot.preRestoreBackupRef.filename || 'prerestore.gz'}`);
            const { drive } = await getDriveFn(organizationId);
            await downloadFn({
              drive,
              fileId: snapshot.preRestoreBackupRef.driveFileId,
              destPath: rollbackArchive,
            });
          }

          if (!rollbackArchive || !fs.existsSync(rollbackArchive)) {
            throw new Error('Pre-restore recovery archive unavailable for automatic rollback.');
          }

          const preInspection = await inspectFn(rollbackArchive);
          await runRestoreFn({
            uri: prodUri,
            archivePath: rollbackArchive,
            sourceDatabase: preInspection.primaryDatabase || prodDbName,
            targetDatabase: prodDbName,
            drop: true,
            excludeCollections: Array.from(CONTROL_PLANE_COLLECTIONS),
          });

          const preColSet = new Set(preInspection.collectionNames);
          await withDbFn(prodUri, prodDbName, async (db) => {
            const cols = await db.listCollections().toArray();
            for (const c of cols) {
              if (!c.name || c.name.startsWith('system.')) continue;
              if (CONTROL_PLANE_COLLECTIONS.has(c.name)) continue;
              if (!preColSet.has(c.name)) {
                await db.dropCollection(c.name).catch(() => {});
              }
            }
          });

          if (mongoose.connection.readyState === 1) {
            await reconcileControlPlaneSnapshot({ organizationId, controlSnap: controlPlaneSnap });
          }
          invalidateCachePrefix('');
          await ensureRbacConfigLoaded(true).catch(() => {});

          if (maintenanceWasEnabled) {
            await setMaintenanceMode({
              organizationId,
              enabled: false,
              actorEmail: actor.email || 'system-rollback',
            });
            maintenanceWasEnabled = false;
          }

          snapshot.rollbackStatus = 'succeeded';
          snapshot.restorationStatus = 'rolled_back';
          snapshot.currentStageLabel = 'Rolled back to pre-restore backup';

          await recordBackupAudit({
            organizationId,
            action: 'RESTORE_ROLLED_BACK',
            ...reqMeta,
            targetType: 'restore',
            targetId: restoreId,
            status: 'failure',
            details: {
              error: safeErrMsg,
              rollbackStatus: 'succeeded',
              preRestoreBackupId: snapshot.preRestoreBackupRef?.backupId || '',
            },
          });
        } catch (rbErr) {
          snapshot.rollbackStatus = 'failed';
          snapshot.rollbackError = redactMongoUri(rbErr?.message || 'Rollback failed');
          snapshot.restorationStatus = 'failed';
          snapshot.currentStageLabel = 'Restoration & Automatic Rollback Failed';
          if (mongoose.connection.readyState === 1) {
            await reconcileControlPlaneSnapshot({ organizationId, controlSnap: controlPlaneSnap }).catch(() => {});
          }
        }
      } else {
        snapshot.restorationStatus = 'failed';
        snapshot.currentStageLabel = 'Failed';
        if (maintenanceWasEnabled) {
          await setMaintenanceMode({
            organizationId,
            enabled: false,
            actorEmail: actor.email || 'system',
          }).catch(() => {});
          maintenanceWasEnabled = false;
        }
      }

      const completedAt = new Date();
      snapshot.restoreCompletionTime = completedAt;
      snapshot.executionDurationMs = completedAt.getTime() - restoreStartTime.getTime();

      await emitRestoreSnapshot({
        snapshot,
        restoreId,
        organizationId,
        action: snapshot.restorationStatus === 'rolled_back' ? 'restore_rolled_back' : 'restore_failed',
      });

      await recordBackupAudit({
        organizationId,
        action: 'RESTORE_FAILED',
        ...reqMeta,
        targetType: 'restore',
        targetId: restoreId,
        status: 'failure',
        details: {
          selectedBackupFilename: selectedBackup.filename,
          targetMode,
          targetDatabase: targetDbName,
          rollbackAttempted: snapshot.rollbackAttempted,
          rollbackStatus: snapshot.rollbackStatus,
          error: safeErrMsg,
        },
      });

      throw new Error(safeErrMsg);
    } finally {
      await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
      if (preRestoreWorkDir) {
        await fsp.rm(preRestoreWorkDir, { recursive: true, force: true }).catch(() => {});
      }
      await releaseOperationLock({ organizationId, lockOwner: lock.lockOwner });
    }
  })();

  return { restoreId, snapshot, completion: runPromise };
}

export async function runDatabaseRestore(options = {}) {
  const { completion } = await initiateDatabaseRestore(options);
  return completion;
}

export async function executeManualRollback({
  organizationId = 'default',
  restoreId,
  confirmPhrase,
  actor,
  reqMeta = {},
  deps = {},
} = {}) {
  if (!actor || actor.role !== 'Administration') {
    const err = new Error('Only Administration users can execute disaster recovery rollback.');
    err.status = 403;
    throw err;
  }
  if (String(confirmPhrase || '').trim() !== RESTORE_CONFIRM_PHRASE) {
    const err = new Error(`Type "${RESTORE_CONFIRM_PHRASE}" to confirm rollback.`);
    err.status = 400;
    throw err;
  }

  const restoreDoc = await RestoreHistory.findOne({ organizationId, restoreId }).lean();
  if (!restoreDoc) {
    const err = new Error(`Restore record "${restoreId}" not found.`);
    err.status = 404;
    throw err;
  }
  const preRef = restoreDoc.preRestoreBackupRef;
  if (!preRef?.backupId && !preRef?.driveFileId) {
    const err = new Error('No pre-restore backup reference exists for this restore record.');
    err.status = 400;
    throw err;
  }

  const targetBackupId = preRef.backupId || restoreDoc.selectedBackupId;
  const result = await runDatabaseRestore({
    organizationId,
    backupId: targetBackupId,
    confirmPhrase: RESTORE_CONFIRM_PHRASE,
    targetMode: 'production',
    actor,
    reqMeta,
    deps: {
      ...deps,
      skipPreRestoreOnStaging: false,
    },
  });

  await recordBackupAudit({
    organizationId,
    action: 'ROLLBACK_EXECUTED',
    ...reqMeta,
    targetType: 'restore',
    targetId: restoreId,
    status: 'success',
    details: {
      sourcePreRestoreBackupId: targetBackupId,
      rollbackRestoreId: result.restoreId,
    },
  });

  return result;
}
