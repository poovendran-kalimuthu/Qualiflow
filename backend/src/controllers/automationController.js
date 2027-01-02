import crypto from 'node:crypto';
import mongoose from 'mongoose';
import {
  AUTOMATION_REPORT_CATALOG,
  AutomationSettings,
} from '../models/AutomationSettings.js';
import { AutomationJob } from '../models/AutomationJob.js';
import { AutomationExecutionLog } from '../models/AutomationExecutionLog.js';
import { GeneratedReport } from '../models/GeneratedReport.js';
import { GoogleDriveIntegration } from '../models/GoogleDriveIntegration.js';
import {
  cancelExecution,
  computeNextScheduledRun,
  executeAutomationForDate,
  getActiveExecutionSnapshot,
  getOrCreateAutomationSettings,
  runScheduledAutomationTick,
} from '../services/automationRunnerService.js';
import {
  generateDriveAuthUrl,
  handleDriveOAuthCallback,
  isDriveOAuthConfigured,
  listDriveFolders,
  testDriveConnection,
} from '../services/googleDriveService.js';
import { getPreviousDateKeyInTimezone } from '../services/reportDataService.js';
import { normalizeEmail } from '../config/rbac.js';

function getOrgId(req) {
  return String(req.user?.organizationId || req.headers['x-organization-id'] || 'default').trim();
}

export async function getAutomationOverview(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const [settings, driveDoc, recentLogs, totalReports, uploadedReports, failedJobs, pendingJobs, completedLogs] =
      await Promise.all([
        getOrCreateAutomationSettings(organizationId),
        GoogleDriveIntegration.findOne({ organizationId }).lean(),
        AutomationExecutionLog.find({ organizationId }).sort({ createdAt: -1 }).limit(8).lean(),
        GeneratedReport.countDocuments({ organizationId }),
        GeneratedReport.countDocuments({ organizationId, status: 'uploaded' }),
        AutomationJob.countDocuments({ organizationId, status: { $in: ['Failed', 'Partially Completed'] } }),
        AutomationJob.countDocuments({
          organizationId,
          status: { $in: ['Scheduled', 'Pending', 'Generating Reports', 'Uploading', 'Retrying'] },
        }),
        AutomationExecutionLog.countDocuments({ organizationId, status: 'Completed' }),
      ]);

    const totalExecutions = await AutomationExecutionLog.countDocuments({ organizationId });
    const lastSuccess = await AutomationExecutionLog.findOne({
      organizationId,
      status: 'Completed',
    })
      .sort({ completedAt: -1 })
      .lean();

    const successRate =
      totalExecutions > 0 ? Math.round((completedLogs / totalExecutions) * 1000) / 10 : 100;

    return res.json({
      data: {
        settings,
        reportCatalog: AUTOMATION_REPORT_CATALOG,
        drive: {
          configured: isDriveOAuthConfigured(),
          status: driveDoc?.status || 'disconnected',
          accountEmail: driveDoc?.accountEmail || '',
          accountName: driveDoc?.accountName || '',
          accountPicture: driveDoc?.accountPicture || '',
          rootFolderId: settings.driveRootFolderId || driveDoc?.rootFolderId || '',
          rootFolderName:
            settings.driveRootFolderName || driveDoc?.rootFolderName || 'Qualiflow - Daily Reports',
          lastTestedAt: driveDoc?.lastTestedAt || null,
          lastError: driveDoc?.lastError || '',
        },
        metrics: {
          automationEnabled: Boolean(settings.enabled),
          lastSuccessfulExecution: lastSuccess?.completedAt || null,
          nextScheduledExecution: computeNextScheduledRun(settings),
          totalReportsGenerated: totalReports,
          totalSuccessfulUploads: uploadedReports,
          failedExecutions: failedJobs,
          pendingJobs,
          successRate,
        },
        recentActivity: recentLogs,
        activeExecution: getActiveExecutionSnapshot(organizationId),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAutomationSettings(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const settings = await getOrCreateAutomationSettings(organizationId);
    return res.json({ data: settings, reportCatalog: AUTOMATION_REPORT_CATALOG });
  } catch (error) {
    return next(error);
  }
}

export async function updateAutomationSettings(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const settings = await getOrCreateAutomationSettings(organizationId);
    const body = req.body || {};

    if (body.automationName !== undefined) {
      settings.automationName = String(body.automationName).trim() || 'Daily QMS Report Archival';
    }
    if (body.enabled !== undefined) settings.enabled = Boolean(body.enabled);
    if (['daily', 'weekly', 'monthly'].includes(body.frequency)) {
      settings.frequency = body.frequency;
    }
    if (body.executionTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.executionTime).trim())) {
      settings.executionTime = String(body.executionTime).trim();
    }
    if (body.weeklyDay !== undefined) {
      const wd = Number(body.weeklyDay);
      if (Number.isFinite(wd) && wd >= 0 && wd <= 6) settings.weeklyDay = wd;
    }
    if (body.monthlyDay !== undefined) {
      const md = Number(body.monthlyDay);
      if (Number.isFinite(md) && md >= 1 && md <= 28) settings.monthlyDay = md;
    }
    if (body.timezone !== undefined) {
      settings.timezone = String(body.timezone).trim() || 'Asia/Kolkata';
    }
    if (Array.isArray(body.selectedReports)) {
      const validKeys = new Set(AUTOMATION_REPORT_CATALOG.map((r) => r.key));
      settings.selectedReports = body.selectedReports
        .filter((r) => validKeys.has(r?.reportKey))
        .map((r) => {
          const meta = AUTOMATION_REPORT_CATALOG.find((c) => c.key === r.reportKey);
          const fmts = Array.isArray(r.formats)
            ? r.formats.filter((f) => ['pdf', 'xlsx'].includes(f))
            : [];
          return {
            reportKey: r.reportKey,
            reportName: meta?.label || r.reportName || r.reportKey,
            enabled: Boolean(r.enabled),
            formats: fmts.length > 0 ? fmts : ['pdf'],
          };
        });
    }
    if (body.driveRootFolderName !== undefined) {
      settings.driveRootFolderName =
        String(body.driveRootFolderName).trim() || 'Qualiflow - Daily Reports';
    }
    if (body.driveRootFolderId !== undefined) {
      settings.driveRootFolderId = String(body.driveRootFolderId).trim();
    }
    if (Array.isArray(body.emailRecipients)) {
      settings.emailRecipients = body.emailRecipients
        .map((e) => String(e || '').trim().toLowerCase())
        .filter(Boolean);
    }
    if (body.notifyOnSuccess !== undefined) settings.notifyOnSuccess = Boolean(body.notifyOnSuccess);
    if (body.notifyOnFailure !== undefined) settings.notifyOnFailure = Boolean(body.notifyOnFailure);
    if (body.retryAttempts !== undefined) {
      const ra = Number(body.retryAttempts);
      if (Number.isFinite(ra) && ra >= 0 && ra <= 10) settings.retryAttempts = ra;
    }
    if (body.retryIntervalMinutes !== undefined) {
      const ri = Number(body.retryIntervalMinutes);
      if (Number.isFinite(ri) && ri >= 1 && ri <= 1440) settings.retryIntervalMinutes = ri;
    }
    if (['generate_empty', 'skip_empty'].includes(body.emptyReportHandling)) {
      settings.emptyReportHandling = body.emptyReportHandling;
    }
    settings.updatedBy = normalizeEmail(req.user?.email || '');
    await settings.save();

    return res.json({ data: settings });
  } catch (error) {
    return next(error);
  }
}

export async function getDriveAuthUrlHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const url = generateDriveAuthUrl({
      organizationId,
      userEmail: normalizeEmail(req.user?.email || ''),
      returnTo: req.query?.returnTo === '/admin/database-backup' ? '/admin/database-backup' : '/automation',
    });
    return res.json({ data: { url } });
  } catch (error) {
    return next(error);
  }
}

export async function googleDriveOAuthCallback(req, res) {
  const frontendBase = (process.env.FRONTEND_APP_URL || 'http://localhost:5173').replace(
    /\/+$/,
    ''
  );
  let safeReturnPath = '/automation';
  try {
    const { code, state, error } = req.query;
    if (error) {
      return res.redirect(`${frontendBase}${safeReturnPath}?drive=error&reason=${encodeURIComponent(String(error))}`);
    }
    const result = await handleDriveOAuthCallback({ code, state });
    if (result?.returnTo === '/admin/database-backup') {
      safeReturnPath = '/admin/database-backup';
    }
    return res.redirect(`${frontendBase}${safeReturnPath}?drive=connected`);
  } catch (err) {
    return res.redirect(
      `${frontendBase}${safeReturnPath}?drive=error&reason=${encodeURIComponent(err.message || 'oauth_failed')}`
    );
  }
}

export async function disconnectDriveHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const updated = await GoogleDriveIntegration.findOneAndUpdate(
      { organizationId },
      {
        $set: {
          status: 'disconnected',
          encryptedRefreshToken: '',
          encryptedAccessToken: '',
          tokenExpiryDate: null,
          lastError: '',
        },
      },
      { new: true }
    );
    return res.json({ data: updated || { status: 'disconnected' } });
  } catch (error) {
    return next(error);
  }
}

export async function testDriveConnectionHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const result = await testDriveConnection(organizationId);
    return res.json({ data: result });
  } catch (error) {
    return next(error);
  }
}

export async function listDriveFoldersHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const parentId = String(req.query?.parentId || 'root').trim();
    const folders = await listDriveFolders(organizationId, parentId);
    return res.json({ data: folders });
  } catch (error) {
    return next(error);
  }
}

export async function selectDriveRootFolderHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const folderId = String(req.body?.folderId || '').trim();
    const folderName = String(req.body?.folderName || 'Qualiflow - Daily Reports').trim();
    const settings = await getOrCreateAutomationSettings(organizationId);
    settings.driveRootFolderId = folderId;
    settings.driveRootFolderName = folderName;
    await settings.save();
    await GoogleDriveIntegration.updateOne(
      { organizationId },
      { $set: { rootFolderId: folderId, rootFolderName: folderName } }
    );
    return res.json({ data: { rootFolderId: folderId, rootFolderName: folderName } });
  } catch (error) {
    return next(error);
  }
}

export async function runAutomationManualHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const settings = await getOrCreateAutomationSettings(organizationId);
    const reportDate =
      String(req.body?.reportDate || '').trim() ||
      getPreviousDateKeyInTimezone(new Date(), settings.timezone || 'Asia/Kolkata');
    const actorEmail = normalizeEmail(req.user?.email || 'admin');
    if (req.body?.async === true) {
      executeAutomationForDate({
        organizationId,
        reportDate,
        triggerType: 'manual',
        initiatedBy: actorEmail,
        forceRegenerate: true,
      }).catch((err) => {
        console.error('[Automation] Async manual run failed:', err?.message || err);
      });
      return res.status(202).json({ data: { started: true, reportDate } });
    }
    const result = await executeAutomationForDate({
      organizationId,
      reportDate,
      triggerType: 'manual',
      initiatedBy: actorEmail,
      forceRegenerate: true,
    });
    return res.json({ data: result });
  } catch (error) {
    return next(error);
  }
}

export async function runAutomationForDateHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const reportDate = String(req.body?.reportDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
      return res.status(400).json({ error: 'Valid reportDate (YYYY-MM-DD) is required.' });
    }
    const actorEmail = normalizeEmail(req.user?.email || 'admin');
    if (req.body?.async === true) {
      executeAutomationForDate({
        organizationId,
        reportDate,
        triggerType: 'historical',
        initiatedBy: actorEmail,
        forceRegenerate: true,
      }).catch((err) => {
        console.error('[Automation] Async historical run failed:', err?.message || err);
      });
      return res.status(202).json({ data: { started: true, reportDate } });
    }
    const result = await executeAutomationForDate({
      organizationId,
      reportDate,
      triggerType: 'historical',
      initiatedBy: actorEmail,
      forceRegenerate: true,
    });
    return res.json({ data: result });
  } catch (error) {
    return next(error);
  }
}

export async function retryExecutionHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const log = await AutomationExecutionLog.findOne({
      _id: mongoose.isValidObjectId(req.params.id) ? req.params.id : null,
      organizationId,
    });
    const byExecId =
      log ||
      (await AutomationExecutionLog.findOne({
        executionId: req.params.id,
        organizationId,
      }));
    if (!byExecId) {
      return res.status(404).json({ error: 'Execution record not found.' });
    }
    const actorEmail = normalizeEmail(req.user?.email || 'admin');
    if (req.body?.async === true) {
      executeAutomationForDate({
        organizationId,
        reportDate: byExecId.reportDate,
        triggerType: 'retry',
        initiatedBy: actorEmail,
        forceRegenerate: true,
      }).catch((err) => {
        console.error('[Automation] Async retry run failed:', err?.message || err);
      });
      return res.status(202).json({ data: { started: true, reportDate: byExecId.reportDate } });
    }
    const result = await executeAutomationForDate({
      organizationId,
      reportDate: byExecId.reportDate,
      triggerType: 'retry',
      initiatedBy: actorEmail,
      forceRegenerate: true,
    });
    return res.json({ data: result });
  } catch (error) {
    return next(error);
  }
}

export async function cancelExecutionHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const result = await cancelExecution({
      organizationId,
      idOrExecutionId: req.params.id,
      actorEmail: normalizeEmail(req.user?.email || 'admin'),
    });
    if (!result.found) {
      return res.status(404).json({ error: 'Execution record not found.' });
    }
    return res.json({ data: result });
  } catch (error) {
    return next(error);
  }
}

export async function listExecutionLogsHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const query = { organizationId };
    if (req.query?.status) query.status = String(req.query.status).trim();
    if (req.query?.reportDate) query.reportDate = String(req.query.reportDate).trim();
    if (req.query?.q) {
      const rx = new RegExp(String(req.query.q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      query.$or = [{ executionId: rx }, { reportDate: rx }, { initiatedBy: rx }, { errorDetails: rx }];
    }
    const page = Math.max(1, Number(req.query?.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query?.limit || 15)));
    const [items, total] = await Promise.all([
      AutomationExecutionLog.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AutomationExecutionLog.countDocuments(query),
    ]);
    return res.json({
      data: items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getExecutionDetailHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const doc = mongoose.isValidObjectId(req.params.id)
      ? await AutomationExecutionLog.findOne({ _id: req.params.id, organizationId }).lean()
      : await AutomationExecutionLog.findOne({ executionId: req.params.id, organizationId }).lean();
    if (!doc) {
      return res.status(404).json({ error: 'Execution log not found.' });
    }
    return res.json({ data: doc });
  } catch (error) {
    return next(error);
  }
}

export async function listGeneratedReportsHandler(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const query = { organizationId };
    if (req.query?.reportDate) query.reportDate = String(req.query.reportDate).trim();
    if (req.query?.reportKey) query.reportKey = String(req.query.reportKey).trim();
    if (req.query?.status) query.status = String(req.query.status).trim();
    const items = await GeneratedReport.find(query).sort({ reportDate: -1, createdAt: -1 }).limit(100).lean();
    return res.json({ data: items });
  } catch (error) {
    return next(error);
  }
}

export async function triggerScheduledAutomationHandler(req, res, next) {
  try {
    const configuredSecret = process.env.AUTOMATION_CRON_SECRET || '';
    const providedSecret = String(req.headers['x-automation-secret'] || '');
    if (!configuredSecret || !providedSecret) {
      return res.status(401).json({ error: 'Unauthorized automation trigger.' });
    }
    const a = Buffer.from(configuredSecret);
    const b = Buffer.from(providedSecret);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Invalid automation secret.' });
    }
    const organizationId = String(req.body?.organizationId || 'default').trim();
    const force = Boolean(req.body?.force);
    const result = await runScheduledAutomationTick({ organizationId, force });
    return res.json({ data: result });
  } catch (error) {
    return next(error);
  }
}
