import crypto from 'node:crypto';
import {
  AUTOMATION_REPORT_CATALOG,
  AutomationSettings,
  buildDefaultSelectedReports,
} from '../models/AutomationSettings.js';
import { AutomationJob } from '../models/AutomationJob.js';
import { AutomationExecutionLog } from '../models/AutomationExecutionLog.js';
import { GeneratedReport } from '../models/GeneratedReport.js';
import { GoogleDriveIntegration } from '../models/GoogleDriveIntegration.js';
import {
  buildStructuredReport,
  collectReportDataset,
  formatDateKeyInTimezone,
  getPreviousDateKeyInTimezone,
} from './reportDataService.js';
import {
  buildReportFileName,
  generateReportExcelBuffer,
  generateReportPdfBuffer,
} from './reportFileService.js';
import {
  ensureDateFolderHierarchy,
  getAuthorizedDriveClient,
  uploadOrReplaceReportFile,
} from './googleDriveService.js';
import { sendAutomationNotification } from './emailNotificationService.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';

const LOCK_TTL_MS = 10 * 60 * 1000;
const activeExecutions = new Map();
const cancelledExecutionIds = new Set();

class ExecutionCancelledError extends Error {
  constructor(message = 'Execution cancelled by user.') {
    super(message);
    this.name = 'ExecutionCancelledError';
    this.code = 'EXECUTION_CANCELLED';
  }
}

function emitExecutionEvent(action, snapshot) {
  const isTerminal = ['Completed', 'Partially Completed', 'Failed', 'Cancelled'].includes(
    snapshot.status
  );
  if (isTerminal) {
    activeExecutions.delete(snapshot.executionId);
    cancelledExecutionIds.delete(snapshot.executionId);
  } else {
    activeExecutions.set(snapshot.executionId, snapshot);
  }
  publishQmsEvent({
    scope: 'automation',
    action,
    entityId: snapshot.executionId,
    actorEmail: snapshot.initiatedBy || '',
    data: snapshot,
  });
}

export function getActiveExecutionSnapshot(organizationId = 'default') {
  for (const snap of activeExecutions.values()) {
    if (snap.organizationId === organizationId) {
      return snap;
    }
  }
  return null;
}

export async function cancelExecution({
  organizationId = 'default',
  idOrExecutionId,
  actorEmail = 'admin',
}) {
  let execLog = null;
  if (idOrExecutionId === 'active') {
    const active = getActiveExecutionSnapshot(organizationId);
    if (active) {
      execLog = await AutomationExecutionLog.findOne({
        organizationId,
        executionId: active.executionId,
      });
    }
  }
  if (!execLog) {
    const orFilters = [{ executionId: idOrExecutionId }];
    if (/^[a-f\d]{24}$/i.test(String(idOrExecutionId || ''))) {
      orFilters.push({ _id: idOrExecutionId });
    }
    execLog = await AutomationExecutionLog.findOne({ organizationId, $or: orFilters });
  }

  if (!execLog) {
    return { found: false };
  }

  const execId = execLog.executionId;
  if (['Completed', 'Partially Completed', 'Failed', 'Cancelled'].includes(execLog.status)) {
    return { found: true, executionId: execId, status: execLog.status, alreadyFinished: true };
  }

  cancelledExecutionIds.add(execId);

  if (activeExecutions.has(execId)) {
    const current = activeExecutions.get(execId);
    const nextSnap = {
      ...current,
      status: 'Cancelling',
      phase: 'Cancelling remaining tasks...',
      cancelRequested: true,
    };
    emitExecutionEvent('execution_cancelling', nextSnap);
    return { found: true, executionId: execId, status: 'Cancelling' };
  }

  // Fallback for stale/orphaned in-progress log (e.g. after server restart)
  const completedAt = new Date();
  await AutomationExecutionLog.updateOne(
    { _id: execLog._id },
    {
      $set: {
        status: 'Cancelled',
        completedAt,
        errorDetails: `Cancelled by ${actorEmail}`,
      },
    }
  );
  if (execLog.jobId) {
    await AutomationJob.updateOne(
      { _id: execLog.jobId },
      {
        $set: {
          status: 'Cancelled',
          completedAt,
          lockOwner: '',
          lockExpiresAt: null,
          nextRetryAt: null,
          lastError: `Cancelled by ${actorEmail}`,
        },
      }
    );
  }
  emitExecutionEvent('execution_cancelled', {
    executionId: execId,
    organizationId,
    reportDate: execLog.reportDate,
    triggerType: execLog.triggerType,
    initiatedBy: actorEmail,
    status: 'Cancelled',
    phase: 'Cancelled',
    percent: 100,
    startedAt: execLog.startedAt,
    completedAt,
  });
  return { found: true, executionId: execId, status: 'Cancelled' };
}

export async function getOrCreateAutomationSettings(organizationId = 'default') {
  let doc = await AutomationSettings.findOne({ organizationId });
  if (!doc) {
    doc = await AutomationSettings.create({
      organizationId,
      selectedReports: buildDefaultSelectedReports(),
    });
  }
  return doc;
}

function getTimePartsInTimezone(date = new Date(), timezone = 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone || 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(date);

  const map = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    dateKey: `${map.year}-${map.month}-${map.day}`,
    hour: Number(map.hour || 0),
    minute: Number(map.minute || 0),
    dayOfMonth: Number(map.day || 1),
    dayOfWeek: weekdayMap[map.weekday] ?? 0,
  };
}

export function isScheduleDueNow(settings, now = new Date()) {
  if (!settings?.enabled) return false;
  const tz = settings.timezone || 'Asia/Kolkata';
  const cur = getTimePartsInTimezone(now, tz);
  const [targetH, targetM] = String(settings.executionTime || '00:05')
    .split(':')
    .map(Number);
  const curMins = cur.hour * 60 + cur.minute;
  const targetMins = (Number.isFinite(targetH) ? targetH : 0) * 60 + (Number.isFinite(targetM) ? targetM : 5);

  if (curMins < targetMins) return false;
  if (settings.frequency === 'weekly' && cur.dayOfWeek !== Number(settings.weeklyDay ?? 1)) {
    return false;
  }
  if (settings.frequency === 'monthly' && cur.dayOfMonth !== Number(settings.monthlyDay ?? 1)) {
    return false;
  }
  return true;
}

export function computeNextScheduledRun(settings, now = new Date()) {
  if (!settings?.enabled) return null;
  const tz = settings.timezone || 'Asia/Kolkata';
  const cur = getTimePartsInTimezone(now, tz);
  const [targetH, targetM] = String(settings.executionTime || '00:05')
    .split(':')
    .map(Number);
  const h = Number.isFinite(targetH) ? targetH : 0;
  const m = Number.isFinite(targetM) ? targetM : 5;
  const curMins = cur.hour * 60 + cur.minute;
  const targetMins = h * 60 + m;

  const [y, mo, d] = cur.dateKey.split('-').map(Number);
  // Asia/Kolkata offset +05:30 -> 330 mins
  const offsetMs = tz === 'UTC' ? 0 : 330 * 60 * 1000;
  let candidateUtc = new Date(Date.UTC(y, mo - 1, d, h, m, 0) - offsetMs);
  if (curMins >= targetMins) {
    candidateUtc = new Date(candidateUtc.getTime() + 86400000);
  }
  return candidateUtc;
}

async function acquireJobLock({
  organizationId,
  reportDate,
  triggerType,
  initiatedBy,
  forceRegenerate = false,
  maxRetries = 3,
}) {
  const now = new Date();
  const lockOwner = crypto.randomUUID();
  const lockExpiresAt = new Date(now.getTime() + LOCK_TTL_MS);

  const existing = await AutomationJob.findOne({ organizationId, reportDate });
  if (existing) {
    if (
      existing.lockOwner &&
      existing.lockExpiresAt &&
      existing.lockExpiresAt.getTime() > now.getTime()
    ) {
      const err = new Error(
        `Automation job for ${reportDate} is already running (status: ${existing.status}).`
      );
      err.status = 409;
      throw err;
    }
    if (existing.status === 'Completed' && !forceRegenerate && triggerType === 'automatic') {
      return { skippedDuplicate: true, job: existing };
    }
  }

  const job = await AutomationJob.findOneAndUpdate(
    {
      organizationId,
      reportDate,
      $or: [
        { lockOwner: '' },
        { lockOwner: { $exists: false } },
        { lockExpiresAt: { $lte: now } },
        { lockExpiresAt: null },
      ],
    },
    {
      $set: {
        organizationId,
        reportDate,
        triggerType,
        status: 'Generating Reports',
        lockOwner,
        lockedAt: now,
        lockExpiresAt,
        maxRetries,
        startedAt: now,
        initiatedBy,
        lastError: '',
      },
    },
    { new: true, upsert: true }
  );

  if (!job || job.lockOwner !== lockOwner) {
    const err = new Error(`Could not acquire lock for ${reportDate}; another run is active.`);
    err.status = 409;
    throw err;
  }

  return { skippedDuplicate: false, job, lockOwner };
}

export async function executeAutomationForDate({
  organizationId = 'default',
  reportDate,
  triggerType = 'manual',
  initiatedBy = 'system-scheduler',
  forceRegenerate = true,
  scheduledTime = null,
  deps = {},
}) {
  const settings = await getOrCreateAutomationSettings(organizationId);
  const targetDate =
    reportDate || getPreviousDateKeyInTimezone(new Date(), settings.timezone || 'Asia/Kolkata');

  const lockRes = await acquireJobLock({
    organizationId,
    reportDate: targetDate,
    triggerType,
    initiatedBy,
    forceRegenerate,
    maxRetries: settings.retryAttempts ?? 3,
  });

  if (lockRes.skippedDuplicate) {
    return { skipped: true, reason: 'Already completed for this date.', job: lockRes.job };
  }

  const { job, lockOwner } = lockRes;
  const startedAt = new Date();
  const executionId = `EXE-${targetDate.replace(/-/g, '')}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;

  const execLog = await AutomationExecutionLog.create({
    executionId,
    organizationId,
    jobId: job._id,
    reportDate: targetDate,
    scheduledTime,
    startedAt,
    triggerType,
    retryCount: job.retryCount || 0,
    initiatedBy,
    status: 'Generating Reports',
  });

  const collectDatasetFn = deps.collectReportDataset || collectReportDataset;
  const buildReportFn = deps.buildStructuredReport || buildStructuredReport;
  const pdfFn = deps.generateReportPdfBuffer || generateReportPdfBuffer;
  const excelFn = deps.generateReportExcelBuffer || generateReportExcelBuffer;
  const getDriveFn = deps.getAuthorizedDriveClient || getAuthorizedDriveClient;
  const ensureFolderFn = deps.ensureDateFolderHierarchy || ensureDateFolderHierarchy;
  const uploadFileFn = deps.uploadOrReplaceReportFile || uploadOrReplaceReportFile;
  const sendEmailFn = deps.sendAutomationNotification || sendAutomationNotification;

  const fileLinks = [];
  let generatedCount = 0;
  let uploadedCount = 0;
  let failedCount = 0;
  let driveFolderId = '';
  let driveFolderUrl = '';
  let errorSummary = '';
  const liveSnapshot = {
    executionId,
    organizationId,
    reportDate: targetDate,
    triggerType,
    initiatedBy,
    status: 'Generating Reports',
    phase: 'Collecting QMS records...',
    currentFile: '',
    completedSteps: 0,
    totalSteps: 1,
    percent: 5,
    generatedCount: 0,
    uploadedCount: 0,
    failedCount: 0,
    startedAt: startedAt.toISOString(),
    cancelRequested: false,
    recentFiles: [],
  };
  emitExecutionEvent('execution_started', { ...liveSnapshot });

  const throwIfCancelled = () => {
    if (cancelledExecutionIds.has(executionId)) {
      throw new ExecutionCancelledError();
    }
  };

  try {
    throwIfCancelled();
    const dataset = await collectDatasetFn(targetDate, settings.timezone || 'Asia/Kolkata');
    const activeSelections = (settings.selectedReports || []).filter((r) => r.enabled);
    const reportsToGenerate =
      activeSelections.length > 0
        ? activeSelections
        : AUTOMATION_REPORT_CATALOG.map((r) => ({
            reportKey: r.key,
            reportName: r.label,
            enabled: true,
            formats: r.defaultFormats,
          }));

    const totalGenerationSteps = reportsToGenerate.reduce(
      (acc, item) => acc + Math.max(1, (item.formats || ['pdf']).length),
      0
    );
    liveSnapshot.totalSteps = Math.max(1, totalGenerationSteps * 2);
    liveSnapshot.phase = 'Generating PDF & Excel reports...';
    emitExecutionEvent('execution_progress', { ...liveSnapshot });

    const pendingUploads = [];
    for (const sel of reportsToGenerate) {
      throwIfCancelled();
      const structured = buildReportFn(sel.reportKey, dataset);
      if (
        settings.emptyReportHandling === 'skip_empty' &&
        Number(structured.recordCount || 0) === 0
      ) {
        for (const fmt of sel.formats || ['pdf']) {
          const fileName = buildReportFileName(structured.title, fmt);
          fileLinks.push({
            reportKey: sel.reportKey,
            reportName: structured.title,
            format: fmt,
            fileName,
            recordCount: 0,
            status: 'skipped_empty',
          });
          liveSnapshot.completedSteps += 1;
          liveSnapshot.currentFile = `${fileName} (skipped empty)`;
        }
        liveSnapshot.percent = Math.min(
          55,
          Math.round((liveSnapshot.completedSteps / liveSnapshot.totalSteps) * 100)
        );
        emitExecutionEvent('execution_progress', { ...liveSnapshot });
        continue;
      }

      for (const fmt of sel.formats || ['pdf']) {
        throwIfCancelled();
        const fileName = buildReportFileName(structured.title, fmt);
        liveSnapshot.currentFile = fileName;
        liveSnapshot.phase = `Generating ${fileName}...`;
        emitExecutionEvent('execution_progress', { ...liveSnapshot });
        try {
          const buffer = fmt === 'xlsx' ? await excelFn(structured) : await pdfFn(structured);
          const mimeType =
            fmt === 'xlsx'
              ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
              : 'application/pdf';
          generatedCount += 1;
          liveSnapshot.generatedCount = generatedCount;
          liveSnapshot.completedSteps += 1;
          liveSnapshot.percent = Math.min(
            55,
            Math.round((liveSnapshot.completedSteps / liveSnapshot.totalSteps) * 100)
          );
          pendingUploads.push({
            reportKey: sel.reportKey,
            reportName: structured.title,
            format: fmt,
            fileName,
            mimeType,
            buffer,
            recordCount: Number(structured.recordCount || 0),
          });
          emitExecutionEvent('execution_progress', { ...liveSnapshot });
        } catch (genErr) {
          failedCount += 1;
          liveSnapshot.failedCount = failedCount;
          liveSnapshot.completedSteps += 1;
          fileLinks.push({
            reportKey: sel.reportKey,
            reportName: structured.title,
            format: fmt,
            fileName,
            recordCount: Number(structured.recordCount || 0),
            status: 'failed',
            error: genErr.message || 'Report generation failed.',
          });
          liveSnapshot.recentFiles = [
            { fileName, status: 'failed', format: fmt },
            ...liveSnapshot.recentFiles,
          ].slice(0, 6);
          emitExecutionEvent('execution_progress', { ...liveSnapshot });
        }
      }
    }

    if (pendingUploads.length > 0) {
      throwIfCancelled();
      await AutomationJob.updateOne({ _id: job._id }, { $set: { status: 'Uploading' } });
      await AutomationExecutionLog.updateOne(
        { _id: execLog._id },
        { $set: { status: 'Uploading', generatedCount } }
      );
      liveSnapshot.status = 'Uploading';
      liveSnapshot.phase = 'Preparing Google Drive folder hierarchy...';
      liveSnapshot.totalSteps = liveSnapshot.completedSteps + pendingUploads.length;
      emitExecutionEvent('execution_progress', { ...liveSnapshot });

      const { drive, integration } = await getDriveFn(organizationId);
      const folderRes = await ensureFolderFn({
        drive,
        rootFolderId: settings.driveRootFolderId || integration?.rootFolderId || '',
        rootFolderName:
          settings.driveRootFolderName || integration?.rootFolderName || 'Qualiflow - Daily Reports',
        reportDate: targetDate,
      });
      driveFolderId = folderRes.folderId;
      driveFolderUrl = folderRes.folderUrl;

      for (const item of pendingUploads) {
        throwIfCancelled();
        liveSnapshot.currentFile = item.fileName;
        liveSnapshot.phase = `Uploading ${item.fileName} to Google Drive...`;
        emitExecutionEvent('execution_progress', { ...liveSnapshot });
        try {
          const uploaded = await uploadFileFn({
            drive,
            folderId: driveFolderId,
            fileName: item.fileName,
            mimeType: item.mimeType,
            buffer: item.buffer,
          });
          uploadedCount += 1;
          liveSnapshot.uploadedCount = uploadedCount;
          liveSnapshot.completedSteps += 1;
          liveSnapshot.percent = Math.min(
            98,
            Math.round((liveSnapshot.completedSteps / liveSnapshot.totalSteps) * 100)
          );
          liveSnapshot.recentFiles = [
            {
              fileName: item.fileName,
              status: 'uploaded',
              format: item.format,
              driveFileUrl: uploaded.driveFileUrl,
            },
            ...liveSnapshot.recentFiles,
          ].slice(0, 6);
          emitExecutionEvent('execution_progress', { ...liveSnapshot });
          fileLinks.push({
            reportKey: item.reportKey,
            reportName: item.reportName,
            format: item.format,
            fileName: item.fileName,
            driveFileId: uploaded.driveFileId,
            driveFileUrl: uploaded.driveFileUrl,
            sizeBytes: uploaded.sizeBytes,
            recordCount: item.recordCount,
            status: 'uploaded',
          });
          await GeneratedReport.findOneAndUpdate(
            {
              organizationId,
              reportDate: targetDate,
              reportKey: item.reportKey,
              format: item.format,
            },
            {
              $set: {
                executionId,
                reportName: item.reportName,
                fileName: item.fileName,
                driveFolderId,
                driveFileId: uploaded.driveFileId,
                driveFileUrl: uploaded.driveFileUrl,
                sizeBytes: uploaded.sizeBytes,
                recordCount: item.recordCount,
                status: 'uploaded',
                error: '',
              },
            },
            { upsert: true, new: true }
          );
        } catch (upErr) {
          failedCount += 1;
          liveSnapshot.failedCount = failedCount;
          liveSnapshot.completedSteps += 1;
          liveSnapshot.percent = Math.min(
            98,
            Math.round((liveSnapshot.completedSteps / liveSnapshot.totalSteps) * 100)
          );
          const errMsg = upErr.message || 'Google Drive upload failed.';
          liveSnapshot.recentFiles = [
            { fileName: item.fileName, status: 'failed', format: item.format, error: errMsg },
            ...liveSnapshot.recentFiles,
          ].slice(0, 6);
          emitExecutionEvent('execution_progress', { ...liveSnapshot });
          fileLinks.push({
            reportKey: item.reportKey,
            reportName: item.reportName,
            format: item.format,
            fileName: item.fileName,
            sizeBytes: item.buffer?.length || 0,
            recordCount: item.recordCount,
            status: 'failed',
            error: errMsg,
          });
          await GeneratedReport.findOneAndUpdate(
            {
              organizationId,
              reportDate: targetDate,
              reportKey: item.reportKey,
              format: item.format,
            },
            {
              $set: {
                executionId,
                reportName: item.reportName,
                fileName: item.fileName,
                driveFolderId,
                sizeBytes: item.buffer?.length || 0,
                recordCount: item.recordCount,
                status: 'failed',
                error: errMsg,
              },
            },
            { upsert: true, new: true }
          );
        }
      }
    }

    const finalStatus =
      failedCount === 0
        ? 'Completed'
        : uploadedCount > 0
          ? 'Partially Completed'
          : 'Failed';

    errorSummary = fileLinks
      .filter((f) => f.status === 'failed' && f.error)
      .map((f) => `${f.fileName}: ${f.error}`)
      .join(' | ');

    const completedAt = new Date();
    const durationMs = completedAt.getTime() - startedAt.getTime();
    const retryCount = finalStatus === 'Completed' ? job.retryCount || 0 : (job.retryCount || 0) + 1;
    const canRetryMore =
      finalStatus !== 'Completed' && retryCount <= Number(settings.retryAttempts ?? 3);
    const backoffMinutes =
      Number(settings.retryIntervalMinutes || 15) * Math.pow(2, Math.max(0, retryCount - 1));
    const nextRetryAt = canRetryMore ? new Date(completedAt.getTime() + backoffMinutes * 60000) : null;

    await AutomationExecutionLog.updateOne(
      { _id: execLog._id },
      {
        $set: {
          completedAt,
          durationMs,
          generatedCount,
          uploadedCount,
          failedCount,
          driveFolderId,
          driveFolderUrl,
          fileLinks,
          errorDetails: errorSummary,
          status: finalStatus,
        },
      }
    );

    await AutomationJob.updateOne(
      { _id: job._id, lockOwner },
      {
        $set: {
          status: finalStatus,
          completedAt,
          lockOwner: '',
          lockExpiresAt: null,
          retryCount,
          nextRetryAt,
          lastError: errorSummary,
          lastExecutionId: executionId,
        },
      }
    );

    if (
      (finalStatus === 'Completed' && settings.notifyOnSuccess) ||
      (finalStatus !== 'Completed' && settings.notifyOnFailure)
    ) {
      await sendEmailFn({
        recipients: settings.emailRecipients,
        reportDate: targetDate,
        status: finalStatus,
        generatedCount,
        uploadedCount,
        failedCount,
        driveFolderUrl,
        errorDetails: errorSummary,
      });
    }

    emitExecutionEvent('execution_finished', {
      ...liveSnapshot,
      status: finalStatus,
      phase: finalStatus === 'Completed' ? 'All reports archived to Google Drive' : finalStatus,
      currentFile: '',
      percent: 100,
      completedAt: completedAt.toISOString(),
      durationMs,
      driveFolderUrl,
    });

    const updatedLog = await AutomationExecutionLog.findById(execLog._id).lean();
    return { skipped: false, execution: updatedLog };
  } catch (fatalErr) {
    const completedAt = new Date();
    const durationMs = completedAt.getTime() - startedAt.getTime();
    if (fatalErr?.code === 'EXECUTION_CANCELLED') {
      await AutomationExecutionLog.updateOne(
        { _id: execLog._id },
        {
          $set: {
            completedAt,
            durationMs,
            generatedCount,
            uploadedCount,
            failedCount,
            driveFolderId,
            driveFolderUrl,
            fileLinks,
            errorDetails: 'Cancelled by user.',
            status: 'Cancelled',
          },
        }
      );
      await AutomationJob.updateOne(
        { _id: job._id, lockOwner },
        {
          $set: {
            status: 'Cancelled',
            completedAt,
            lockOwner: '',
            lockExpiresAt: null,
            nextRetryAt: null,
            lastError: 'Cancelled by user.',
            lastExecutionId: executionId,
          },
        }
      );
      emitExecutionEvent('execution_cancelled', {
        ...liveSnapshot,
        status: 'Cancelled',
        phase: 'Cancelled by user',
        currentFile: '',
        percent: 100,
        completedAt: completedAt.toISOString(),
        durationMs,
      });
      const updatedLog = await AutomationExecutionLog.findById(execLog._id).lean();
      return { skipped: false, cancelled: true, execution: updatedLog };
    }

    const errMsg = fatalErr.message || 'Automation execution failed.';
    const nextRetryCount = (job.retryCount || 0) + 1;
    const canRetryMore = nextRetryCount <= Number(settings.retryAttempts ?? 3);
    const backoffMinutes =
      Number(settings.retryIntervalMinutes || 15) * Math.pow(2, Math.max(0, nextRetryCount - 1));
    const nextRetryAt = canRetryMore ? new Date(completedAt.getTime() + backoffMinutes * 60000) : null;

    await AutomationExecutionLog.updateOne(
      { _id: execLog._id },
      {
        $set: {
          completedAt,
          durationMs,
          generatedCount,
          uploadedCount,
          failedCount: Math.max(failedCount, generatedCount - uploadedCount),
          driveFolderId,
          driveFolderUrl,
          fileLinks,
          errorDetails: errMsg,
          status: 'Failed',
        },
      }
    );

    await AutomationJob.updateOne(
      { _id: job._id, lockOwner },
      {
        $set: {
          status: 'Failed',
          completedAt,
          lockOwner: '',
          lockExpiresAt: null,
          retryCount: nextRetryCount,
          nextRetryAt,
          lastError: errMsg,
          lastExecutionId: executionId,
        },
      }
    );

    if (settings.notifyOnFailure) {
      await sendEmailFn({
        recipients: settings.emailRecipients,
        reportDate: targetDate,
        status: 'Failed',
        generatedCount,
        uploadedCount,
        failedCount,
        driveFolderUrl,
        errorDetails: errMsg,
      });
    }

    emitExecutionEvent('execution_failed', {
      ...liveSnapshot,
      status: 'Failed',
      phase: errMsg,
      currentFile: '',
      percent: 100,
      completedAt: completedAt.toISOString(),
      durationMs,
    });
    throw fatalErr;
  }
}

export async function runScheduledAutomationTick({
  organizationId = 'default',
  force = false,
  now = new Date(),
  deps = {},
} = {}) {
  const settings = await getOrCreateAutomationSettings(organizationId);
  await AutomationSettings.updateOne(
    { _id: settings._id },
    { $set: { lastScheduledCheckAt: now } }
  );

  if (!settings.enabled && !force) {
    return { skipped: true, reason: 'Automation is disabled.' };
  }

  const results = [];
  const tz = settings.timezone || 'Asia/Kolkata';
  const yesterdayKey = getPreviousDateKeyInTimezone(now, tz);

  // 1. Run due scheduled daily/weekly/monthly job for previous calendar day
  if (force || isScheduleDueNow(settings, now)) {
    try {
      const res = await executeAutomationForDate({
        organizationId,
        reportDate: yesterdayKey,
        triggerType: 'automatic',
        initiatedBy: 'github-actions-scheduler',
        forceRegenerate: false,
        scheduledTime: now,
        deps,
      });
      results.push({ reportDate: yesterdayKey, ...res });
    } catch (err) {
      results.push({ reportDate: yesterdayKey, error: err.message });
    }
  }

  // 2. Recover due failed/retrying jobs
  const dueRetries = await AutomationJob.find({
    organizationId,
    status: { $in: ['Failed', 'Partially Completed', 'Retrying'] },
    nextRetryAt: { $lte: now },
  }).limit(3);

  for (const retryJob of dueRetries) {
    if (retryJob.reportDate === yesterdayKey) continue;
    try {
      const res = await executeAutomationForDate({
        organizationId,
        reportDate: retryJob.reportDate,
        triggerType: 'retry',
        initiatedBy: 'auto-retry-scheduler',
        forceRegenerate: true,
        deps,
      });
      results.push({ reportDate: retryJob.reportDate, retry: true, ...res });
    } catch (err) {
      results.push({ reportDate: retryJob.reportDate, retry: true, error: err.message });
    }
  }

  return {
    checkedAt: now.toISOString(),
    targetDate: yesterdayKey,
    results,
  };
}
