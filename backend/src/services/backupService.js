import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { BackupRecord } from '../models/BackupRecord.js';
import { RestoreHistory } from '../models/RestoreHistory.js';
import { GoogleDriveIntegration } from '../models/GoogleDriveIntegration.js';
import { getDBStatus } from '../config/db.js';
import {
  computeFileChecksums,
  getConfiguredDatabaseName,
  getConfiguredStagingTarget,
  getMongoToolsDiagnostics,
  getPrimaryMongoUri,
  inspectMongoArchive,
  redactMongoUri,
  runMongodumpArchive,
} from '../utils/mongoTools.js';
import {
  ensureBackupDateHierarchy,
  getAuthorizedDriveClientForBackup,
  listDriveBackupFiles,
  uploadBackupStreamToDrive,
} from './googleDriveService.js';
import {
  acquireOperationLock,
  getSystemOperationState,
  releaseOperationLock,
} from './backupLockService.js';
import { recordBackupAudit } from './backupAuditService.js';
import { sendAutomationNotification } from './emailNotificationService.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const BACKUP_DRIVE_ROOT_FOLDER =
  process.env.BACKUP_DRIVE_ROOT_FOLDER || 'QMS Database Backups';
export const PRERESTORE_DRIVE_ROOT_FOLDER =
  process.env.BACKUP_DRIVE_PRERESTORE_FOLDER || 'QMS Pre-Restore Backups';

const activeBackupSnapshots = new Map();

export function getActiveBackupSnapshot(organizationId = 'default') {
  for (const snap of activeBackupSnapshots.values()) {
    if (snap.organizationId === organizationId) return snap;
  }
  return null;
}

export function formatBackupTimestampIST(date = new Date()) {
  const dt = date instanceof Date ? date : new Date(date);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(dt);

  const map = {};
  for (const p of parts) map[p.type] = p.value;

  const year = map.year;
  const month = map.month;
  const day = map.day;
  const hour = map.hour === '24' ? '00' : map.hour;
  const minute = map.minute;
  const second = map.second;
  const monthName = MONTH_NAMES[Math.max(0, Number(month) - 1)] || month;
  const ddMmYyyy = `${day}-${month}-${year}`;
  const isoDate = `${year}-${month}-${day}`;
  const hhMm = `${hour}-${minute}`;

  return {
    year,
    month,
    monthName,
    day,
    hour,
    minute,
    second,
    ddMmYyyy,
    isoDate,
    hhMm,
    backupFilename: `QMS_Backup_${ddMmYyyy}_${hhMm}.gz`,
    preRestoreFilename: `QMS_PreRestore_${ddMmYyyy}_${hhMm}.gz`,
  };
}

/**
 * Deterministic 11:55 PM IST next run calculator (Asia/Kolkata = UTC+05:30).
 */
export function computeNextBackupScheduleIST(now = new Date(), executionTimeIst = '23:55') {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map = {};
  for (const p of parts) map[p.type] = p.value;

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const curH = Number(map.hour === '24' ? 0 : map.hour);
  const curM = Number(map.minute);

  const [targetH = 23, targetM = 55] = String(executionTimeIst || '23:55')
    .split(':')
    .map(Number);

  const istOffsetMs = 330 * 60 * 1000;
  let candidateUtc = new Date(
    Date.UTC(year, month - 1, day, targetH, targetM, 0) - istOffsetMs
  );
  if (curH * 60 + curM >= targetH * 60 + targetM) {
    candidateUtc = new Date(candidateUtc.getTime() + 86400000);
  }
  return candidateUtc;
}

export async function collectDatabaseStats(dbInstance = mongoose.connection?.db) {
  if (!dbInstance) {
    return {
      collectionsCount: 0,
      documentsCount: 0,
      indexesCount: 0,
      collectionsIncluded: [],
    };
  }

  const rawCols = await dbInstance.listCollections().toArray();
  const names = rawCols
    .map((c) => c.name)
    .filter((n) => n && !n.startsWith('system.'))
    .sort();

  let documentsCount = 0;
  let indexesCount = 0;

  for (const name of names) {
    try {
      const col = dbInstance.collection(name);
      const [docs, idxs] = await Promise.all([
        col.countDocuments({}).catch(() => 0),
        col.indexes().catch(() => []),
      ]);
      documentsCount += Number(docs || 0);
      indexesCount += Array.isArray(idxs) ? idxs.length : 0;
    } catch {
      // Non-fatal collection stat read
    }
  }

  return {
    collectionsCount: names.length,
    documentsCount,
    indexesCount,
    collectionsIncluded: names,
  };
}

function emitBackupSnapshot(action, snapshot) {
  const isTerminal = ['completed', 'verified', 'failed'].includes(snapshot.status);
  if (isTerminal) {
    activeBackupSnapshots.delete(snapshot.backupId);
  } else {
    activeBackupSnapshots.set(snapshot.backupId, snapshot);
  }
  publishQmsEvent({
    scope: 'backup',
    action,
    entityId: snapshot.backupId,
    actorEmail: snapshot.initiatedBy || '',
    data: snapshot,
  });
}

export async function createDatabaseBackup({
  organizationId = 'default',
  backupType = 'manual',
  triggerSource = 'admin_ui',
  initiatedBy = 'system',
  initiatedById = '',
  force = false,
  skipDriveUpload = false,
  keepLocalArchive = false,
  alreadyHoldingLock = false,
  relatedRestoreId = '',
  reqMeta = {},
  deps = {},
} = {}) {
  const startedAt = new Date();
  const tsParts = formatBackupTimestampIST(startedAt);
  const dbConnected = getDBStatus() === 'connected';

  // Prevent duplicate automatic scheduled runs on the same IST date unless force=true
  if (backupType === 'scheduled' && !force && dbConnected) {
    const existingScheduled = await BackupRecord.findOne({
      organizationId,
      backupType: 'scheduled',
      isoDate: tsParts.isoDate,
      status: { $in: ['completed', 'verified'] },
      uploadVerified: true,
    })
      .sort({ timestamp: -1 })
      .lean();

    if (existingScheduled) {
      await recordBackupAudit({
        organizationId,
        action: 'BACKUP_DUPLICATE_SKIPPED',
        actorId: initiatedById || reqMeta.actorId || '',
        actorEmail: initiatedBy || reqMeta.actorEmail || 'scheduler',
        actorRole: reqMeta.actorRole || '',
        ipAddress: reqMeta.ipAddress || '',
        userAgent: reqMeta.userAgent || '',
        targetType: 'backup',
        targetId: existingScheduled.backupId,
        status: 'blocked',
        details: {
          reason: `Scheduled backup already verified for ${tsParts.isoDate}`,
          existingFilename: existingScheduled.filename,
        },
      });
      return {
        skippedDuplicate: true,
        duplicatePrevented: true,
        backup: existingScheduled,
      };
    }
  }

  const prefix = backupType === 'pre_restore' ? 'PRE' : 'BKP';
  const backupId = `${prefix}-${tsParts.isoDate.replace(/-/g, '')}-${tsParts.hhMm.replace('-', '')}-${crypto
    .randomBytes(2)
    .toString('hex')
    .toUpperCase()}`;

  const baseFilename =
    backupType === 'pre_restore' ? tsParts.preRestoreFilename : tsParts.backupFilename;
  let resolvedFilename = baseFilename;

  if (dbConnected) {
    const sameNameExists = await BackupRecord.exists({ organizationId, filename: baseFilename });
    if (sameNameExists) {
      resolvedFilename = baseFilename.replace(/\.gz$/i, `_${tsParts.second}.gz`);
    }
  }

  let lock = null;
  if (!alreadyHoldingLock) {
    try {
      lock = await acquireOperationLock({
        organizationId,
        operationType: 'backup',
        operationId: backupId,
        initiatedBy,
      });
    } catch (lockErr) {
      if (dbConnected) {
        await recordBackupAudit({
          organizationId,
          action: 'CONCURRENT_OP_BLOCKED',
          actorId: initiatedById || reqMeta.actorId || '',
          actorEmail: initiatedBy || reqMeta.actorEmail || '',
          actorRole: reqMeta.actorRole || '',
          ipAddress: reqMeta.ipAddress || '',
          targetType: 'backup',
          targetId: backupId,
          status: 'blocked',
          details: { attemptedOperation: 'backup', reason: lockErr.message },
        });
      }
      throw lockErr;
    }
  }

  const databaseName = getConfiguredDatabaseName();
  const rootFolderName =
    backupType === 'pre_restore' ? PRERESTORE_DRIVE_ROOT_FOLDER : BACKUP_DRIVE_ROOT_FOLDER;

  let workDir = '';
  let localArchivePath = '';

  const runDumpFn = deps.runMongodumpArchive || runMongodumpArchive;
  const inspectFn = deps.inspectMongoArchive || inspectMongoArchive;
  const getDriveFn = deps.getAuthorizedDriveClientForBackup || getAuthorizedDriveClientForBackup;
  const ensureHierarchyFn = deps.ensureBackupDateHierarchy || ensureBackupDateHierarchy;
  const uploadFn = deps.uploadBackupStreamToDrive || uploadBackupStreamToDrive;

  const snapshot = {
    backupId,
    organizationId,
    backupType,
    filename: resolvedFilename,
    status: 'running',
    phase: 'Generating MongoDB dump archive (.gz)...',
    startedAt: startedAt.toISOString(),
    initiatedBy,
  };

  try {
    workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'qms-backup-'));
    localArchivePath = path.join(workDir, resolvedFilename);

    if (dbConnected) {
      await BackupRecord.create({
        backupId,
        organizationId,
        backupType,
        databaseName,
        filename: resolvedFilename,
        backupDateKey: tsParts.ddMmYyyy,
        isoDate: tsParts.isoDate,
        timestamp: startedAt,
        driveRootFolder: rootFolderName,
        status: 'running',
        triggerSource,
        initiatedBy,
        initiatedById,
        relatedRestoreId,
      });

      await recordBackupAudit({
        organizationId,
        action:
          backupType === 'scheduled'
            ? 'BACKUP_SCHEDULED_TRIGGERED'
            : 'BACKUP_MANUAL_TRIGGERED',
        actorId: initiatedById || reqMeta.actorId || '',
        actorEmail: initiatedBy || reqMeta.actorEmail || '',
        actorRole: reqMeta.actorRole || '',
        ipAddress: reqMeta.ipAddress || '',
        userAgent: reqMeta.userAgent || '',
        targetType: 'backup',
        targetId: backupId,
        status: 'success',
        details: {
          backupType,
          triggerSource,
          filename: resolvedFilename,
          relatedRestoreId,
        },
      });
    }

    emitBackupSnapshot('backup_started', snapshot);

    const dbStats = dbConnected ? await collectDatabaseStats(deps.mongoDb) : null;
    const mongoUri = deps.getMongoUri ? deps.getMongoUri() : getPrimaryMongoUri();

    await runDumpFn({
      uri: mongoUri,
      outputPath: localArchivePath,
    });

    emitBackupSnapshot('backup_progress', {
      ...snapshot,
      phase: 'Verifying compressed archive & computing checksums...',
    });

    const inspection = await inspectFn(localArchivePath);
    const checksums =
      inspection.sha256 && inspection.md5
        ? {
            sizeBytes: inspection.sizeBytes,
            sha256: inspection.sha256,
            md5: inspection.md5,
          }
        : await computeFileChecksums(localArchivePath);

    // Prevent identical scheduled duplicate uploads on the same day if content has not changed
    if (!force && backupType !== 'pre_restore' && dbConnected) {
      const identicalExisting = await BackupRecord.findOne({
        organizationId,
        isoDate: tsParts.isoDate,
        sha256: checksums.sha256,
        backupType: 'scheduled',
        uploadVerified: true,
        driveFileId: { $ne: '' },
      }).lean();

      if (identicalExisting && backupType === 'scheduled') {
        const durationMs = Date.now() - startedAt.getTime();
        await BackupRecord.deleteOne({ backupId }).catch(() => {});
        await recordBackupAudit({
          organizationId,
          action: 'BACKUP_DUPLICATE_SKIPPED',
          actorId: initiatedById || reqMeta.actorId || '',
          actorEmail: initiatedBy || reqMeta.actorEmail || '',
          actorRole: reqMeta.actorRole || '',
          targetType: 'backup',
          targetId: identicalExisting.backupId,
          status: 'blocked',
          details: {
            reason: 'Identical SHA-256 backup already uploaded for this date.',
            sha256: checksums.sha256,
          },
        });
        emitBackupSnapshot('backup_completed', {
          ...snapshot,
          status: 'verified',
          phase: 'Duplicate archive detected; existing verified Drive backup retained.',
          durationMs,
        });
        return {
          skippedDuplicate: true,
          duplicatePrevented: true,
          backup: identicalExisting,
          localArchivePath: keepLocalArchive ? localArchivePath : '',
        };
      }
    }

    let uploadRes = {
      driveFolderId: '',
      driveFolderUrl: '',
      driveFileId: '',
      driveFileUrl: '',
      verified: false,
      duplicatePrevented: false,
      sizeBytes: checksums.sizeBytes,
    };

    if (!skipDriveUpload) {
      emitBackupSnapshot('backup_progress', {
        ...snapshot,
        phase: `Uploading ${resolvedFilename} to Google Drive (${rootFolderName})...`,
      });

      const { drive } = await getDriveFn(organizationId);
      const rootFolderId =
        backupType === 'pre_restore'
          ? String(process.env.GOOGLE_DRIVE_PRERESTORE_ROOT_FOLDER_ID || '').trim()
          : String(process.env.GOOGLE_DRIVE_BACKUP_ROOT_FOLDER_ID || '').trim();

      const folderInfo = await ensureHierarchyFn({
        drive,
        rootFolderId,
        rootFolderName,
        isoDate: tsParts.isoDate,
      });

      const uploaded = await uploadFn({
        drive,
        folderId: folderInfo.folderId,
        fileName: resolvedFilename,
        filePath: localArchivePath,
        expectedMd5: checksums.md5,
        mimeType: 'application/gzip',
        skipIfDuplicate: true,
        appProperties: {
          backupId,
          backupType,
          databaseName,
          sha256: checksums.sha256,
        },
      });

      uploadRes = {
        driveFolderId: folderInfo.folderId,
        driveFolderUrl: folderInfo.folderUrl,
        driveFileId: uploaded.driveFileId,
        driveFileUrl: uploaded.driveFileUrl,
        verified: Boolean(uploaded.verified),
        duplicatePrevented: Boolean(uploaded.duplicatePrevented),
        sizeBytes: uploaded.sizeBytes || checksums.sizeBytes,
      };
    }

    const durationMs = Date.now() - startedAt.getTime();
    const collectionsIncluded =
      inspection.collectionNames?.length > 0
        ? inspection.collectionNames
        : dbStats?.collectionsIncluded || [];
    const collectionsCount =
      inspection.collectionsCount || dbStats?.collectionsCount || collectionsIncluded.length;
    const documentsCount = dbStats?.documentsCount || 0;
    const indexesCount = inspection.indexesCount || dbStats?.indexesCount || 0;
    const finalStatus = skipDriveUpload || uploadRes.verified ? 'verified' : 'completed';

    const updateFields = {
      sizeBytes: uploadRes.sizeBytes || checksums.sizeBytes,
      sha256: checksums.sha256,
      md5: checksums.md5,
      collectionsCount,
      documentsCount,
      indexesCount,
      collectionsIncluded,
      driveRootFolder: rootFolderName,
      driveFolderId: uploadRes.driveFolderId,
      driveFolderUrl: uploadRes.driveFolderUrl,
      driveFileId: uploadRes.driveFileId,
      driveWebViewLink: uploadRes.driveFileUrl,
      uploadVerified: uploadRes.verified,
      uploadVerifiedAt: uploadRes.verified ? new Date() : null,
      duplicatePrevented: uploadRes.duplicatePrevented,
      status: finalStatus,
      durationMs,
      errorDetails: '',
    };

    let savedBackup = { backupId, ...updateFields, filename: resolvedFilename, isoDate: tsParts.isoDate, timestamp: startedAt };
    if (getDBStatus() === 'connected') {
      savedBackup = await BackupRecord.findOneAndUpdate(
        { backupId },
        { $set: updateFields },
        { new: true, upsert: true }
      ).lean();

      await recordBackupAudit({
        organizationId,
        action: 'BACKUP_COMPLETED',
        actorId: initiatedById || reqMeta.actorId || '',
        actorEmail: initiatedBy || reqMeta.actorEmail || '',
        actorRole: reqMeta.actorRole || '',
        ipAddress: reqMeta.ipAddress || '',
        userAgent: reqMeta.userAgent || '',
        targetType: 'backup',
        targetId: backupId,
        status: 'success',
        details: {
          filename: resolvedFilename,
          backupType,
          sizeBytes: updateFields.sizeBytes,
          collectionsCount,
          documentsCount,
          indexesCount,
          driveFileId: uploadRes.driveFileId,
          uploadVerified: uploadRes.verified,
          durationMs,
        },
      });
    }

    emitBackupSnapshot('backup_completed', {
      ...snapshot,
      status: finalStatus,
      phase: 'Backup verified and stored safely.',
      durationMs,
      sizeBytes: updateFields.sizeBytes,
      driveFileId: uploadRes.driveFileId,
      driveWebViewLink: uploadRes.driveFileUrl,
    });

    return {
      skippedDuplicate: false,
      duplicatePrevented: uploadRes.duplicatePrevented,
      backup: savedBackup,
      localArchivePath: keepLocalArchive ? localArchivePath : '',
      workDir: keepLocalArchive ? workDir : '',
      inspection,
    };
  } catch (err) {
    const durationMs = Date.now() - startedAt.getTime();
    const safeMsg = redactMongoUri(err?.message || 'Backup execution failed.');

    if (getDBStatus() === 'connected') {
      await BackupRecord.findOneAndUpdate(
        { backupId },
        {
          $set: {
            status: 'failed',
            durationMs,
            errorDetails: safeMsg,
          },
        }
      ).catch(() => {});

      await recordBackupAudit({
        organizationId,
        action: 'BACKUP_FAILED',
        actorId: initiatedById || reqMeta.actorId || '',
        actorEmail: initiatedBy || reqMeta.actorEmail || '',
        actorRole: reqMeta.actorRole || '',
        ipAddress: reqMeta.ipAddress || '',
        targetType: 'backup',
        targetId: backupId,
        status: 'failure',
        details: { filename: resolvedFilename, backupType, error: safeMsg },
      });
    }

    emitBackupSnapshot('backup_failed', {
      ...snapshot,
      status: 'failed',
      phase: safeMsg,
      error: safeMsg,
      durationMs,
    });

    // Optional failure alert email if SMTP is configured
    const notifyList = String(process.env.BACKUP_ALERT_EMAILS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (notifyList.length > 0 && backupType === 'scheduled') {
      await sendAutomationNotification({
        recipients: notifyList,
        reportDate: tsParts.isoDate,
        status: 'Failed',
        errorDetails: safeMsg,
        subjectPrefix: '[Qualiflow QMS Database Backup Alert]',
      }).catch(() => {});
    }

    const wrapped = new Error(safeMsg);
    wrapped.status = err?.status || 500;
    wrapped.code = err?.code;
    throw wrapped;
  } finally {
    if (!keepLocalArchive && workDir) {
      await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
    if (lock) {
      await releaseOperationLock({ organizationId, lockOwner: lock.lockOwner });
    }
  }
}

export async function syncBackupsFromDrive({
  organizationId = 'default',
  reqMeta = {},
} = {}) {
  const { drive } = await getAuthorizedDriveClientForBackup(organizationId);
  const [primaryFiles, preRestoreFiles] = await Promise.all([
    listDriveBackupFiles({
      drive,
      rootFolderId: String(process.env.GOOGLE_DRIVE_BACKUP_ROOT_FOLDER_ID || '').trim(),
      rootFolderName: BACKUP_DRIVE_ROOT_FOLDER,
    }),
    listDriveBackupFiles({
      drive,
      rootFolderId: String(process.env.GOOGLE_DRIVE_PRERESTORE_ROOT_FOLDER_ID || '').trim(),
      rootFolderName: PRERESTORE_DRIVE_ROOT_FOLDER,
    }),
  ]);

  const allFiles = [
    ...primaryFiles.map((f) => ({ ...f, isPreRestore: false })),
    ...preRestoreFiles.map((f) => ({ ...f, isPreRestore: true })),
  ];

  let imported = 0;
  let updated = 0;

  for (const f of allFiles) {
    const existing = await BackupRecord.findOne({
      organizationId,
      $or: [{ driveFileId: f.id }, { filename: f.name }],
    });

    const createdDate = f.createdTime ? new Date(f.createdTime) : new Date();
    const tsParts = formatBackupTimestampIST(createdDate);
    const detectedType =
      f.appProperties?.backupType ||
      (f.isPreRestore || String(f.name || '').startsWith('QMS_PreRestore')
        ? 'pre_restore'
        : 'scheduled');

    if (!existing) {
      const genId =
        f.appProperties?.backupId ||
        `SYNC-${tsParts.isoDate.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      await BackupRecord.create({
        backupId: genId,
        organizationId,
        backupType: ['scheduled', 'manual', 'pre_restore'].includes(detectedType)
          ? detectedType
          : 'scheduled',
        databaseName: f.appProperties?.databaseName || getConfiguredDatabaseName(),
        filename: f.name,
        backupDateKey: f.dayFolder || tsParts.ddMmYyyy,
        isoDate: tsParts.isoDate,
        timestamp: createdDate,
        sizeBytes: Number(f.size || 0),
        sha256: f.appProperties?.sha256 || '',
        md5: f.md5Checksum || '',
        driveRootFolder: f.rootFolderName || BACKUP_DRIVE_ROOT_FOLDER,
        driveFolderId: f.folderId || '',
        driveFolderUrl: f.folderUrl || '',
        driveFileId: f.id,
        driveWebViewLink: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
        uploadVerified: true,
        uploadVerifiedAt: createdDate,
        status: 'verified',
        triggerSource: 'drive_sync',
        initiatedBy: 'drive-sync',
      });
      imported += 1;
    } else if (!existing.driveFileId || !existing.driveWebViewLink) {
      await BackupRecord.updateOne(
        { _id: existing._id },
        {
          $set: {
            driveFileId: f.id,
            driveWebViewLink: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
            driveFolderId: f.folderId || existing.driveFolderId,
            driveFolderUrl: f.folderUrl || existing.driveFolderUrl,
            uploadVerified: true,
            status: 'verified',
          },
        }
      );
      updated += 1;
    }
  }

  await recordBackupAudit({
    organizationId,
    action: 'BACKUP_SYNCED_DRIVE',
    ...reqMeta,
    targetType: 'drive',
    targetId: BACKUP_DRIVE_ROOT_FOLDER,
    status: 'success',
    details: { scanned: allFiles.length, imported, updated },
  });

  return { scanned: allFiles.length, imported, updated };
}

export async function getBackupOverview(organizationId = 'default') {
  const [
    lastSuccessfulBackup,
    latestAnyBackup,
    totalSuccessfulBackups,
    failedBackups,
    totalRestores,
    driveDoc,
    opState,
    toolsStatus,
  ] = await Promise.all([
    BackupRecord.findOne({
      organizationId,
      status: { $in: ['completed', 'verified'] },
    })
      .sort({ timestamp: -1 })
      .lean(),
    BackupRecord.findOne({ organizationId }).sort({ timestamp: -1 }).lean(),
    BackupRecord.countDocuments({
      organizationId,
      status: { $in: ['completed', 'verified'] },
    }),
    BackupRecord.countDocuments({ organizationId, status: 'failed' }),
    RestoreHistory.countDocuments({ organizationId }),
    GoogleDriveIntegration.findOne({ organizationId }).lean(),
    getSystemOperationState(organizationId),
    getMongoToolsDiagnostics(),
  ]);

  let stagingInfo = { databaseName: `${getConfiguredDatabaseName()}_staging`, usesSeparateCluster: false };
  try {
    const st = getConfiguredStagingTarget();
    stagingInfo = {
      databaseName: st.databaseName,
      usesSeparateCluster: st.usesSeparateCluster,
    };
  } catch {
    // Non-fatal staging inspect fallback
  }

  const execTimeIst = opState?.schedule?.executionTimeIst || '23:55';

  return {
    metrics: {
      lastSuccessfulBackup: lastSuccessfulBackup || null,
      latestAttempt: latestAnyBackup || null,
      nextScheduledBackup: computeNextBackupScheduleIST(new Date(), execTimeIst),
      scheduleTimeIst: execTimeIst,
      scheduleCronUtc: opState?.schedule?.cronExpression || '25 18 * * *',
      timezone: 'Asia/Kolkata',
      totalSuccessfulBackups,
      failedBackups,
      latestBackupSizeBytes: lastSuccessfulBackup?.sizeBytes ?? 0,
      totalRestores,
    },
    drive: {
      configured: Boolean(
        process.env.GOOGLE_DRIVE_CLIENT_ID &&
          process.env.GOOGLE_DRIVE_CLIENT_SECRET &&
          process.env.GOOGLE_DRIVE_REDIRECT_URI
      ),
      status: driveDoc?.status || (process.env.GOOGLE_DRIVE_REFRESH_TOKEN ? 'connected' : 'disconnected'),
      accountEmail: driveDoc?.accountEmail || '',
      accountName: driveDoc?.accountName || '',
      backupRootFolder: BACKUP_DRIVE_ROOT_FOLDER,
      preRestoreRootFolder: PRERESTORE_DRIVE_ROOT_FOLDER,
      lastTestedAt: driveDoc?.lastTestedAt || null,
      lastError: driveDoc?.lastError || '',
    },
    databaseName: getConfiguredDatabaseName(),
    staging: stagingInfo,
    toolsStatus,
    maintenanceMode: opState?.maintenanceMode || { enabled: false },
    activeOperation: opState?.activeOperation || { operationType: '', operationId: '' },
    activeBackup: getActiveBackupSnapshot(organizationId),
  };
}
