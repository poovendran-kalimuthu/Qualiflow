import { Task } from '../models/Task.js';
import { Ncr } from '../models/Ncr.js';
import { Dir } from '../models/Dir.js';
import { DEFAULT_FORMAT_VARS, MasterFormatConfig } from '../models/MasterReference.js';

const TZ_OFFSET_MINUTES = {
  'Asia/Kolkata': 330,
  UTC: 0,
};

function getOffsetMinutes(timezone = 'Asia/Kolkata') {
  if (TZ_OFFSET_MINUTES[timezone] !== undefined) {
    return TZ_OFFSET_MINUTES[timezone];
  }
  return 330;
}

export function formatDateKeyInTimezone(dateInput = new Date(), timezone = 'Asia/Kolkata') {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  } catch {
    const offsetMs = getOffsetMinutes(timezone) * 60 * 1000;
    return new Date(dt.getTime() + offsetMs).toISOString().slice(0, 10);
  }
}

export function getPreviousDateKeyInTimezone(now = new Date(), timezone = 'Asia/Kolkata') {
  const todayKey = formatDateKeyInTimezone(now, timezone);
  const [y, m, d] = todayKey.split('-').map(Number);
  const utcMid = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - 86400000);
  return utcMid.toISOString().slice(0, 10);
}

export function getDayUtcBounds(reportDate, timezone = 'Asia/Kolkata') {
  const match = String(reportDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid reportDate "${reportDate}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const offsetMs = getOffsetMinutes(timezone) * 60 * 1000;
  const startUtc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0) - offsetMs);
  const endUtc = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999) - offsetMs);
  return { startUtc, endUtc };
}

function fmtDateTime(val, timezone = 'Asia/Kolkata') {
  if (!val) return '-';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '-';
  try {
    return dt.toLocaleString('en-IN', { timeZone: timezone, hour12: true });
  } catch {
    return dt.toISOString();
  }
}

export async function collectReportDataset(reportDate, timezone = 'Asia/Kolkata') {
  const { startUtc, endUtc } = getDayUtcBounds(reportDate, timezone);
  const dateWindow = { $gte: startUtc, $lte: endUtc };

  const [
    dayTasks,
    dayNcrs,
    dayDirs,
    pendingTasks,
    pendingNcrs,
    pendingDirs,
    formatDoc,
  ] = await Promise.all([
    Task.find({
      $or: [
        { createdAt: dateWindow },
        { updatedAt: dateWindow },
        { 'iirReport.completedAt': dateWindow },
        { 'iirReport.reviewedAt': dateWindow },
        { 'iirReport.grnClosedAt': dateWindow },
      ],
    })
      .sort({ createdAt: -1 })
      .lean(),
    Ncr.find({
      $or: [
        { createdAt: dateWindow },
        { updatedAt: dateWindow },
        { reviewedAt: dateWindow },
        { drnApprovedAt: dateWindow },
        { grnClosedAt: dateWindow },
      ],
    })
      .sort({ createdAt: -1 })
      .lean(),
    Dir.find({
      $or: [{ reportDate }, { submittedAt: dateWindow }, { approvedAt: dateWindow }],
    })
      .sort({ createdAt: -1 })
      .lean(),
    Task.find({
      $or: [
        { status: { $ne: 'Complete' } },
        { 'iirReport.grnClosed': { $ne: true }, category: 'Inward Inspection' },
      ],
    })
      .sort({ updatedAt: -1 })
      .lean(),
    Ncr.find({ grnClosed: { $ne: true } }).sort({ updatedAt: -1 }).lean(),
    Dir.find({ status: { $in: ['Pending Approval', 'Draft', 'Returned'] } })
      .sort({ updatedAt: -1 })
      .lean(),
    typeof MasterFormatConfig?.findById === 'function'
      ? MasterFormatConfig.findById('default').lean()
      : Promise.resolve(null),
  ]);

  const formatVars = {
    ...DEFAULT_FORMAT_VARS,
    ...(formatDoc || {}),
  };

  return {
    reportDate,
    timezone,
    formatVars,
    dayTasks,
    dayNcrs,
    dayDirs,
    pendingTasks,
    pendingNcrs,
    pendingDirs,
  };
}

export function buildStructuredReport(reportKey, dataset) {
  const {
    reportDate,
    timezone,
    formatVars,
    dayTasks,
    dayNcrs,
    dayDirs,
    pendingTasks,
    pendingNcrs,
    pendingDirs,
  } = dataset;

  const inwardTasks = dayTasks.filter((t) => t.category === 'Inward Inspection');
  const drnNcrs = dayNcrs.filter((n) => Boolean(n.drnNumber) || n.status === 'DRN Issued');

  switch (reportKey) {
    case 'daily_quality_summary': {
      const totalInspected = dayTasks.reduce(
        (sum, t) => sum + Number(t.iirReport?.sampledQty || t.details?.receivedQty || 0),
        0
      );
      const totalAccepted = dayTasks.reduce(
        (sum, t) => sum + Number(t.iirReport?.acceptedQty || 0),
        0
      );
      const totalRejected = dayTasks.reduce(
        (sum, t) => sum + Number(t.iirReport?.rejectedQty || 0),
        0
      );
      const completedTasks = dayTasks.filter((t) => t.status === 'Complete').length;
      const dirTotalHours = dayDirs.reduce(
        (sum, d) => sum + Number(d.totals?.totalActualWorkedHours || 0),
        0
      );

      return {
        reportKey,
        title: 'Daily Quality Summary',
        subtitle: `Operational Summary for ${reportDate} (${timezone})`,
        formatVars,
        kpis: [
          { label: 'Tasks Touched', value: dayTasks.length },
          { label: 'Completed Tasks', value: completedTasks },
          { label: 'Total Inspected Qty', value: totalInspected },
          { label: 'Accepted / Rejected', value: `${totalAccepted} / ${totalRejected}` },
          { label: 'NCRs / DRNs', value: `${dayNcrs.length} / ${drnNcrs.length}` },
          { label: 'DIR Hours Logged', value: `${dirTotalHours.toFixed(2)}h` },
        ],
        columns: ['Module', 'Total Records', 'Completed / Approved', 'Pending / Open', 'Notes'],
        rows: [
          [
            'Inward Inspection (IIR)',
            inwardTasks.length,
            inwardTasks.filter((t) => t.status === 'Complete').length,
            inwardTasks.filter((t) => t.status !== 'Complete').length,
            `Accepted ${inwardTasks.reduce((s, t) => s + Number(t.iirReport?.acceptedQty || 0), 0)} pcs`,
          ],
          [
            'Device Inspection (FIR)',
            dayTasks.filter((t) => t.category === 'Device Inspection').length,
            dayTasks.filter((t) => t.category === 'Device Inspection' && t.status === 'Complete').length,
            dayTasks.filter((t) => t.category === 'Device Inspection' && t.status !== 'Complete').length,
            'Device assembly & final QC',
          ],
          [
            'Vendor-line Inspection (VIR)',
            dayTasks.filter((t) => t.category === 'Vendor-line Inspection').length,
            dayTasks.filter((t) => t.category === 'Vendor-line Inspection' && t.status === 'Complete').length,
            dayTasks.filter((t) => t.category === 'Vendor-line Inspection' && t.status !== 'Complete').length,
            'Supplier line & dispatch QC',
          ],
          [
            'Non-Conformance (NCR)',
            dayNcrs.length,
            dayNcrs.filter((n) => n.grnClosed).length,
            dayNcrs.filter((n) => !n.grnClosed).length,
            `Rejected Qty: ${dayNcrs.reduce((s, n) => s + Number(n.rejectedQty || 0), 0)} pcs`,
          ],
          [
            'Delivery Rejection (DRN)',
            drnNcrs.length,
            drnNcrs.filter((n) => n.drnStatus === 'Approved').length,
            drnNcrs.filter((n) => n.drnStatus !== 'Approved').length,
            'Vendor rejection notes',
          ],
          [
            'Daily Work Logs (DIR)',
            dayDirs.length,
            dayDirs.filter((d) => d.status === 'Approved').length,
            dayDirs.filter((d) => d.status !== 'Approved').length,
            `Total Logged: ${dirTotalHours.toFixed(2)}h`,
          ],
        ],
        recordCount: dayTasks.length + dayNcrs.length + dayDirs.length,
      };
    }

    case 'iir_report': {
      return {
        reportKey,
        title: 'Inward Inspection Report (IIR)',
        subtitle: `Inward & Sub-Assembly Lots for ${reportDate}`,
        formatVars,
        columns: [
          'Task Code',
          'IIR No.',
          'Sub-Category',
          'Part Name',
          'Part No.',
          'Vendor',
          'GRN / WO',
          'Received',
          'Sampled',
          'Accepted',
          'Rejected',
          'Disposition',
          'Status',
        ],
        rows: inwardTasks.map((t) => [
          t.taskCode || '-',
          t.iirNumber || '-',
          t.subCategory || '-',
          t.details?.partName || t.details?.assemblyName || t.title || '-',
          t.details?.partNumber || '-',
          t.details?.vendorName || t.details?.supplierName || '-',
          t.details?.workOrderNumber || t.details?.grnNumber || t.details?.poOrGrnNumber || '-',
          Number(t.details?.receivedQty || 0),
          Number(t.iirReport?.sampledQty || 0),
          Number(t.iirReport?.acceptedQty || 0),
          Number(t.iirReport?.rejectedQty || 0),
          t.iirReport?.disposition || '-',
          t.status || '-',
        ]),
        recordCount: inwardTasks.length,
      };
    }

    case 'ncr_report': {
      return {
        reportKey,
        title: 'Non-Conformance Report (NCR)',
        subtitle: `NCR Register Activity for ${reportDate}`,
        formatVars,
        columns: [
          'NCR No.',
          'IIR No.',
          'DRN No.',
          'Part Name',
          'Part No.',
          'Vendor',
          'GRN / WO',
          'Accepted',
          'Rejected',
          'Cond. Approved',
          'Status',
          'Manager Decision',
        ],
        rows: dayNcrs.map((n) => [
          n.ncrNumber || '-',
          n.iirNumber || '-',
          n.drnNumber || '-',
          n.partName || '-',
          n.partNumber || '-',
          n.vendorName || '-',
          n.grnNumber || '-',
          Number(n.acceptedQty || 0),
          Number(n.rejectedQty || 0),
          Number(n.conditionallyApprovedQty || 0),
          n.status || '-',
          n.managerDecision || '-',
        ]),
        recordCount: dayNcrs.length,
      };
    }

    case 'grn_report': {
      return {
        reportKey,
        title: 'Goods Received Note (GRN)',
        subtitle: `GRN & Work Order Closure Status for ${reportDate}`,
        formatVars,
        columns: [
          'GRN / WO No.',
          'Task Code',
          'IIR No.',
          'Part Name',
          'Vendor',
          'Received Qty',
          'Accepted Qty',
          'Rejected Qty',
          'GRN Closed',
          'Closed At',
        ],
        rows: inwardTasks.map((t) => [
          t.details?.workOrderNumber || t.details?.grnNumber || t.details?.poOrGrnNumber || 'Pending Entry',
          t.taskCode || '-',
          t.iirNumber || '-',
          t.details?.partName || t.details?.assemblyName || t.title || '-',
          t.details?.vendorName || t.details?.supplierName || '-',
          Number(t.details?.receivedQty || 0),
          Number(t.iirReport?.acceptedQty || 0),
          Number(t.iirReport?.rejectedQty || 0),
          t.iirReport?.grnClosed ? 'Closed' : 'Open',
          fmtDateTime(t.iirReport?.grnClosedAt, timezone),
        ]),
        recordCount: inwardTasks.length,
      };
    }

    case 'drn_report': {
      return {
        reportKey,
        title: 'Delivery Rejection Note (DRN)',
        subtitle: `DRN Records & Vendor Rejections for ${reportDate}`,
        formatVars,
        columns: [
          'DRN No.',
          'NCR No.',
          'IIR No.',
          'Part Name',
          'Part No.',
          'Vendor',
          'Invoice No.',
          'PO No.',
          'Rejected (DRN)',
          'DRN Status',
          'Rejection Reason',
        ],
        rows: drnNcrs.map((n) => [
          n.drnNumber || '-',
          n.ncrNumber || '-',
          n.iirNumber || '-',
          n.partName || '-',
          n.partNumber || '-',
          n.vendorName || '-',
          n.drnApprovalConfirmation?.invoiceNumber || n.invoiceNumber || '-',
          n.drnApprovalConfirmation?.poNumber || n.poNumber || '-',
          Number(n.rejectedToDrnQty || n.rejectedQty || 0),
          n.drnStatus || 'Pending Approval',
          n.drnApprovalConfirmation?.rejectionReason ||
            (n.rejections || []).map((r) => r.reason).filter(Boolean).join('; ') ||
            '-',
        ]),
        recordCount: drnNcrs.length,
      };
    }

    case 'inspection_report': {
      return {
        reportKey,
        title: 'Inspection Report',
        subtitle: `All IIR, FIR & VIR Inspections for ${reportDate}`,
        formatVars,
        columns: [
          'Category',
          'Sub-Category',
          'Ref No.',
          'Task Code',
          'Part / Device',
          'Vendor',
          'Inspector',
          'Sampled',
          'Accepted',
          'Rejected',
          'Status',
        ],
        rows: dayTasks.map((t) => [
          t.category || '-',
          t.subCategory || '-',
          t.iirNumber || '-',
          t.taskCode || '-',
          t.details?.partName || t.details?.deviceModel || t.title || '-',
          t.details?.vendorName || t.details?.supplierName || '-',
          t.assignedTo || '-',
          Number(t.iirReport?.sampledQty || 0),
          Number(t.iirReport?.acceptedQty || 0),
          Number(t.iirReport?.rejectedQty || 0),
          t.status || '-',
        ]),
        recordCount: dayTasks.length,
      };
    }

    case 'rejection_summary': {
      const rejectionRows = [];
      for (const n of dayNcrs) {
        const list = Array.isArray(n.rejections) ? n.rejections : [];
        if (list.length === 0) {
          rejectionRows.push([
            n.ncrNumber || '-',
            n.drnNumber || '-',
            n.partName || '-',
            n.vendorName || '-',
            Number(n.rejectedQty || 0),
            n.remarks || 'Unspecified',
            n.status || '-',
          ]);
        } else {
          for (const r of list) {
            rejectionRows.push([
              n.ncrNumber || '-',
              n.drnNumber || '-',
              n.partName || '-',
              n.vendorName || '-',
              Number(r.qty || 0),
              r.reason || '-',
              n.status || '-',
            ]);
          }
        }
      }
      return {
        reportKey,
        title: 'Rejection Summary',
        subtitle: `Defect & Rejection Breakdown for ${reportDate}`,
        formatVars,
        columns: ['NCR No.', 'DRN No.', 'Part Name', 'Vendor', 'Rejected Qty', 'Rejection Reason', 'Status'],
        rows: rejectionRows,
        recordCount: rejectionRows.length,
      };
    }

    case 'pending_approvals': {
      const pendingRows = [
        ...pendingTasks
          .filter((t) => t.status === 'Review' || (t.category === 'Inward Inspection' && !t.iirReport?.grnClosed))
          .map((t) => [
            t.iirNumber ? 'IIR / GRN Approval' : 'Task Approval',
            t.iirNumber || t.taskCode || '-',
            t.category || '-',
            t.details?.partName || t.details?.deviceModel || t.title || '-',
            t.details?.vendorName || t.details?.supplierName || '-',
            t.assignedTo || '-',
            t.status || '-',
          ]),
        ...pendingNcrs.map((n) => [
          n.drnNumber ? 'DRN Approval' : 'NCR Approval',
          n.drnNumber || n.ncrNumber || '-',
          n.category || 'Inward Inspection',
          n.partName || '-',
          n.vendorName || '-',
          n.reviewedByName || n.createdByName || '-',
          n.status || '-',
        ]),
        ...pendingDirs.map((d) => [
          'DIR Approval',
          d.dirNumber || '-',
          'Daily Work Log',
          `Logged: ${Number(d.totals?.totalActualWorkedHours || 0).toFixed(2)}h`,
          '-',
          d.staffName || '-',
          d.status || '-',
        ]),
      ];
      return {
        reportKey,
        title: 'Pending Approvals',
        subtitle: `Open Approval Queue Snapshot as of ${reportDate}`,
        formatVars,
        columns: ['Queue Type', 'Reference', 'Category', 'Item / Details', 'Vendor', 'Owner', 'Status'],
        rows: pendingRows,
        recordCount: pendingRows.length,
      };
    }

    case 'supplier_performance': {
      const vendorMap = new Map();
      for (const t of inwardTasks) {
        const vendor = String(t.details?.vendorName || t.details?.supplierName || 'Unknown Vendor').trim();
        if (!vendorMap.has(vendor)) {
          vendorMap.set(vendor, { vendor, lots: 0, received: 0, accepted: 0, rejected: 0, ncrs: 0, drns: 0 });
        }
        const v = vendorMap.get(vendor);
        v.lots += 1;
        v.received += Number(t.details?.receivedQty || 0);
        v.accepted += Number(t.iirReport?.acceptedQty || 0);
        v.rejected += Number(t.iirReport?.rejectedQty || 0);
      }
      for (const n of dayNcrs) {
        const vendor = String(n.vendorName || 'Unknown Vendor').trim();
        if (!vendorMap.has(vendor)) {
          vendorMap.set(vendor, { vendor, lots: 0, received: 0, accepted: 0, rejected: 0, ncrs: 0, drns: 0 });
        }
        const v = vendorMap.get(vendor);
        v.ncrs += 1;
        if (n.drnNumber || n.status === 'DRN Issued') v.drns += 1;
      }
      const rows = Array.from(vendorMap.values())
        .sort((a, b) => a.vendor.localeCompare(b.vendor))
        .map((v) => {
          const totalChecked = v.accepted + v.rejected;
          const passPct = totalChecked > 0 ? ((v.accepted / totalChecked) * 100).toFixed(1) + '%' : '—';
          return [v.vendor, v.lots, v.received, v.accepted, v.rejected, passPct, v.ncrs, v.drns];
        });
      return {
        reportKey,
        title: 'Supplier Performance Report',
        subtitle: `Vendor Quality & Acceptance Metrics for ${reportDate}`,
        formatVars,
        columns: ['Vendor Name', 'Lots', 'Received Qty', 'Accepted Qty', 'Rejected Qty', 'Pass Rate', 'NCRs', 'DRNs'],
        rows,
        recordCount: rows.length,
      };
    }

    case 'conditional_approval': {
      const condNcrs = dayNcrs.filter(
        (n) =>
          Number(n.conditionallyApprovedQty || 0) > 0 ||
          n.status === 'Conditionally Approved' ||
          n.status === 'Accepted with Deviation'
      );
      return {
        reportKey,
        title: 'Conditional Approval Report',
        subtitle: `Conditionally Approved & Deviation Lots for ${reportDate}`,
        formatVars,
        columns: [
          'NCR No.',
          'IIR No.',
          'Part Name',
          'Vendor',
          'Cond. Approved Qty',
          'Deviation Ref',
          'Status',
          'Manager Decision',
        ],
        rows: condNcrs.map((n) => [
          n.ncrNumber || '-',
          n.iirNumber || '-',
          n.partName || '-',
          n.vendorName || '-',
          Number(n.conditionallyApprovedQty || 0),
          n.deviationRef || '-',
          n.status || '-',
          n.managerDecision || '-',
        ]),
        recordCount: condNcrs.length,
      };
    }

    default:
      throw new Error(`Unsupported reportKey: ${reportKey}`);
  }
}
