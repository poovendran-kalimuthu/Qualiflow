import { z } from 'zod';
import { Task } from '../../models/Task.js';
import { Ncr } from '../../models/Ncr.js';
import { Dir } from '../../models/Dir.js';
import { AutomationSettings } from '../../models/AutomationSettings.js';
import { AutomationJob } from '../../models/AutomationJob.js';
import { AutomationExecutionLog } from '../../models/AutomationExecutionLog.js';
import { GeneratedReport } from '../../models/GeneratedReport.js';
import { GoogleDriveIntegration } from '../../models/GoogleDriveIntegration.js';
import {
  formatDateKeyInTimezone,
  getDayUtcBounds,
  getPreviousDateKeyInTimezone,
} from '../../services/reportDataService.js';
import { computeNextScheduledRun, getOrCreateAutomationSettings } from '../../services/automationRunnerService.js';

function escapeRx(val = '') {
  return String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function clampLimit(val, maxAllowed = 50, fallback = 20) {
  const n = Number(val || fallback);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, maxAllowed);
}

function resolvePeriodBounds({ period = 'today', startDate, endDate, timezone = 'Asia/Kolkata' }) {
  const todayKey = formatDateKeyInTimezone(new Date(), timezone);
  let fromKey = todayKey;
  let toKey = todayKey;

  if (period === 'yesterday') {
    fromKey = getPreviousDateKeyInTimezone(new Date(), timezone);
    toKey = fromKey;
  } else if (period === 'this_week') {
    const dt = new Date(`${todayKey}T00:00:00.000Z`);
    const day = dt.getUTCDay();
    const diff = day === 0 ? 6 : day - 1;
    const monday = new Date(dt.getTime() - diff * 86400000);
    fromKey = monday.toISOString().slice(0, 10);
    toKey = todayKey;
  } else if (period === 'this_month') {
    fromKey = `${todayKey.slice(0, 7)}-01`;
    toKey = todayKey;
  } else if (period === 'custom' && startDate && endDate) {
    fromKey = startDate;
    toKey = endDate;
  }

  const { startUtc } = getDayUtcBounds(fromKey, timezone);
  const { endUtc } = getDayUtcBounds(toKey, timezone);
  return { fromKey, toKey, startUtc, endUtc };
}

function buildInspectorTaskScope(user) {
  if (!['QC Inspector', 'Tester'].includes(user?.role)) {
    return {};
  }
  const email = String(user.email || '').toLowerCase();
  return {
    $or: [
      { assignedToEmail: email },
      { 'assignedInspectors.email': email },
    ],
  };
}

export function registerQmsReadTools({ registerSecuredTool, mcpAuth }) {
  const maxLimit = mcpAuth?.settings?.maxResultSize || 50;

  registerSecuredTool(
    'get_system_status',
    {
      title: 'Get System Status',
      description: 'Check MCP server connectivity, timestamp, and authenticated Qualiflow user role.',
      inputSchema: {},
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async () => ({
      server: 'qualiflow-qms-mcp',
      status: 'ok',
      timestamp: new Date().toISOString(),
      timezone: 'Asia/Kolkata',
      authenticatedUser: {
        email: mcpAuth.user.email,
        name: mcpAuth.user.name,
        role: mcpAuth.user.role,
      },
      organizationId: mcpAuth.organizationId,
      grantedScopes: mcpAuth.scopes,
    })
  );

  registerSecuredTool(
    'get_quality_summary',
    {
      title: 'Get Quality Summary',
      description:
        'Retrieve QMS quality statistics (tasks, IIR acceptance/rejection, NCRs, DIR hours) for today, yesterday, this_week, this_month, or custom date range.',
      inputSchema: {
        period: z
          .enum(['today', 'yesterday', 'this_week', 'this_month', 'custom'])
          .default('today'),
        startDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        endDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ period = 'today', startDate, endDate }) => {
      const { fromKey, toKey, startUtc, endUtc } = resolvePeriodBounds({
        period,
        startDate,
        endDate,
      });
      const window = { $gte: startUtc, $lte: endUtc };
      const scopeFilter = buildInspectorTaskScope(mcpAuth.user);

      const [tasks, ncrs, dirs] = await Promise.all([
        Task.find({
          ...scopeFilter,
          $or: [{ createdAt: window }, { updatedAt: window }, { 'iirReport.completedAt': window }],
        }).lean(),
        Ncr.find({
          $or: [{ createdAt: window }, { updatedAt: window }, { reviewedAt: window }],
        }).lean(),
        Dir.find({
          reportDate: { $gte: fromKey, $lte: toKey },
        }).lean(),
      ]);

      const inwardTasks = tasks.filter((t) => t.category === 'Inward Inspection');
      const totalReceivedQty = inwardTasks.reduce(
        (s, t) => s + Number(t.iirReport?.receivedQty ?? t.details?.receivedQty ?? 0),
        0
      );
      const totalSampledQty = inwardTasks.reduce(
        (s, t) => s + Number(t.iirReport?.sampledQty ?? 0),
        0
      );
      const totalAcceptedQty = inwardTasks.reduce(
        (s, t) => s + Number(t.iirReport?.acceptedQty ?? 0),
        0
      );
      const totalRejectedQty = inwardTasks.reduce(
        (s, t) => s + Number(t.iirReport?.rejectedQty ?? 0),
        0
      );

      const inspectedDenom = totalAcceptedQty + totalRejectedQty;
      const acceptanceRatePct =
        inspectedDenom > 0 ? Math.round((totalAcceptedQty / inspectedDenom) * 1000) / 10 : null;
      const rejectionRatePct =
        inspectedDenom > 0 ? Math.round((totalRejectedQty / inspectedDenom) * 1000) / 10 : null;

      return {
        dateRange: { period, fromDate: fromKey, toDate: toKey, timezone: 'Asia/Kolkata' },
        tasks: {
          total: tasks.length,
          completed: tasks.filter((t) => t.status === 'Complete').length,
          inReview: tasks.filter((t) => t.status === 'Review').length,
          inwardInspectionCount: inwardTasks.length,
        },
        inwardQuantities: {
          totalReceivedQty,
          totalSampledQty,
          totalAcceptedQty,
          totalRejectedQty,
          acceptanceRate: {
            valuePct: acceptanceRatePct,
            numerator: totalAcceptedQty,
            denominator: inspectedDenom,
            definition: 'acceptedQty / (acceptedQty + rejectedQty)',
          },
          rejectionRate: {
            valuePct: rejectionRatePct,
            numerator: totalRejectedQty,
            denominator: inspectedDenom,
            definition: 'rejectedQty / (acceptedQty + rejectedQty)',
          },
        },
        ncrs: {
          total: ncrs.length,
          openOrReview: ncrs.filter((n) => ['Review', 'Pending Approval'].includes(n.status)).length,
          drnIssued: ncrs.filter((n) => Boolean(n.drnNumber) || n.status === 'DRN Issued').length,
          conditionallyApprovedQty: ncrs.reduce(
            (s, n) => s + Number(n.conditionallyApprovedQty || 0),
            0
          ),
        },
        dirs: {
          count: dirs.length,
          totalWorkedHours: Math.round(
            dirs.reduce((s, d) => s + Number(d.totals?.totalActualWorkedHours || 0), 0) * 100
          ) / 100,
        },
      };
    }
  );

  registerSecuredTool(
    'get_iir_records',
    {
      title: 'Get IIR Records',
      description: 'Retrieve paginated Inward Inspection Report (IIR) records from Qualiflow tasks.',
      inputSchema: {
        status: z.enum(['To Do', 'In Progress', 'Review', 'Complete']).optional(),
        subCategory: z.string().max(100).optional(),
        vendorName: z.string().max(120).optional(),
        partNumber: z.string().max(120).optional(),
        iirNumber: z.string().max(80).optional(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        page: z.number().int().min(1).default(1),
        limit: z.number().int().min(1).max(200).default(20),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (args) => {
      const page = args.page || 1;
      const limit = clampLimit(args.limit, maxLimit, 20);
      const filter = {
        category: 'Inward Inspection',
        ...buildInspectorTaskScope(mcpAuth.user),
      };
      if (args.status) filter.status = args.status;
      if (args.subCategory) filter.subCategory = args.subCategory;
      if (args.iirNumber) filter.iirNumber = new RegExp(escapeRx(args.iirNumber), 'i');
      if (args.vendorName) filter['details.vendorName'] = new RegExp(escapeRx(args.vendorName), 'i');
      if (args.partNumber) filter['details.partNumber'] = new RegExp(escapeRx(args.partNumber), 'i');
      if (args.startDate || args.endDate) {
        filter.createdAt = {};
        if (args.startDate) filter.createdAt.$gte = getDayUtcBounds(args.startDate).startUtc;
        if (args.endDate) filter.createdAt.$lte = getDayUtcBounds(args.endDate).endUtc;
      }

      const [total, rows] = await Promise.all([
        Task.countDocuments(filter),
        Task.find(filter)
          .sort({ updatedAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
      ]);

      return {
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        records: rows.map((t) => ({
          taskCode: t.taskCode,
          iirNumber: t.iirNumber || '',
          title: t.title,
          subCategory: t.subCategory || '',
          partName: t.details?.partName || '',
          partNumber: t.details?.partNumber || '',
          vendorName: t.details?.vendorName || '',
          grnNumber: t.details?.grnNumber || '',
          receivedQty: Number(t.iirReport?.receivedQty ?? t.details?.receivedQty ?? 0),
          sampledQty: Number(t.iirReport?.sampledQty ?? 0),
          acceptedQty: Number(t.iirReport?.acceptedQty ?? 0),
          rejectedQty: Number(t.iirReport?.rejectedQty ?? 0),
          disposition: t.iirReport?.disposition || '',
          ncrNumber: t.iirReport?.ncrNumber || '',
          drnNumber: t.iirReport?.drnNumber || '',
          grnClosed: Boolean(t.iirReport?.grnClosed),
          status: t.status,
          inspectionDate: t.iirReport?.inspectionDate || '',
          completedAt: t.iirReport?.completedAt || null,
          updatedAt: t.updatedAt,
        })),
      };
    }
  );

  registerSecuredTool(
    'get_ncr_records',
    {
      title: 'Get NCR Records',
      description: 'Retrieve Non-Conformance Report (NCR) records with rejection quantities, conditional approvals, and manager decisions.',
      inputSchema: {
        ncrNumber: z.string().max(80).optional(),
        iirNumber: z.string().max(80).optional(),
        status: z.string().max(60).optional(),
        vendorName: z.string().max(120).optional(),
        partNumber: z.string().max(120).optional(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        page: z.number().int().min(1).default(1),
        limit: z.number().int().min(1).max(200).default(20),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (args) => {
      const page = args.page || 1;
      const limit = clampLimit(args.limit, maxLimit, 20);
      const filter = {};
      if (args.ncrNumber) filter.ncrNumber = new RegExp(escapeRx(args.ncrNumber), 'i');
      if (args.iirNumber) filter.iirNumber = new RegExp(escapeRx(args.iirNumber), 'i');
      if (args.status) filter.status = args.status;
      if (args.vendorName) filter.vendorName = new RegExp(escapeRx(args.vendorName), 'i');
      if (args.partNumber) filter.partNumber = new RegExp(escapeRx(args.partNumber), 'i');
      if (args.startDate || args.endDate) {
        filter.createdAt = {};
        if (args.startDate) filter.createdAt.$gte = getDayUtcBounds(args.startDate).startUtc;
        if (args.endDate) filter.createdAt.$lte = getDayUtcBounds(args.endDate).endUtc;
      }

      const [total, rows] = await Promise.all([
        Ncr.countDocuments(filter),
        Ncr.find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
      ]);

      return {
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        records: rows.map((n) => ({
          ncrNumber: n.ncrNumber,
          iirNumber: n.iirNumber || '',
          taskCode: n.taskCode || '',
          status: n.status,
          category: n.category || '',
          partName: n.partName || '',
          partNumber: n.partNumber || '',
          vendorName: n.vendorName || '',
          grnNumber: n.grnNumber || '',
          receivedQty: Number(n.receivedQty || 0),
          sampledQty: Number(n.sampledQty || 0),
          acceptedQty: Number(n.acceptedQty || 0),
          rejectedQty: Number(n.rejectedQty || 0),
          conditionallyApprovedQty: Number(n.conditionallyApprovedQty || 0),
          rejectedToDrnQty: Number(n.rejectedToDrnQty || 0),
          drnNumber: n.drnNumber || '',
          drnStatus: n.drnStatus || '',
          managerDecision: n.managerDecision || '',
          grnClosed: Boolean(n.grnClosed),
          createdAt: n.createdAt,
        })),
      };
    }
  );

  registerSecuredTool(
    'get_pending_approvals',
    {
      title: 'Get Pending Approvals',
      description:
        'Retrieve records awaiting QC Manager approval across IIRs, NCRs, DRNs, GRNs, and DIRs.',
      inputSchema: {
        limit: z.number().int().min(1).max(200).default(25),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ limit }) => {
      const cap = clampLimit(limit, maxLimit, 25);
      const [tasksInReview, pendingNcrs, pendingDirs] = await Promise.all([
        Task.find({ status: 'Review' }).sort({ updatedAt: -1 }).limit(cap).lean(),
        Ncr.find({
          $or: [
            { status: { $in: ['Review', 'Pending Approval'] } },
            { drnStatus: 'Pending Approval' },
            { grnClosed: false, drnNumber: { $ne: '' }, drnStatus: 'Approved' },
          ],
        })
          .sort({ updatedAt: -1 })
          .limit(cap)
          .lean(),
        Dir.find({ status: 'Pending Approval' }).sort({ updatedAt: -1 }).limit(cap).lean(),
      ]);

      return {
        summary: {
          iirOrTaskReviews: tasksInReview.length,
          ncrDrnGrnReviews: pendingNcrs.length,
          dirApprovals: pendingDirs.length,
        },
        tasksInReview: tasksInReview.map((t) => ({
          taskCode: t.taskCode,
          iirNumber: t.iirNumber || '',
          category: t.category,
          title: t.title,
          vendorName: t.details?.vendorName || '',
          partName: t.details?.partName || '',
          submittedForReviewAt: t.iirReport?.submittedForReviewAt || t.updatedAt,
        })),
        ncrAndDrnPending: pendingNcrs.map((n) => ({
          ncrNumber: n.ncrNumber,
          iirNumber: n.iirNumber || '',
          drnNumber: n.drnNumber || '',
          status: n.status,
          drnStatus: n.drnStatus || '',
          grnClosed: Boolean(n.grnClosed),
          partName: n.partName || '',
          vendorName: n.vendorName || '',
          rejectedQty: Number(n.rejectedQty || 0),
        })),
        dirPending: pendingDirs.map((d) => ({
          dirNumber: d.dirNumber,
          reportDate: d.reportDate,
          staffName: d.staffName,
          status: d.status,
        })),
      };
    }
  );

  registerSecuredTool(
    'get_grn_status',
    {
      title: 'Get GRN Status',
      description: 'Retrieve GRN readiness and closure status from inward inspection tasks and NCRs.',
      inputSchema: {
        grnNumber: z.string().max(80).optional(),
        closedOnly: z.boolean().optional(),
        page: z.number().int().min(1).default(1),
        limit: z.number().int().min(1).max(200).default(20),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (args) => {
      const page = args.page || 1;
      const limit = clampLimit(args.limit, maxLimit, 20);
      const filter = {
        category: 'Inward Inspection',
        ...buildInspectorTaskScope(mcpAuth.user),
      };
      if (args.grnNumber) filter['details.grnNumber'] = new RegExp(escapeRx(args.grnNumber), 'i');
      if (typeof args.closedOnly === 'boolean') filter['iirReport.grnClosed'] = args.closedOnly;

      const [total, tasks] = await Promise.all([
        Task.countDocuments(filter),
        Task.find(filter)
          .sort({ updatedAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
      ]);

      return {
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        records: tasks.map((t) => ({
          grnNumber: t.details?.grnNumber || '',
          taskCode: t.taskCode,
          iirNumber: t.iirNumber || '',
          partName: t.details?.partName || '',
          vendorName: t.details?.vendorName || '',
          taskStatus: t.status,
          acceptedQty: Number(t.iirReport?.acceptedQty ?? 0),
          rejectedQty: Number(t.iirReport?.rejectedQty ?? 0),
          ncrNumber: t.iirReport?.ncrNumber || '',
          drnNumber: t.iirReport?.drnNumber || '',
          grnClosed: Boolean(t.iirReport?.grnClosed),
          grnClosedAt: t.iirReport?.grnClosedAt || null,
        })),
      };
    }
  );

  registerSecuredTool(
    'get_drn_records',
    {
      title: 'Get DRN Records',
      description: 'Retrieve Delivery Rejection Note (DRN) records from the Inward Inspection NCR workflow.',
      inputSchema: {
        drnNumber: z.string().max(80).optional(),
        drnStatus: z.enum(['', 'Pending Approval', 'Approved']).optional(),
        vendorName: z.string().max(120).optional(),
        page: z.number().int().min(1).default(1),
        limit: z.number().int().min(1).max(200).default(20),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (args) => {
      const page = args.page || 1;
      const limit = clampLimit(args.limit, maxLimit, 20);
      const filter = {
        $or: [{ drnNumber: { $ne: '' } }, { status: 'DRN Issued' }],
      };
      if (args.drnNumber) filter.drnNumber = new RegExp(escapeRx(args.drnNumber), 'i');
      if (args.drnStatus) filter.drnStatus = args.drnStatus;
      if (args.vendorName) filter.vendorName = new RegExp(escapeRx(args.vendorName), 'i');

      const [total, rows] = await Promise.all([
        Ncr.countDocuments(filter),
        Ncr.find(filter)
          .sort({ updatedAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
      ]);

      return {
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        records: rows.map((n) => ({
          drnNumber: n.drnNumber || '',
          ncrNumber: n.ncrNumber,
          iirNumber: n.iirNumber || '',
          taskCode: n.taskCode || '',
          partName: n.partName || '',
          partNumber: n.partNumber || '',
          vendorName: n.vendorName || '',
          grnNumber: n.grnNumber || '',
          rejectedToDrnQty: Number(n.rejectedToDrnQty || n.rejectedQty || 0),
          drnStatus: n.drnStatus || '',
          drnApprovedByName: n.drnApprovedByName || '',
          drnApprovedAt: n.drnApprovedAt || null,
          invoiceNumber: n.drnApprovalConfirmation?.invoiceNumber || '',
          poNumber: n.drnApprovalConfirmation?.poNumber || '',
          grnClosed: Boolean(n.grnClosed),
        })),
      };
    }
  );

  registerSecuredTool(
    'trace_material',
    {
      title: 'Trace Material',
      description:
        'Trace a lot end-to-end: Material received (GRN) -> Inspection task -> IIR -> NCR -> Conditional approval / DRN -> GRN closure.',
      inputSchema: {
        reference: z.string().min(2).max(100),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ reference }) => {
      const rx = new RegExp(escapeRx(reference.trim()), 'i');
      const [taskMatch, ncrMatch] = await Promise.all([
        Task.findOne({
          $or: [
            { taskCode: rx },
            { iirNumber: rx },
            { 'details.grnNumber': rx },
            { 'iirReport.ncrNumber': rx },
            { 'iirReport.drnNumber': rx },
          ],
        }).lean(),
        Ncr.findOne({
          $or: [{ ncrNumber: rx }, { drnNumber: rx }, { iirNumber: rx }, { grnNumber: rx }, { taskCode: rx }],
        }).lean(),
      ]);

      const task =
        taskMatch ||
        (ncrMatch?.taskId ? await Task.findById(ncrMatch.taskId).lean() : null);
      const ncr =
        ncrMatch ||
        (task?._id ? await Ncr.findOne({ taskId: task._id }).lean() : null);

      if (!task && !ncr) {
        return { found: false, reference, message: 'No matching material traceability record found.' };
      }

      return {
        found: true,
        reference,
        chain: {
          materialReceived: {
            grnNumber: task?.details?.grnNumber || ncr?.grnNumber || '',
            partName: task?.details?.partName || ncr?.partName || '',
            partNumber: task?.details?.partNumber || ncr?.partNumber || '',
            vendorName: task?.details?.vendorName || ncr?.vendorName || '',
            receivedQty: Number(task?.iirReport?.receivedQty ?? ncr?.receivedQty ?? task?.details?.receivedQty ?? 0),
          },
          inspectionTask: task
            ? {
                taskCode: task.taskCode,
                category: task.category,
                subCategory: task.subCategory,
                status: task.status,
                assignedTo: task.assignedTo,
                createdAt: task.createdAt,
              }
            : null,
          iir: task
            ? {
                iirNumber: task.iirNumber || '',
                inspectionDate: task.iirReport?.inspectionDate || '',
                sampledQty: Number(task.iirReport?.sampledQty ?? 0),
                acceptedQty: Number(task.iirReport?.acceptedQty ?? 0),
                rejectedQty: Number(task.iirReport?.rejectedQty ?? 0),
                disposition: task.iirReport?.disposition || '',
              }
            : null,
          ncr: ncr
            ? {
                ncrNumber: ncr.ncrNumber,
                status: ncr.status,
                rejectedQty: Number(ncr.rejectedQty || 0),
                managerDecision: ncr.managerDecision || '',
              }
            : null,
          dispositionAndDrn: ncr
            ? {
                conditionallyApprovedQty: Number(ncr.conditionallyApprovedQty || 0),
                drnNumber: ncr.drnNumber || '',
                drnStatus: ncr.drnStatus || '',
                rejectedToDrnQty: Number(ncr.rejectedToDrnQty || 0),
                drnApprovedAt: ncr.drnApprovedAt || null,
              }
            : null,
          grnClosure: {
            grnClosed: Boolean(ncr?.grnClosed ?? task?.iirReport?.grnClosed),
            grnClosedAt: ncr?.grnClosedAt || task?.iirReport?.grnClosedAt || null,
          },
        },
      };
    }
  );

  registerSecuredTool(
    'get_supplier_performance',
    {
      title: 'Get Supplier Performance',
      description: 'Compute supplier-wise inward inspection quantities, acceptance rate, rejection rate, and NCR/DRN counts.',
      inputSchema: {
        vendorName: z.string().max(120).optional(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        limit: z.number().int().min(1).max(100).default(25),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (args) => {
      const cap = clampLimit(args.limit, maxLimit, 25);
      const taskFilter = {
        category: 'Inward Inspection',
        ...buildInspectorTaskScope(mcpAuth.user),
      };
      if (args.vendorName) {
        taskFilter['details.vendorName'] = new RegExp(escapeRx(args.vendorName), 'i');
      }
      if (args.startDate || args.endDate) {
        taskFilter.createdAt = {};
        if (args.startDate) taskFilter.createdAt.$gte = getDayUtcBounds(args.startDate).startUtc;
        if (args.endDate) taskFilter.createdAt.$lte = getDayUtcBounds(args.endDate).endUtc;
      }

      const [tasks, ncrs] = await Promise.all([
        Task.find(taskFilter).lean(),
        Ncr.find(args.vendorName ? { vendorName: new RegExp(escapeRx(args.vendorName), 'i') } : {}).lean(),
      ]);

      const byVendor = new Map();
      for (const t of tasks) {
        const vendor = String(t.details?.vendorName || 'Unspecified Vendor').trim() || 'Unspecified Vendor';
        if (!byVendor.has(vendor)) {
          byVendor.set(vendor, {
            vendorName: vendor,
            lotCount: 0,
            completedLots: 0,
            receivedQty: 0,
            sampledQty: 0,
            acceptedQty: 0,
            rejectedQty: 0,
            ncrCount: 0,
            drnCount: 0,
          });
        }
        const agg = byVendor.get(vendor);
        agg.lotCount += 1;
        if (t.status === 'Complete') agg.completedLots += 1;
        agg.receivedQty += Number(t.iirReport?.receivedQty ?? t.details?.receivedQty ?? 0);
        agg.sampledQty += Number(t.iirReport?.sampledQty ?? 0);
        agg.acceptedQty += Number(t.iirReport?.acceptedQty ?? 0);
        agg.rejectedQty += Number(t.iirReport?.rejectedQty ?? 0);
      }

      for (const n of ncrs) {
        const vendor = String(n.vendorName || 'Unspecified Vendor').trim() || 'Unspecified Vendor';
        if (!byVendor.has(vendor)) continue;
        const agg = byVendor.get(vendor);
        agg.ncrCount += 1;
        if (n.drnNumber || n.status === 'DRN Issued') agg.drnCount += 1;
      }

      const suppliers = Array.from(byVendor.values())
        .map((s) => {
          const denom = s.acceptedQty + s.rejectedQty;
          return {
            ...s,
            acceptanceRatePct: denom > 0 ? Math.round((s.acceptedQty / denom) * 1000) / 10 : null,
            rejectionRatePct: denom > 0 ? Math.round((s.rejectedQty / denom) * 1000) / 10 : null,
            metricDenominatorQty: denom,
          };
        })
        .sort((a, b) => b.lotCount - a.lotCount)
        .slice(0, cap);

      return {
        metricDefinition: 'acceptanceRatePct = acceptedQty / (acceptedQty + rejectedQty); low lotCount/denominator should be interpreted cautiously.',
        supplierCount: suppliers.length,
        suppliers,
      };
    }
  );

  registerSecuredTool(
    'get_automation_status',
    {
      title: 'Get Automation Status',
      description: 'Retrieve automated daily report settings, next scheduled run, execution counts, and Google Drive status.',
      inputSchema: {},
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async () => {
      const organizationId = mcpAuth.organizationId || 'default';
      const settings = await getOrCreateAutomationSettings(organizationId);
      const [driveDoc, lastSuccess, failedJobs, pendingJobs, totalReports, uploadedReports] =
        await Promise.all([
          GoogleDriveIntegration.findOne({ organizationId }).lean(),
          AutomationExecutionLog.findOne({ organizationId, status: 'Completed' })
            .sort({ completedAt: -1 })
            .lean(),
          AutomationJob.countDocuments({
            organizationId,
            status: { $in: ['Failed', 'Partially Completed'] },
          }),
          AutomationJob.countDocuments({
            organizationId,
            status: { $in: ['Scheduled', 'Pending', 'Generating Reports', 'Uploading', 'Retrying'] },
          }),
          GeneratedReport.countDocuments({ organizationId }),
          GeneratedReport.countDocuments({ organizationId, status: 'uploaded' }),
        ]);

      return {
        automationEnabled: Boolean(settings.enabled),
        frequency: settings.frequency,
        executionTime: settings.executionTime,
        timezone: settings.timezone,
        lastExecution: lastSuccess
          ? {
              executionId: lastSuccess.executionId,
              reportDate: lastSuccess.reportDate,
              completedAt: lastSuccess.completedAt,
              uploadedCount: lastSuccess.uploadedCount,
            }
          : null,
        nextScheduledExecution: computeNextScheduledRun(settings),
        reports: { totalGenerated: totalReports, uploadedToDrive: uploadedReports },
        jobs: { failedOrPartial: failedJobs, pending: pendingJobs },
        googleDrive: {
          status: driveDoc?.status || 'disconnected',
          accountEmail: driveDoc?.accountEmail || '',
          rootFolderName: settings.driveRootFolderName || driveDoc?.rootFolderName || 'Qualiflow - Daily Reports',
        },
      };
    }
  );

  registerSecuredTool(
    'get_generated_reports',
    {
      title: 'Get Generated Reports',
      description: 'Retrieve generated daily report metadata and private Google Drive links.',
      inputSchema: {
        reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        reportKey: z.string().max(60).optional(),
        format: z.enum(['pdf', 'xlsx']).optional(),
        page: z.number().int().min(1).default(1),
        limit: z.number().int().min(1).max(200).default(20),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (args) => {
      const organizationId = mcpAuth.organizationId || 'default';
      const page = args.page || 1;
      const limit = clampLimit(args.limit, maxLimit, 20);
      const filter = { organizationId };
      if (args.reportDate) filter.reportDate = args.reportDate;
      if (args.reportKey) filter.reportKey = args.reportKey;
      if (args.format) filter.format = args.format;

      const [total, rows] = await Promise.all([
        GeneratedReport.countDocuments(filter),
        GeneratedReport.find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
      ]);

      return {
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        records: rows.map((r) => ({
          reportDate: r.reportDate,
          reportKey: r.reportKey,
          reportName: r.reportName,
          fileName: r.fileName,
          format: r.format,
          recordCount: r.recordCount,
          sizeBytes: r.sizeBytes,
          status: r.status,
          driveFileUrl: r.driveFileUrl || '',
          createdAt: r.createdAt,
        })),
      };
    }
  );

  registerSecuredTool(
    'get_automation_history',
    {
      title: 'Get Automation History',
      description: 'Retrieve paginated automation execution logs.',
      inputSchema: {
        reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        status: z.string().max(40).optional(),
        page: z.number().int().min(1).default(1),
        limit: z.number().int().min(1).max(200).default(15),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (args) => {
      const organizationId = mcpAuth.organizationId || 'default';
      const page = args.page || 1;
      const limit = clampLimit(args.limit, maxLimit, 15);
      const filter = { organizationId };
      if (args.reportDate) filter.reportDate = args.reportDate;
      if (args.status) filter.status = args.status;

      const [total, rows] = await Promise.all([
        AutomationExecutionLog.countDocuments(filter),
        AutomationExecutionLog.find(filter)
          .sort({ startedAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
      ]);

      return {
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        records: rows.map((ex) => ({
          executionId: ex.executionId,
          reportDate: ex.reportDate,
          triggerType: ex.triggerType,
          status: ex.status,
          generatedCount: ex.generatedCount,
          uploadedCount: ex.uploadedCount,
          failedCount: ex.failedCount,
          durationMs: ex.durationMs,
          driveFolderUrl: ex.driveFolderUrl || '',
          startedAt: ex.startedAt,
          completedAt: ex.completedAt,
          errorDetails: ex.errorDetails || '',
        })),
      };
    }
  );
}
