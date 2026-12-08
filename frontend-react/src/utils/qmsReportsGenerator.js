import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { IKIN_LOGO_DATA_URI } from './brandLogo.js';
import { getSavedCapaActivities } from './capaHelpers.js';
import { deliverPdfReport } from './pdfPreviewBus.js';
import { getTaskReleaseMeta } from './releaseLabelHelpers.js';

export const REPORT_PACKS = [
  {
    id: 'executive',
    label: 'Executive Summary',
    shortLabel: 'Executive',
    code: 'QMS-RPT-01',
    title: 'Executive Quality Review Report',
    description: 'Cross-module quality posture across Inspections, NCR/DRN, Vendor Yield, DIR & Field Complaints.',
  },
  {
    id: 'inspections',
    label: 'Inspection & Yield',
    shortLabel: 'Inspections',
    code: 'QMS-RPT-02',
    title: 'Inspection & Yield Analytics (IIR / FIR / VIR)',
    description: 'Detailed inward, final/device, and vendor-line inspection yield and acceptance metrics.',
  },
  {
    id: 'ncrs',
    label: 'NCR / DRN & Defects',
    shortLabel: 'NCR & Defects',
    code: 'QMS-RPT-03',
    title: 'Non-Conformance, DRN & Defect Pareto Report',
    description: 'NCR dispositions, DRN rejections, CAPA activity coverage, and top defect drivers.',
  },
  {
    id: 'vendors',
    label: 'Vendor Scorecard',
    shortLabel: 'Vendors',
    code: 'QMS-RPT-04',
    title: 'Supplier & Vendor Quality Scorecard',
    description: 'Vendor-wise lot acceptance, rejection rate, open NCR exposure, and quality rating tier.',
  },
  {
    id: 'workload',
    label: 'DIR & Workload',
    shortLabel: 'DIR Workload',
    code: 'QMS-RPT-05',
    title: 'Staff DIR Hours & Inspection Workload Report',
    description: 'Inspector daily work logs, logged vs actual QC hours, and lot throughput by staff member.',
  },
  {
    id: 'complaints',
    label: 'Field Complaints',
    shortLabel: 'Complaints',
    code: 'QMS-RPT-06',
    title: 'Field Failure & Customer Complaint CAPA Report',
    description: 'Customer complaints, warranty returns, severity distribution, RCA & CAPA closure status.',
  },
];

export const DATE_RANGE_OPTIONS = [
  { id: '7d', label: 'Last 7 Days', days: 7 },
  { id: '30d', label: 'Last 30 Days', days: 30 },
  { id: '90d', label: 'Last 90 Days', days: 90 },
  { id: 'all', label: 'All Time', days: 0 },
  { id: 'custom', label: 'Custom Range', days: 0 },
];

function cleanText(raw = '') {
  return String(raw ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00B1/g, '+/-')
    .replace(/\u00B7|\u2022/g, '|')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function toDayIso(val) {
  if (!val) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(String(val))) return String(val).slice(0, 10);
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function fmtShortDate(val) {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val).slice(0, 10);
  return dt.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function fmtYieldPct(accepted, sampled) {
  const s = Number(sampled || 0);
  const a = Number(accepted || 0);
  if (s <= 0) return null;
  return Math.round((Math.min(a, s) / s) * 1000) / 10;
}

function isInDateRange(rawDate, { rangeKey = 'all', customFrom = '', customTo = '' } = {}, now = new Date()) {
  if (rangeKey === 'all') return true;
  if (!rawDate) return true;
  const iso = toDayIso(rawDate);
  if (!iso) return true;

  if (rangeKey === 'custom') {
    if (customFrom && iso < customFrom) return false;
    if (customTo && iso > customTo) return false;
    return true;
  }

  const preset = DATE_RANGE_OPTIONS.find((opt) => opt.id === rangeKey);
  if (!preset || !preset.days) return true;
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (preset.days - 1));
  const cutoffIso = toDayIso(cutoff);
  return iso >= cutoffIso;
}

export function getRangeDisplayLabel({ rangeKey = 'all', customFrom = '', customTo = '' } = {}) {
  if (rangeKey === 'custom') {
    if (customFrom && customTo) return `${customFrom} to ${customTo}`;
    if (customFrom) return `From ${customFrom}`;
    if (customTo) return `Up to ${customTo}`;
    return 'Custom Range';
  }
  return DATE_RANGE_OPTIONS.find((o) => o.id === rangeKey)?.label || 'All Time';
}

function resolveStreamCode(category) {
  if (category === 'Device Inspection') return 'FIR';
  if (category === 'Vendor-line Inspection') return 'VIR';
  return 'IIR';
}

function resolveVendorName(task, ncr) {
  const d = task?.details || {};
  return cleanText(
    ncr?.vendorName ||
      d.vendorName ||
      d.supplierName ||
      d.subContractorName ||
      d.customerName ||
      ''
  );
}

function resolvePartName(task, ncr) {
  const d = task?.details || {};
  return cleanText(
    ncr?.partName ||
      d.partName ||
      d.assemblyName ||
      d.deviceModel ||
      d.productName ||
      task?.title ||
      ''
  );
}

function resolveRefNumber(task, ncr) {
  const d = task?.details || {};
  return cleanText(
    ncr?.grnNumber ||
      d.grnNumber ||
      d.productionOrderNumber ||
      d.workOrderNumber ||
      d.poOrGrnNumber ||
      d.lotNumber ||
      ''
  );
}

export function buildQmsReportsSnapshot({
  tasks = [],
  ncrs = [],
  dirs = [],
  complaints = [],
  rangeKey = 'all',
  customFrom = '',
  customTo = '',
  streamFilter = 'All',
  searchQuery = '',
} = {}) {
  const rangeOpts = { rangeKey, customFrom, customTo };
  const rangeLabel = getRangeDisplayLabel(rangeOpts);
  const term = String(searchQuery || '').trim().toLowerCase();

  const ncrByTaskId = new Map();
  for (const n of ncrs) {
    if (n?.taskId) ncrByTaskId.set(String(n.taskId), n);
  }

  // 1. Filtered Inspections
  const inspectionRowsAll = tasks
    .filter((t) => {
      const refDate = t.iirReport?.inspectionDate || t.createdAt;
      if (!isInDateRange(refDate, rangeOpts)) return false;
      if (streamFilter !== 'All' && t.category !== streamFilter) return false;
      return true;
    })
    .map((task) => {
      const ncr = ncrByTaskId.get(String(task._id)) || null;
      const d = task.details || {};
      const rpt = task.iirReport || {};
      const streamCode = resolveStreamCode(task.category);
      const reportNumber = task.iirNumber || ncr?.iirNumber || 'Pending No.';
      const partName = resolvePartName(task, ncr) || '—';
      const vendorName = resolveVendorName(task, ncr) || 'Internal / N/A';
      const refNumber = resolveRefNumber(task, ncr) || '—';

      const receivedQty = Number(
        d.receivedQty || d.sampleQty || rpt.receivedQty || ncr?.receivedQty || 0
      );
      const sampledQty = Number(rpt.sampledQty || ncr?.sampledQty || 0);
      const acceptedQty = Number(rpt.acceptedQty || ncr?.acceptedQty || 0);
      const rejectedQty = Number(rpt.rejectedQty || ncr?.rejectedQty || 0);
      const yieldPct = fmtYieldPct(acceptedQty, sampledQty);
      const inspectorName =
        task.acceptedByName ||
        rpt.inspectorCompletedByName ||
        task.assignedTo ||
        'Unassigned';
      const isoDate = toDayIso(rpt.inspectionDate || task.createdAt);

      return {
        id: task._id,
        task,
        ncr,
        taskCode: task.taskCode || '—',
        reportNumber,
        streamCode,
        category: task.category || 'Inward Inspection',
        subCategory: task.subCategory || 'General',
        partName,
        vendorName,
        refNumber,
        receivedQty,
        sampledQty,
        acceptedQty,
        rejectedQty,
        yieldPct,
        status: task.status || 'To Do',
        disposition: rpt.disposition || ncr?.status || (task.status === 'Complete' ? 'Accepted' : 'Pending'),
        grnClosed: Boolean(ncr ? ncr.grnClosed : rpt.grnClosed),
        inspectorName,
        isoDate,
        dateLabel: fmtShortDate(isoDate || task.createdAt),
      };
    });

  const inspectionRows = term
    ? inspectionRowsAll.filter((r) =>
        `${r.taskCode} ${r.reportNumber} ${r.partName} ${r.vendorName} ${r.refNumber} ${r.inspectorName} ${r.subCategory}`
          .toLowerCase()
          .includes(term)
      )
    : inspectionRowsAll;

  const insTotalSampled = inspectionRows.reduce((s, r) => s + r.sampledQty, 0);
  const insTotalAccepted = inspectionRows.reduce((s, r) => s + r.acceptedQty, 0);
  const insTotalRejected = inspectionRows.reduce((s, r) => s + r.rejectedQty, 0);
  const insCompletedCount = inspectionRows.filter((r) => r.status === 'Complete').length;
  const insYieldPct = fmtYieldPct(insTotalAccepted, insTotalSampled);

  // Stream breakdown for charts & Executive table
  const streamMeta = [
    { streamCode: 'IIR', category: 'Inward Inspection', label: 'Inward (IIR)', color: '#0284c7' },
    { streamCode: 'FIR', category: 'Device Inspection', label: 'Final / Device (FIR)', color: '#4f46e5' },
    { streamCode: 'VIR', category: 'Vendor-line Inspection', label: 'Vendor-line (VIR)', color: '#d97706' },
  ];
  const streamBreakdown = streamMeta.map((meta) => {
    const subset = inspectionRows.filter((r) => r.category === meta.category);
    const sampled = subset.reduce((s, r) => s + r.sampledQty, 0);
    const accepted = subset.reduce((s, r) => s + r.acceptedQty, 0);
    const rejected = subset.reduce((s, r) => s + r.rejectedQty, 0);
    const completed = subset.filter((r) => r.status === 'Complete').length;
    return {
      ...meta,
      total: subset.length,
      completed,
      sampled,
      accepted,
      rejected,
      yieldPct: fmtYieldPct(accepted, sampled),
    };
  });

  // 2. Filtered NCRs & Defect Pareto
  const ncrRowsAll = ncrs
    .filter((n) => {
      if (!isInDateRange(n.createdAt, rangeOpts)) return false;
      if (streamFilter !== 'All' && n.category && n.category !== streamFilter) return false;
      return true;
    })
    .map((n) => {
      const reasons = Array.isArray(n.rejections)
        ? n.rejections.map((r) => cleanText(r.reason)).filter(Boolean)
        : [];
      const capaCount = getSavedCapaActivities(n).length;
      const isoDate = toDayIso(n.createdAt);
      return {
        id: n._id,
        ncr: n,
        ncrNumber: n.ncrNumber || '—',
        drnNumber: n.drnNumber || '—',
        taskCode: n.taskCode || '—',
        iirNumber: n.iirNumber || '—',
        category: n.category || '—',
        partName: cleanText(n.partName || n.title || '—'),
        partNumber: cleanText(n.partNumber || '—'),
        vendorName: cleanText(n.vendorName || 'Internal / N/A'),
        grnNumber: cleanText(n.grnNumber || '—'),
        sampledQty: Number(n.sampledQty || 0),
        acceptedQty: Number(n.acceptedQty || 0),
        rejectedQty: Number(n.rejectedQty || 0),
        status: n.status || 'Review',
        dispositionPath: n.dispositionPath || n.proposedDisposition || 'Open Review',
        grnClosed: Boolean(n.grnClosed),
        capaCount,
        reasonText: reasons.join('; ') || cleanText(n.remarks) || 'Unspecified defect',
        rejections: Array.isArray(n.rejections) ? n.rejections : [],
        isoDate,
        dateLabel: fmtShortDate(n.createdAt),
      };
    });

  const ncrRows = term
    ? ncrRowsAll.filter((r) =>
        `${r.ncrNumber} ${r.drnNumber} ${r.partName} ${r.vendorName} ${r.grnNumber} ${r.reasonText} ${r.status}`
          .toLowerCase()
          .includes(term)
      )
    : ncrRowsAll;

  // Top rejection reason Pareto aggregation
  const defectMap = new Map();
  for (const row of ncrRows) {
    if (row.rejections.length > 0) {
      for (const item of row.rejections) {
        const key = cleanText(item.reason) || 'Other Defect';
        const prev = defectMap.get(key) || { reason: key, qty: 0, cases: 0 };
        prev.qty += Number(item.qty || 0);
        prev.cases += 1;
        defectMap.set(key, prev);
      }
    } else if (row.rejectedQty > 0) {
      const key = row.reasonText || 'Unspecified Defect';
      const prev = defectMap.get(key) || { reason: key, qty: 0, cases: 0 };
      prev.qty += row.rejectedQty;
      prev.cases += 1;
      defectMap.set(key, prev);
    }
  }
  const defectPareto = Array.from(defectMap.values())
    .sort((a, b) => b.qty - a.qty || b.cases - a.cases)
    .slice(0, 7);

  // Disposition breakdown for chart
  const dispCounts = new Map();
  for (const row of ncrRows) {
    const key = row.status || 'Review';
    dispCounts.set(key, (dispCounts.get(key) || 0) + 1);
  }
  const dispositionBreakdown = Array.from(dispCounts.entries()).map(([status, count]) => ({
    status,
    count,
  }));

  const openNcrsCount = ncrRows.filter(
    (n) => !n.grnClosed && !['Closed', 'Approved', 'Accepted with Deviation', 'Conditionally Approved', 'DRN Issued'].includes(n.status)
  ).length;
  const drnIssuedCount = ncrRows.filter((n) => Boolean(n.drnNumber && n.drnNumber !== '—')).length;
  const ncrTotalRejected = ncrRows.reduce((s, n) => s + n.rejectedQty, 0);
  const ncrCapaCovered = ncrRows.filter((n) => n.capaCount > 0).length;

  // 3. Vendor Scorecard aggregation (from tasks + ncrs that carry a vendor name)
  const vendorMap = new Map();
  for (const row of inspectionRows) {
    const vName = row.vendorName;
    if (!vName || vName === 'Internal / N/A') continue;
    const prev = vendorMap.get(vName) || {
      vendorName: vName,
      lotCount: 0,
      receivedQty: 0,
      sampledQty: 0,
      acceptedQty: 0,
      rejectedQty: 0,
      ncrCount: 0,
      openNcrCount: 0,
      drnCount: 0,
    };
    prev.lotCount += 1;
    prev.receivedQty += row.receivedQty;
    prev.sampledQty += row.sampledQty;
    prev.acceptedQty += row.acceptedQty;
    prev.rejectedQty += row.rejectedQty;
    vendorMap.set(vName, prev);
  }
  for (const n of ncrRows) {
    const vName = n.vendorName;
    if (!vName || vName === 'Internal / N/A') continue;
    const prev = vendorMap.get(vName) || {
      vendorName: vName,
      lotCount: 0,
      receivedQty: 0,
      sampledQty: 0,
      acceptedQty: 0,
      rejectedQty: 0,
      ncrCount: 0,
      openNcrCount: 0,
      drnCount: 0,
    };
    prev.ncrCount += 1;
    if (!n.grnClosed && n.status === 'Review') prev.openNcrCount += 1;
    if (n.drnNumber && n.drnNumber !== '—') prev.drnCount += 1;
    vendorMap.set(vName, prev);
  }

  const vendorRows = Array.from(vendorMap.values())
    .map((v) => {
      const yieldPct = fmtYieldPct(v.acceptedQty, v.sampledQty);
      const rejectionPct = v.sampledQty > 0 ? Math.round((v.rejectedQty / v.sampledQty) * 1000) / 10 : 0;
      let tier = 'Preferred';
      let tierTone = 'pass';
      if ((yieldPct !== null && yieldPct < 92) || v.drnCount >= 2 || v.openNcrCount >= 2) {
        tier = 'Watchlist';
        tierTone = 'fail';
      } else if ((yieldPct !== null && yieldPct < 98) || v.ncrCount > 0) {
        tier = 'Satisfactory';
        tierTone = 'warn';
      }
      return {
        ...v,
        yieldPct,
        rejectionPct,
        tier,
        tierTone,
      };
    })
    .sort((a, b) => b.lotCount - a.lotCount || b.sampledQty - a.sampledQty);

  // 4. DIR Hours & Staff Workload
  const filteredDirs = dirs.filter((d) => {
    if (!isInDateRange(d.reportDate || d.createdAt, rangeOpts)) return false;
    if (!term) return true;
    return `${d.dirNumber} ${d.staffName} ${d.staffRole} ${d.overallRemarks} ${(d.entries || [])
      .map((e) => `${e.partName} ${e.refNumber} ${e.qcCategory}`)
      .join(' ')}`
      .toLowerCase()
      .includes(term);
  });

  const staffMap = new Map();
  for (const d of filteredDirs) {
    const key = d.staffEmail || d.staffName || 'Unknown';
    const prev = staffMap.get(key) || {
      staffEmail: d.staffEmail || '',
      staffName: d.staffName || 'Unknown Staff',
      staffRole: d.staffRole || 'QC Inspector',
      dirCount: 0,
      approvedCount: 0,
      loggedHours: 0,
      actualHours: 0,
      inspectedQty: 0,
      passedQty: 0,
      failedQty: 0,
    };
    prev.dirCount += 1;
    if (d.status === 'Approved') prev.approvedCount += 1;
    prev.loggedHours += Number(d.totals?.totalManualWorkedHours || 0);
    prev.actualHours += Number(d.totals?.totalActualWorkedHours || 0);
    prev.inspectedQty += Number(d.totals?.totalQtyInspected || 0);
    prev.passedQty += Number(d.totals?.totalQtyPassed || 0);
    prev.failedQty += Number(d.totals?.totalQtyFailed || 0);
    staffMap.set(key, prev);
  }

  const staffWorkloadRows = Array.from(staffMap.values())
    .map((s) => ({
      ...s,
      loggedHours: Math.round(s.loggedHours * 100) / 100,
      actualHours: Math.round(s.actualHours * 100) / 100,
      yieldPct: fmtYieldPct(s.passedQty, s.inspectedQty),
    }))
    .sort((a, b) => b.loggedHours - a.loggedHours || b.inspectedQty - a.inspectedQty);

  const dirRows = filteredDirs.map((d) => ({
    id: d._id,
    dirNumber: d.dirNumber || '—',
    reportDate: d.reportDate || toDayIso(d.createdAt) || '—',
    staffName: d.staffName || '—',
    staffRole: d.staffRole || '—',
    entriesCount: Array.isArray(d.entries) ? d.entries.length : 0,
    loggedHours: Math.round(Number(d.totals?.totalManualWorkedHours || 0) * 100) / 100,
    actualHours: Math.round(Number(d.totals?.totalActualWorkedHours || 0) * 100) / 100,
    inspectedQty: Number(d.totals?.totalQtyInspected || 0),
    passedQty: Number(d.totals?.totalQtyPassed || 0),
    failedQty: Number(d.totals?.totalQtyFailed || 0),
    status: d.status || 'Draft',
  }));

  const dirTotalLoggedHours = Math.round(
    dirRows.reduce((s, r) => s + r.loggedHours, 0) * 100
  ) / 100;
  const dirTotalActualHours = Math.round(
    dirRows.reduce((s, r) => s + r.actualHours, 0) * 100
  ) / 100;
  const dirTotalInspected = dirRows.reduce((s, r) => s + r.inspectedQty, 0);

  // 5. Field Complaints & CAPA
  const complaintRows = complaints
    .filter((c) => {
      if (!isInDateRange(c.failureDate || c.createdAt, rangeOpts)) return false;
      if (!term) return true;
      return `${c.complaintNumber} ${c.customerName} ${c.deviceModel} ${c.defectCategory} ${c.severity} ${c.status} ${c.linkedRef}`
        .toLowerCase()
        .includes(term);
    })
    .map((c) => ({
      id: c._id,
      complaint: c,
      complaintNumber: c.complaintNumber || '—',
      recordType: c.recordType || 'Customer Complaint',
      severity: c.severity || 'Medium',
      status: c.status || 'Registered',
      customerName: c.customerName || '—',
      deviceModel: c.deviceModel || '—',
      defectCategory: c.defectCategory || '—',
      affectedQty: Number(c.affectedQty || 1),
      assignedToName: c.assignedToName || 'Unassigned',
      linkedRef: c.linkedRef || '—',
      hasRca: Boolean(c.rootCause && c.rootCause.trim()),
      hasCapa: Boolean(
        (c.correctiveAction && c.correctiveAction.trim()) ||
          (c.preventiveAction && c.preventiveAction.trim())
      ),
      dateLabel: fmtShortDate(c.failureDate || c.createdAt),
    }));

  const openComplaintsCount = complaintRows.filter(
    (c) => c.status !== 'Resolved' && c.status !== 'Closed'
  ).length;
  const criticalComplaintsCount = complaintRows.filter(
    (c) =>
      (c.severity === 'Critical' || c.severity === 'High') &&
      c.status !== 'Resolved' &&
      c.status !== 'Closed'
  ).length;
  const resolvedComplaintsCount = complaintRows.length - openComplaintsCount;
  const complaintsResolutionRate =
    complaintRows.length > 0
      ? Math.round((resolvedComplaintsCount / complaintRows.length) * 100)
      : 100;
  const affectedComplaintUnits = complaintRows.reduce((s, c) => s + c.affectedQty, 0);

  const sevOrder = ['Critical', 'High', 'Medium', 'Low'];
  const severityBreakdown = sevOrder.map((sev) => ({
    severity: sev,
    total: complaintRows.filter((c) => c.severity === sev).length,
    open: complaintRows.filter(
      (c) => c.severity === sev && c.status !== 'Resolved' && c.status !== 'Closed'
    ).length,
  }));

  // 6. Period / Monthly Trend Chart for Executive Summary
  const bucketMap = new Map();
  for (const row of inspectionRows) {
    const day = row.isoDate;
    const bucketKey = day ? day.slice(0, 7) : 'Current';
    const dt = day ? new Date(`${bucketKey}-01T00:00:00`) : null;
    const label =
      dt && !Number.isNaN(dt.getTime())
        ? dt.toLocaleDateString(undefined, { month: 'short', year: '2-digit' })
        : bucketKey;
    const prev = bucketMap.get(bucketKey) || {
      key: bucketKey,
      label,
      inspections: 0,
      accepted: 0,
      rejected: 0,
    };
    prev.inspections += 1;
    prev.accepted += row.acceptedQty;
    prev.rejected += row.rejectedQty;
    bucketMap.set(bucketKey, prev);
  }
  const periodTrend = Array.from(bucketMap.values()).sort((a, b) =>
    a.key.localeCompare(b.key)
  );

  // GRN / Release closure count across filtered tasks
  const grnTrackedRows = inspectionRows.filter((r) => {
    const meta = getTaskReleaseMeta(r.task);
    return meta?.hasRef;
  });
  const grnReleasedCount = grnTrackedRows.filter((r) => r.grnClosed).length;

  return {
    rangeOpts,
    rangeLabel,
    generatedAt: new Date().toISOString(),
    executive: {
      totalInspections: inspectionRows.length,
      completedInspections: insCompletedCount,
      totalSampled: insTotalSampled,
      totalAccepted: insTotalAccepted,
      totalRejected: insTotalRejected,
      yieldPct: insYieldPct,
      totalNcrs: ncrRows.length,
      openNcrs: openNcrsCount,
      drnsIssued: drnIssuedCount,
      grnReleasedCount,
      grnTrackedCount: grnTrackedRows.length,
      totalComplaints: complaintRows.length,
      openComplaints: openComplaintsCount,
      complaintsResolutionRate,
      dirLogsCount: dirRows.length,
      dirTotalLoggedHours,
      streamBreakdown,
      defectPareto,
      periodTrend,
    },
    inspections: {
      rows: inspectionRows,
      summary: {
        count: inspectionRows.length,
        completedCount: insCompletedCount,
        totalSampled: insTotalSampled,
        totalAccepted: insTotalAccepted,
        totalRejected: insTotalRejected,
        yieldPct: insYieldPct,
      },
      streamBreakdown,
    },
    ncrs: {
      rows: ncrRows,
      dispositionBreakdown,
      defectPareto,
      summary: {
        count: ncrRows.length,
        openCount: openNcrsCount,
        drnCount: drnIssuedCount,
        totalRejected: ncrTotalRejected,
        capaCovered: ncrCapaCovered,
      },
    },
    vendors: {
      rows: vendorRows,
      summary: {
        vendorCount: vendorRows.length,
        preferredCount: vendorRows.filter((v) => v.tier === 'Preferred').length,
        watchlistCount: vendorRows.filter((v) => v.tier === 'Watchlist').length,
        totalLots: vendorRows.reduce((s, v) => s + v.lotCount, 0),
        avgYieldPct: fmtYieldPct(
          vendorRows.reduce((s, v) => s + v.acceptedQty, 0),
          vendorRows.reduce((s, v) => s + v.sampledQty, 0)
        ),
      },
    },
    workload: {
      staffRows: staffWorkloadRows,
      dirRows,
      summary: {
        staffCount: staffWorkloadRows.length,
        dirCount: dirRows.length,
        approvedCount: dirRows.filter((d) => d.status === 'Approved').length,
        loggedHours: dirTotalLoggedHours,
        actualHours: dirTotalActualHours,
        inspectedQty: dirTotalInspected,
      },
    },
    complaints: {
      rows: complaintRows,
      severityBreakdown,
      summary: {
        count: complaintRows.length,
        openCount: openComplaintsCount,
        criticalHighCount: criticalComplaintsCount,
        affectedUnits: affectedComplaintUnits,
        resolutionRate: complaintsResolutionRate,
        capaDocumentedCount: complaintRows.filter((c) => c.hasCapa).length,
      },
    },
  };
}

function escapeCsvCell(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function triggerCsvDownload(filename, headers, rows) {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\ufeff${csvLines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportReportCsv(packId, snapshot) {
  const dateTag = new Date().toISOString().slice(0, 10);

  if (packId === 'executive') {
    const ex = snapshot.executive;
    triggerCsvDownload(
      `IKIN_Executive_Quality_Summary_${dateTag}.csv`,
      ['Report Metric / Section', 'Period', 'Value', 'Notes'],
      [
        ['Total Inspection Lots', snapshot.rangeLabel, ex.totalInspections, `${ex.completedInspections} completed`],
        ['Sampled Units', snapshot.rangeLabel, ex.totalSampled, 'Across IIR, FIR & VIR'],
        ['Accepted Units', snapshot.rangeLabel, ex.totalAccepted, ex.yieldPct !== null ? `${ex.yieldPct}% Yield` : 'N/A'],
        ['Rejected Units', snapshot.rangeLabel, ex.totalRejected, `${ex.totalNcrs} NCRs logged`],
        ['Open NCRs', snapshot.rangeLabel, ex.openNcrs, `${ex.drnsIssued} DRNs issued`],
        ['GRN / Order Closures', snapshot.rangeLabel, ex.grnReleasedCount, `Out of ${ex.grnTrackedCount} tracked lots`],
        ['Field Complaints (Open / Total)', snapshot.rangeLabel, `${ex.openComplaints} / ${ex.totalComplaints}`, `${ex.complaintsResolutionRate}% resolution rate`],
        ['DIR Daily Work Logs', snapshot.rangeLabel, ex.dirLogsCount, `${ex.dirTotalLoggedHours} logged hours`],
        ...ex.streamBreakdown.map((s) => [
          `${s.label} Yield`,
          snapshot.rangeLabel,
          s.yieldPct !== null ? `${s.yieldPct}%` : 'N/A',
          `${s.total} tasks | ${s.sampled} sampled | ${s.accepted} accepted | ${s.rejected} rejected`,
        ]),
      ]
    );
    return;
  }

  if (packId === 'inspections') {
    triggerCsvDownload(
      `IKIN_Inspection_Yield_Report_${dateTag}.csv`,
      [
        'Task Code',
        'Stream',
        'Report No.',
        'Category',
        'Sub-Category',
        'Part / Device',
        'Vendor / Customer',
        'GRN / WO Ref',
        'Received Qty',
        'Sampled Qty',
        'Accepted Qty',
        'Rejected Qty',
        'Yield %',
        'Status',
        'Inspector',
        'Date',
      ],
      snapshot.inspections.rows.map((r) => [
        r.taskCode,
        r.streamCode,
        r.reportNumber,
        r.category,
        r.subCategory,
        r.partName,
        r.vendorName,
        r.refNumber,
        r.receivedQty,
        r.sampledQty,
        r.acceptedQty,
        r.rejectedQty,
        r.yieldPct !== null ? `${r.yieldPct}%` : '—',
        r.status,
        r.inspectorName,
        r.dateLabel,
      ])
    );
    return;
  }

  if (packId === 'ncrs') {
    triggerCsvDownload(
      `IKIN_NCR_DRN_Defects_Report_${dateTag}.csv`,
      [
        'NCR Number',
        'DRN Number',
        'Task Code',
        'IIR / FIR Ref',
        'Part Name',
        'Part Number',
        'Vendor',
        'GRN / Lot Ref',
        'Sampled Qty',
        'Accepted Qty',
        'Rejected Qty',
        'Status',
        'Disposition',
        'CAPA Count',
        'Primary Defect Reason',
        'Created Date',
      ],
      snapshot.ncrs.rows.map((r) => [
        r.ncrNumber,
        r.drnNumber,
        r.taskCode,
        r.iirNumber,
        r.partName,
        r.partNumber,
        r.vendorName,
        r.grnNumber,
        r.sampledQty,
        r.acceptedQty,
        r.rejectedQty,
        r.status,
        r.dispositionPath,
        r.capaCount,
        r.reasonText,
        r.dateLabel,
      ])
    );
    return;
  }

  if (packId === 'vendors') {
    triggerCsvDownload(
      `IKIN_Vendor_Quality_Scorecard_${dateTag}.csv`,
      [
        'Vendor / Supplier Name',
        'Lots Inspected',
        'Received Qty',
        'Sampled Qty',
        'Accepted Qty',
        'Rejected Qty',
        'Acceptance Yield %',
        'Rejection Rate %',
        'Total NCRs',
        'Open NCRs',
        'DRNs Issued',
        'Quality Tier',
      ],
      snapshot.vendors.rows.map((v) => [
        v.vendorName,
        v.lotCount,
        v.receivedQty,
        v.sampledQty,
        v.acceptedQty,
        v.rejectedQty,
        v.yieldPct !== null ? `${v.yieldPct}%` : '—',
        `${v.rejectionPct}%`,
        v.ncrCount,
        v.openNcrCount,
        v.drnCount,
        v.tier,
      ])
    );
    return;
  }

  if (packId === 'workload') {
    triggerCsvDownload(
      `IKIN_DIR_Workload_Report_${dateTag}.csv`,
      [
        'Staff Name',
        'Email',
        'Role',
        'DIR Logs Count',
        'Approved DIRs',
        'Logged Hours (Manual)',
        'Actual Hours (Auto)',
        'Qty Inspected',
        'Qty Passed',
        'Qty Failed',
        'Pass Rate %',
      ],
      snapshot.workload.staffRows.map((s) => [
        s.staffName,
        s.staffEmail,
        s.staffRole,
        s.dirCount,
        s.approvedCount,
        s.loggedHours,
        s.actualHours,
        s.inspectedQty,
        s.passedQty,
        s.failedQty,
        s.yieldPct !== null ? `${s.yieldPct}%` : '—',
      ])
    );
    return;
  }

  if (packId === 'complaints') {
    triggerCsvDownload(
      `IKIN_Field_Complaints_Report_${dateTag}.csv`,
      [
        'Complaint No.',
        'Record Type',
        'Severity',
        'Status',
        'Customer / Site',
        'Device / Model',
        'Defect Category',
        'Affected Qty',
        'Investigator',
        'Linked Ref',
        'RCA Documented',
        'CAPA Documented',
        'Failure / Reported Date',
      ],
      snapshot.complaints.rows.map((c) => [
        c.complaintNumber,
        c.recordType,
        c.severity,
        c.status,
        c.customerName,
        c.deviceModel,
        c.defectCategory,
        c.affectedQty,
        c.assignedToName,
        c.linkedRef,
        c.hasRca ? 'Yes' : 'Pending',
        c.hasCapa ? 'Yes' : 'Pending',
        c.dateLabel,
      ])
    );
  }
}

function drawLandscapeReportHeader(doc, { pack, rangeLabel, generatedBy }) {
  const W = 297;
  const M = 12;
  const CW = W - M * 2;
  const logoW = 20;
  const rightW = 78;
  const midW = CW - logoW - rightW;
  const hdrY = 9;
  const hdrH = 18;

  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.32);

  doc.setFillColor(255, 255, 255);
  doc.rect(M, hdrY, logoW, hdrH, 'FD');
  if (IKIN_LOGO_DATA_URI) {
    try {
      doc.addImage(IKIN_LOGO_DATA_URI, 'PNG', M + 3.5, hdrY + 2.5, 13, 13);
    } catch {
      // Ignore logo decode fallback
    }
  }

  doc.setFillColor(255, 255, 255);
  doc.rect(M + logoW, hdrY, midW, hdrH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(12, 74, 110);
  doc.text('SECTORQUBE TECHNOLABS PVT. LTD.', M + logoW + 3, hdrY + 5);
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text('Quality Control (QC)  |  IKIN QMS Analytics & Reporting', M + logoW + 3, hdrY + 9.5);
  doc.setFontSize(8.4);
  doc.setTextColor(88, 28, 135);
  doc.text(cleanText(pack.description).slice(0, 88), M + logoW + 3, hdrY + 14.8);

  const rx = M + logoW + midW;
  const rh = hdrH / 3;
  doc.setFillColor(255, 255, 255);
  doc.rect(rx, hdrY, rightW, rh, 'FD');
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(8);
  doc.setTextColor(14, 116, 144);
  doc.text('Quality Management System', rx + 3, hdrY + 4.2);

  doc.setFillColor(248, 250, 252);
  doc.rect(rx, hdrY + rh, rightW, rh, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(12, 74, 110);
  doc.text(`Doc No: ${pack.code}`, rx + 3, hdrY + rh + 4.2);

  doc.setFillColor(255, 255, 255);
  doc.rect(rx, hdrY + rh * 2, rightW, rh, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.3);
  doc.setTextColor(15, 23, 42);
  doc.text(`Window: ${cleanText(rangeLabel)}`, rx + 3, hdrY + rh * 2 + 4.2);

  const bY = hdrY + hdrH + 2;
  doc.setFillColor(226, 221, 202);
  doc.rect(M, bY, CW, 8.5, 'FD');
  doc.setFillColor(212, 206, 184);
  doc.rect(M, bY, logoW, 8.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('REPORT', M + logoW / 2, bY + 5.7, { align: 'center' });
  doc.setFontSize(11);
  doc.text(cleanText(pack.title).toUpperCase(), M + logoW + (CW - logoW) / 2, bY + 5.8, {
    align: 'center',
  });

  const mY = bY + 8.5;
  doc.setFillColor(255, 255, 255);
  doc.rect(M, mY, CW, 6.2, 'FD');
  doc.setFontSize(7.6);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Generated By: ${cleanText(generatedBy || 'QMS System')}`,
    M + 3,
    mY + 4.2
  );
  doc.text(
    `Generated On: ${fmtShortDate(new Date())}`,
    M + CW - 3,
    mY + 4.2,
    { align: 'right' }
  );

  return mY + 9;
}

export function exportReportPdf(packId, snapshot, generatedBy = 'QMS Team') {
  const pack = REPORT_PACKS.find((p) => p.id === packId) || REPORT_PACKS[0];
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const startY = drawLandscapeReportHeader(doc, {
    pack,
    rangeLabel: snapshot.rangeLabel,
    generatedBy,
  });

  const commonStyles = {
    font: 'helvetica',
    fontSize: 7.8,
    cellPadding: 2.1,
    textColor: [15, 23, 42],
    lineColor: [71, 85, 105],
    lineWidth: 0.22,
  };
  const commonHead = {
    fillColor: [241, 245, 249],
    textColor: [15, 23, 42],
    fontStyle: 'bold',
    lineColor: [71, 85, 105],
    lineWidth: 0.25,
  };

  if (packId === 'executive') {
    const ex = snapshot.executive;
    autoTable(doc, {
      startY,
      margin: { left: 12, right: 12 },
      head: [['Quality Dimension', 'Summary Metric', 'Benchmark / Detail']],
      body: [
        ['Inspection Volume', `${ex.totalInspections} Lots (${ex.completedInspections} Completed)`, `${ex.totalSampled} sampled units across IIR / FIR / VIR`],
        ['First-Pass Yield', ex.yieldPct !== null ? `${ex.yieldPct}%` : '—', `${ex.totalAccepted} accepted vs ${ex.totalRejected} rejected pcs`],
        ['Non-Conformance (NCR / DRN)', `${ex.totalNcrs} NCRs (${ex.openNcrs} Open)`, `${ex.drnsIssued} DRNs issued to vendor`],
        ['GRN / Order Closures', `${ex.grnReleasedCount} / ${ex.grnTrackedCount} Released`, 'Verified end-to-end lot release status'],
        ['Field Complaints & CAPA', `${ex.openComplaints} Open / ${ex.totalComplaints} Total`, `${ex.complaintsResolutionRate}% resolution rate`],
        ['DIR Work Logs', `${ex.dirLogsCount} Reports`, `${ex.dirTotalLoggedHours} total QC hours logged`],
      ],
      theme: 'grid',
      styles: commonStyles,
      headStyles: commonHead,
    });

    autoTable(doc, {
      startY: (doc.lastAutoTable?.finalY || startY + 30) + 5,
      margin: { left: 12, right: 12 },
      head: [['Inspection Stream', 'Lots', 'Completed', 'Sampled Qty', 'Accepted Qty', 'Rejected Qty', 'Yield %']],
      body: ex.streamBreakdown.map((s) => [
        cleanText(s.label),
        s.total,
        s.completed,
        s.sampled,
        s.accepted,
        s.rejected,
        s.yieldPct !== null ? `${s.yieldPct}%` : '—',
      ]),
      theme: 'grid',
      styles: commonStyles,
      headStyles: commonHead,
    });
  } else if (packId === 'inspections') {
    const rows = snapshot.inspections.rows;
    autoTable(doc, {
      startY,
      margin: { left: 12, right: 12 },
      head: [['Task Code', 'Stream', 'Report No.', 'Part / Device', 'Vendor / Site', 'GRN / WO', 'Sampled', 'Accepted', 'Rejected', 'Yield %', 'Status']],
      body: rows.length
        ? rows.map((r) => [
            r.taskCode,
            r.streamCode,
            r.reportNumber,
            cleanText(r.partName),
            cleanText(r.vendorName),
            cleanText(r.refNumber),
            r.sampledQty,
            r.acceptedQty,
            r.rejectedQty,
            r.yieldPct !== null ? `${r.yieldPct}%` : '—',
            r.status,
          ])
        : [['—', '—', 'No inspection records in selected window', '', '', '', 0, 0, 0, '—', '—']],
      theme: 'grid',
      styles: commonStyles,
      headStyles: commonHead,
    });
  } else if (packId === 'ncrs') {
    const rows = snapshot.ncrs.rows;
    autoTable(doc, {
      startY,
      margin: { left: 12, right: 12 },
      head: [['NCR No.', 'DRN No.', 'Part Name', 'Vendor', 'GRN Ref', 'Sampled', 'Rejected', 'Status', 'CAPA', 'Primary Defect Reason']],
      body: rows.length
        ? rows.map((r) => [
            r.ncrNumber,
            r.drnNumber,
            cleanText(r.partName),
            cleanText(r.vendorName),
            cleanText(r.grnNumber),
            r.sampledQty,
            r.rejectedQty,
            r.status,
            r.capaCount,
            cleanText(r.reasonText),
          ])
        : [['—', '—', 'No NCR / DRN records in selected window', '', '', 0, 0, '—', 0, '—']],
      theme: 'grid',
      styles: commonStyles,
      headStyles: commonHead,
    });
  } else if (packId === 'vendors') {
    const rows = snapshot.vendors.rows;
    autoTable(doc, {
      startY,
      margin: { left: 12, right: 12 },
      head: [['Vendor / Supplier', 'Lots', 'Received Qty', 'Sampled Qty', 'Accepted', 'Rejected', 'Yield %', 'NCRs', 'DRNs', 'Rating Tier']],
      body: rows.length
        ? rows.map((v) => [
            cleanText(v.vendorName),
            v.lotCount,
            v.receivedQty,
            v.sampledQty,
            v.acceptedQty,
            v.rejectedQty,
            v.yieldPct !== null ? `${v.yieldPct}%` : '—',
            v.ncrCount,
            v.drnCount,
            v.tier,
          ])
        : [['No supplier lots available in selected window', 0, 0, 0, 0, 0, '—', 0, 0, '—']],
      theme: 'grid',
      styles: commonStyles,
      headStyles: commonHead,
    });
  } else if (packId === 'workload') {
    const rows = snapshot.workload.staffRows;
    autoTable(doc, {
      startY,
      margin: { left: 12, right: 12 },
      head: [['Staff Member', 'Role', 'DIR Reports', 'Approved', 'Logged Hrs', 'Actual Hrs', 'Qty Inspected', 'Qty Passed', 'Qty Failed', 'Pass Rate']],
      body: rows.length
        ? rows.map((s) => [
            cleanText(s.staffName),
            cleanText(s.staffRole),
            s.dirCount,
            s.approvedCount,
            s.loggedHours,
            s.actualHours,
            s.inspectedQty,
            s.passedQty,
            s.failedQty,
            s.yieldPct !== null ? `${s.yieldPct}%` : '—',
          ])
        : [['No DIR staff logs found in selected window', '', 0, 0, 0, 0, 0, 0, 0, '—']],
      theme: 'grid',
      styles: commonStyles,
      headStyles: commonHead,
    });
  } else if (packId === 'complaints') {
    const rows = snapshot.complaints.rows;
    autoTable(doc, {
      startY,
      margin: { left: 12, right: 12 },
      head: [['Complaint No.', 'Type', 'Severity', 'Customer / Site', 'Device / Model', 'Category', 'Qty', 'Investigator', 'RCA', 'CAPA', 'Status']],
      body: rows.length
        ? rows.map((c) => [
            c.complaintNumber,
            cleanText(c.recordType),
            c.severity,
            cleanText(c.customerName),
            cleanText(c.deviceModel),
            cleanText(c.defectCategory),
            c.affectedQty,
            cleanText(c.assignedToName),
            c.hasRca ? 'Yes' : 'Pending',
            c.hasCapa ? 'Yes' : 'Pending',
            c.status,
          ])
        : [['—', 'No complaints recorded in selected window', '', '', '', '', 0, '', '', '', '—']],
      theme: 'grid',
      styles: commonStyles,
      headStyles: commonHead,
    });
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFontSize(7.4);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `IKIN Quality Management System · Controlled Report (${pack.code})`,
      12,
      203
    );
    doc.text(`Page ${p} of ${totalPages}`, 285, 203, { align: 'right' });
  }

  const fileSlug = pack.id.replace(/[^a-z0-9_-]/gi, '_');
  const dateTag = new Date().toISOString().slice(0, 10);
  deliverPdfReport(
    doc,
    `IKIN_${pack.code}_${fileSlug}_${dateTag}.pdf`,
    `${pack.title} (${snapshot.rangeLabel})`
  );
}
