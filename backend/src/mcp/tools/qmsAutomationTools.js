import { z } from 'zod';
import { AutomationExecutionLog } from '../../models/AutomationExecutionLog.js';
import { GeneratedReport } from '../../models/GeneratedReport.js';
import {
  buildStructuredReport,
  collectReportDataset,
  getPreviousDateKeyInTimezone,
} from '../../services/reportDataService.js';
import {
  buildReportFileName,
  generateReportExcelBuffer,
  generateReportPdfBuffer,
} from '../../services/reportFileService.js';
import {
  ensureDateFolderHierarchy,
  getAuthorizedDriveClient,
  uploadOrReplaceReportFile,
} from '../../services/googleDriveService.js';
import {
  executeAutomationForDate,
  getOrCreateAutomationSettings,
} from '../../services/automationRunnerService.js';

const REPORT_KEY_ALIASES = {
  daily_quality_summary: 'daily_quality_summary',
  iir: 'iir',
  iir_report: 'iir',
  ncr: 'ncr',
  ncr_report: 'ncr',
  grn: 'grn',
  grn_report: 'grn',
  drn: 'drn',
  drn_report: 'drn',
  inspection_report: 'inspection_report',
  rejection_summary: 'rejection_summary',
  pending_approvals: 'pending_approvals',
  supplier_performance: 'supplier_performance',
  conditional_approval: 'conditional_approval',
};

const REPORT_KEY_ENUM = z.enum(Object.keys(REPORT_KEY_ALIASES));

export function registerQmsAutomationTools({ registerSecuredTool, mcpAuth }) {
  registerSecuredTool(
    'generate_quality_report',
    {
      title: 'Generate Quality Report',
      description:
        'Generate a PDF or Excel QMS report for a specific reportType and reportDate using real Qualiflow data. Requires confirmAction=true.',
      inputSchema: {
        reportType: REPORT_KEY_ENUM,
        reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        format: z.enum(['pdf', 'xlsx']).default('pdf'),
        confirmAction: z.boolean().default(false),
      },
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ reportType, reportDate, format = 'pdf', confirmAction }) => {
      const targetDate = reportDate || getPreviousDateKeyInTimezone(new Date(), 'Asia/Kolkata');
      if (!confirmAction) {
        return {
          confirmationRequired: true,
          message: `Please confirm generating ${reportType} (${format.toUpperCase()}) for ${targetDate} by re-calling with confirmAction: true.`,
        };
      }
      const canonicalKey = REPORT_KEY_ALIASES[reportType];
      const dataset = await collectReportDataset(targetDate, 'Asia/Kolkata');
      const structured = buildStructuredReport(canonicalKey, dataset);
      const fileName = buildReportFileName(structured.title, format);
      const buffer =
        format === 'xlsx'
          ? await generateReportExcelBuffer(structured)
          : await generateReportPdfBuffer(structured);

      return {
        generated: true,
        reportDate: targetDate,
        reportType: canonicalKey,
        format,
        fileName,
        sizeBytes: buffer.length,
        recordCount: Number(structured.recordCount || 0),
        summary: structured.summary || [],
        previewRows: (structured.rows || []).slice(0, 15),
      };
    }
  );

  registerSecuredTool(
    'archive_report_to_drive',
    {
      title: 'Archive Report to Google Drive',
      description:
        'Generate and upload a QMS PDF/Excel report into Google Drive under Qualiflow - Daily Reports/Year/Month/DD-MM-YYYY. Requires confirmAction=true.',
      inputSchema: {
        reportType: REPORT_KEY_ENUM,
        reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        format: z.enum(['pdf', 'xlsx']).default('pdf'),
        confirmAction: z.boolean().default(false),
      },
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ reportType, reportDate, format = 'pdf', confirmAction }) => {
      const organizationId = mcpAuth.organizationId || 'default';
      const targetDate = reportDate || getPreviousDateKeyInTimezone(new Date(), 'Asia/Kolkata');
      if (!confirmAction) {
        return {
          confirmationRequired: true,
          message: `Please confirm archiving ${reportType} (${format.toUpperCase()}) for ${targetDate} to Google Drive by passing confirmAction: true.`,
        };
      }

      const canonicalKey = REPORT_KEY_ALIASES[reportType];
      const settings = await getOrCreateAutomationSettings(organizationId);
      const dataset = await collectReportDataset(targetDate, settings.timezone || 'Asia/Kolkata');
      const structured = buildStructuredReport(canonicalKey, dataset);
      const fileName = buildReportFileName(structured.title, format);
      const buffer =
        format === 'xlsx'
          ? await generateReportExcelBuffer(structured)
          : await generateReportPdfBuffer(structured);
      const mimeType =
        format === 'xlsx'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/pdf';

      const { drive, integration } = await getAuthorizedDriveClient(organizationId);
      const folderRes = await ensureDateFolderHierarchy({
        drive,
        rootFolderId: settings.driveRootFolderId || integration?.rootFolderId || '',
        rootFolderName:
          settings.driveRootFolderName ||
          integration?.rootFolderName ||
          'Qualiflow - Daily Reports',
        reportDate: targetDate,
      });

      const uploaded = await uploadOrReplaceReportFile({
        drive,
        folderId: folderRes.folderId,
        fileName,
        mimeType,
        buffer,
      });

      await GeneratedReport.findOneAndUpdate(
        {
          organizationId,
          reportDate: targetDate,
          reportKey: canonicalKey,
          format,
        },
        {
          $set: {
            executionId: `MCP-${Date.now()}`,
            reportName: structured.title,
            fileName,
            driveFolderId: folderRes.folderId,
            driveFileId: uploaded.driveFileId,
            driveFileUrl: uploaded.driveFileUrl,
            sizeBytes: uploaded.sizeBytes,
            recordCount: Number(structured.recordCount || 0),
            status: 'uploaded',
            error: '',
          },
        },
        { upsert: true, new: true }
      );

      return {
        archived: true,
        reportDate: targetDate,
        fileName,
        format,
        driveFolderUrl: folderRes.folderUrl,
        driveFileUrl: uploaded.driveFileUrl,
        sizeBytes: uploaded.sizeBytes,
      };
    }
  );

  registerSecuredTool(
    'run_report_automation',
    {
      title: 'Run Report Automation',
      description:
        'Execute the full QMS daily report automation batch for a date using existing AutomationSettings and concurrency locks. Requires confirmAction=true.',
      inputSchema: {
        reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        forceRegenerate: z.boolean().default(false),
        confirmAction: z.boolean().default(false),
      },
      annotations: { readOnlyHint: false, idempotentHint: false },
    },
    async ({ reportDate, forceRegenerate = false, confirmAction }) => {
      const organizationId = mcpAuth.organizationId || 'default';
      const settings = await getOrCreateAutomationSettings(organizationId);
      const targetDate =
        reportDate || getPreviousDateKeyInTimezone(new Date(), settings.timezone || 'Asia/Kolkata');

      if (!confirmAction) {
        return {
          confirmationRequired: true,
          message: `Please confirm running report automation for ${targetDate} (forceRegenerate=${forceRegenerate}) by passing confirmAction: true.`,
        };
      }

      const result = await executeAutomationForDate({
        organizationId,
        reportDate: targetDate,
        triggerType: 'manual',
        initiatedBy: `mcp:${mcpAuth.user.email}`,
        forceRegenerate,
      });

      if (result?.skipped) {
        return {
          skipped: true,
          reportDate: targetDate,
          reason: result.reason,
          jobStatus: result.job?.status || 'Completed',
        };
      }

      return {
        started: true,
        executionId: result?.execution?.executionId,
        reportDate: targetDate,
        status: result?.execution?.status,
        generatedCount: result?.execution?.generatedCount ?? 0,
        uploadedCount: result?.execution?.uploadedCount ?? 0,
        failedCount: result?.execution?.failedCount ?? 0,
        driveFolderUrl: result?.execution?.driveFolderUrl || '',
      };
    }
  );

  registerSecuredTool(
    'retry_failed_automation',
    {
      title: 'Retry Failed Automation',
      description:
        'Retry a failed or partially completed automation execution by executionId. Requires confirmAction=true.',
      inputSchema: {
        executionId: z.string().min(4).max(80),
        confirmAction: z.boolean().default(false),
      },
      annotations: { readOnlyHint: false, idempotentHint: false },
    },
    async ({ executionId, confirmAction }) => {
      const organizationId = mcpAuth.organizationId || 'default';
      const existing = await AutomationExecutionLog.findOne({
        organizationId,
        executionId: executionId.trim(),
      }).lean();
      if (!existing) {
        throw new Error(`Execution "${executionId}" not found.`);
      }
      if (!['Failed', 'Partially Completed'].includes(existing.status)) {
        return {
          skipped: true,
          executionId: existing.executionId,
          status: existing.status,
          message: 'Only Failed or Partially Completed executions can be retried.',
        };
      }
      if (!confirmAction) {
        return {
          confirmationRequired: true,
          message: `Please confirm retrying execution ${existing.executionId} for ${existing.reportDate} by passing confirmAction: true.`,
        };
      }

      const result = await executeAutomationForDate({
        organizationId,
        reportDate: existing.reportDate,
        triggerType: 'retry',
        initiatedBy: `mcp:${mcpAuth.user.email}`,
        forceRegenerate: true,
      });

      return {
        retried: true,
        executionId: result?.execution?.executionId,
        reportDate: existing.reportDate,
        status: result?.execution?.status,
        uploadedCount: result?.execution?.uploadedCount ?? 0,
        failedCount: result?.execution?.failedCount ?? 0,
      };
    }
  );
}
