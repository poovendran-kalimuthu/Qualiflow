import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileWarning,
  GitBranch,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import CustomSelect from './CustomSelect.jsx';
import { SyncStatusBadge, TraceabilitySkeletonList } from './SkeletonLoaders.jsx';
import { formatCapaSummary, getSavedCapaActivities } from '../utils/capaHelpers.js';
import { getTaskReleaseMeta } from '../utils/releaseLabelHelpers.js';
import { SlidingTabList } from './ui/SlidingTabList.jsx';

function StageNodeCard({ className = '', onClick, title, children }) {
  if (typeof onClick === 'function') {
    return (
      <button
        type="button"
        className={`trace-node is-clickable ${className}`.trim()}
        onClick={onClick}
        title={title}
      >
        {children}
      </button>
    );
  }
  return <div className={`trace-node ${className}`.trim()}>{children}</div>;
}

const TRACE_FILTERS = [
  { id: 'all', label: 'All Lots' },
  { id: 'open-grn', label: 'GRN Open' },
  { id: 'closed-grn', label: 'GRN Closed' },
  { id: 'has-ncr', label: 'With NCR' },
  { id: 'has-drn', label: 'DRN Issued' },
  { id: 'deviation', label: 'Deviation' },
  { id: 'split', label: 'Split Batches' },
  { id: 'has-product-id', label: 'Product ID Tracked' },
];

function fmtDate(val) {
  if (!val) return '';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val);
  return dt.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function escapeCsvCell(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export default function TraceabilityPanel({
  tasks = [],
  ncrs = [],
  loading = false,
  onOpenTasks,
  onOpenIir,
  onOpenGrns,
  onOpenNcrs,
  onOpenDrns,
  onOpenNcrReview,
}) {
  const [search, setSearch] = useState('');
  const [productIdFilter, setProductIdFilter] = useState('');
  const [filterId, setFilterId] = useState('all');

  const records = useMemo(() => {
    const ncrByTaskId = new Map();
    for (const n of ncrs) {
      if (n.taskId) ncrByTaskId.set(n.taskId, n);
    }
    const matchedNcrIds = new Set();

    const rows = tasks.map((task) => {
      const ncr = ncrByTaskId.get(task._id) || null;
      if (ncr) matchedNcrIds.add(ncr._id);
      const d = task.details || {};
      const rpt = task.iirReport || {};

      const receivedQty = Number(
        d.receivedQty || d.sampleQty || rpt.receivedQty || ncr?.receivedQty || 0
      );
      const lotTotalQty = Number(d.lotTotalQty || task.splitGroup?.totalLotQty || 0);
      const sampledQty = Number(rpt.sampledQty || ncr?.sampledQty || 0);
      const acceptedQty = Number(rpt.acceptedQty || ncr?.acceptedQty || 0);
      const rejectedQty = Number(rpt.rejectedQty || ncr?.rejectedQty || 0);
      const grnClosed = Boolean(ncr ? ncr.grnClosed : rpt.grnClosed);
      const grnClosedAt = ncr?.grnClosedAt || rpt.grnClosedAt || null;
      const drnNumber = ncr?.drnNumber || rpt.drnNumber || '';
      const ncrNumber = ncr?.ncrNumber || rpt.ncrNumber || '';
      const grnNumber =
        task.subCategory === 'Sub - Assembly QC'
          ? d.workOrderNumber || ncr?.grnNumber || ''
          : task.category === 'Device Inspection'
            ? d.productionOrderNumber || d.workOrderNumber || ncr?.grnNumber || ''
            : ncr?.grnNumber || d.grnNumber || d.poOrGrnNumber || d.lotNumber || '';
      const vendorName = ncr?.vendorName || d.vendorName || d.supplierName || '';
      const partName =
        ncr?.partName || d.partName || d.assemblyName || d.deviceModel || '';
      const partNumber =
        ncr?.partNumber || d.partNumber || d.serialNumber || '';

      const productEntries = [];
      const seenProductIds = new Set();
      const pushProduct = (rawPid, meta = {}) => {
        const pid = String(rawPid || '').trim();
        if (!pid) return;
        const key = pid.toUpperCase();
        if (!seenProductIds.has(key)) {
          seenProductIds.add(key);
        }
        productEntries.push({
          productId: pid,
          result: meta.result || '',
          measured: meta.measured || '',
          specification: meta.specification || '',
          remarks: meta.remarks || '',
        });
      };

      if (d.productId) pushProduct(d.productId);
      if (Array.isArray(rpt.checks)) {
        const isDevice = task.category === 'Device Inspection';
        for (const c of rpt.checks) {
          const rawPid = isDevice ? c?.productId || c?.parameter : c?.productId;
          if (rawPid) {
            pushProduct(rawPid, {
              result: c?.result || c?.status || '',
              measured: c?.measured || c?.actual || '',
              specification: c?.specification || '',
              remarks: c?.remarks || '',
            });
          }
        }
      }
      const productIds = Array.from(seenProductIds);

      return {
        id: task._id,
        task,
        ncr,
        taskCode: task.taskCode || '',
        iirNumber: task.iirNumber || ncr?.iirNumber || '',
        ncrNumber,
        drnNumber,
        grnNumber,
        title: task.title || task.subCategory || task.taskCode,
        category: task.category || '',
        subCategory: task.subCategory || '',
        vendorName,
        partName,
        partNumber,
        productIds,
        productEntries,
        receivedQty,
        lotTotalQty,
        sampledQty,
        acceptedQty,
        rejectedQty,
        grnClosed,
        grnClosedAt,
        isSplit: Boolean(task.splitGroup?.total > 1),
        splitGroup: task.splitGroup || null,
        isDeviation:
          ncr?.status === 'Accepted with Deviation' ||
          rpt.disposition === 'Accepted with Deviation' ||
          ncr?.status === 'Conditionally Approved' ||
          rpt.disposition === 'Conditionally Approved',
        createdAt: task.createdAt,
        updatedAt: grnClosedAt || ncr?.updatedAt || rpt.updatedAt || task.updatedAt || task.createdAt,
      };
    });

    // Include any orphan NCR without a matching task in list
    for (const ncr of ncrs) {
      if (matchedNcrIds.has(ncr._id)) continue;
      rows.push({
        id: `orphan-${ncr._id}`,
        task: null,
        ncr,
        taskCode: ncr.taskCode || '',
        iirNumber: ncr.iirNumber || '',
        ncrNumber: ncr.ncrNumber || '',
        drnNumber: ncr.drnNumber || '',
        grnNumber: ncr.grnNumber || '',
        title: ncr.title || ncr.ncrNumber,
        category: ncr.category || '',
        subCategory: ncr.subCategory || '',
        vendorName: ncr.vendorName || '',
        partName: ncr.partName || '',
        partNumber: ncr.partNumber || '',
        productIds: [],
        productEntries: [],
        receivedQty: Number(ncr.receivedQty || 0),
        lotTotalQty: 0,
        sampledQty: Number(ncr.sampledQty || 0),
        acceptedQty: Number(ncr.acceptedQty || 0),
        rejectedQty: Number(ncr.rejectedQty || 0),
        grnClosed: Boolean(ncr.grnClosed),
        grnClosedAt: ncr.grnClosedAt || null,
        isSplit: false,
        splitGroup: null,
        isDeviation:
          ncr.status === 'Accepted with Deviation' || ncr.status === 'Conditionally Approved',
        createdAt: ncr.createdAt,
        updatedAt: ncr.grnClosedAt || ncr.updatedAt || ncr.createdAt,
      });
    }

    return rows;
  }, [tasks, ncrs]);

  const allProductIds = useMemo(() => {
    const set = new Set();
    for (const r of records) {
      for (const pid of r.productIds || []) {
        set.add(pid);
      }
    }
    return Array.from(set).sort();
  }, [records]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const pidTerm = productIdFilter.trim().toLowerCase();
    return records.filter((rec) => {
      if (filterId === 'open-grn' && rec.grnClosed) return false;
      if (filterId === 'closed-grn' && !rec.grnClosed) return false;
      if (filterId === 'has-ncr' && !rec.ncrNumber) return false;
      if (filterId === 'has-drn' && !rec.drnNumber) return false;
      if (filterId === 'deviation' && !rec.isDeviation) return false;
      if (filterId === 'split' && !rec.isSplit) return false;
      if (filterId === 'has-product-id' && (!rec.productIds || rec.productIds.length === 0)) {
        return false;
      }

      if (pidTerm) {
        const hasMatchingPid = (rec.productIds || []).some((pid) =>
          pid.toLowerCase().includes(pidTerm)
        );
        if (!hasMatchingPid) return false;
      }

      if (!term) return true;
      const hay = [
        rec.taskCode,
        rec.iirNumber,
        rec.ncrNumber,
        rec.drnNumber,
        rec.grnNumber,
        rec.title,
        rec.category,
        rec.subCategory,
        rec.vendorName,
        rec.partName,
        rec.partNumber,
        ...(rec.productIds || []),
        rec.task?.assignedTo,
        rec.ncr?.deviationRef,
        rec.ncr?.capa?.rootCause,
        rec.ncr?.capa?.correctiveAction,
        formatCapaSummary(rec.ncr),
        rec.ncr?.reviewedByName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(term);
    });
  }, [records, filterId, search, productIdFilter]);

  const stats = useMemo(() => {
    const totalLots = records.length;
    const iirsIssued = records.filter((r) => Boolean(r.iirNumber)).length;
    const openNcrs = records.filter((r) => r.ncrNumber && !r.grnClosed).length;
    const drnsIssued = records.filter((r) => Boolean(r.drnNumber)).length;
    const grnsClosed = records.filter((r) => r.grnClosed).length;
    return { totalLots, iirsIssued, openNcrs, drnsIssued, grnsClosed };
  }, [records]);

  function handleExportCsv() {
    const headers = [
      'Task Code',
      'Category',
      'Sub-Category',
      'Title',
      'Vendor',
      'Part Name',
      'Part / Serial #',
      'Product IDs',
      'GRN / PO',
      'Split Lot',
      'Received Qty',
      'Sampled Qty',
      'Accepted Qty',
      'Rejected Qty',
      'IIR Number',
      'NCR Number',
      'DRN Number',
      'Deviation Ref',
      'Inspector',
      'QC Manager',
      'GRN Status',
      'GRN Closed At',
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const r of filtered) {
      lines.push(
        [
          r.taskCode,
          r.category,
          r.subCategory,
          r.title,
          r.vendorName,
          r.partName,
          r.partNumber,
          (r.productIds || []).join(' | '),
          r.grnNumber,
          r.isSplit ? `${r.splitGroup.part}/${r.splitGroup.total} (${r.lotTotalQty} total)` : '',
          r.receivedQty,
          r.sampledQty,
          r.acceptedQty,
          r.rejectedQty,
          r.iirNumber,
          r.ncrNumber,
          r.drnNumber,
          r.ncr?.deviationRef || '',
          r.task?.iirReport?.inspectorCompletedByName || r.task?.assignedTo || r.ncr?.createdByName || '',
          r.ncr?.reviewedByName || r.task?.iirReport?.reviewedByName || '',
          r.grnClosed ? 'Closed' : 'Open',
          r.grnClosedAt ? fmtDate(r.grnClosedAt) : '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ikin_QMS_Traceability_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="panel" aria-label="End-to-End Traceability">
      <div className="panel-header ncr-header-bar">
        <div>
          <div className="iir-band-title">
            <h2>Lot &amp; Quality Traceability</h2>
            <span className="iir-count-tag">{filtered.length}</span>
          </div>
          <p className="panel-subtitle">
            Complete audit chain from Inspection Task through IIR, NCR, CAPA, DRN/Deviation, and
            GRN closure.
          </p>
        </div>

        <div className="kb-header-right">
          {loading && <SyncStatusBadge label="Syncing traceability..." />}

          <button
            type="button"
            className="btn btn-ghost tm-btn-icon"
            disabled={filtered.length === 0}
            onClick={handleExportCsv}
          >
            <Download size={14} strokeWidth={1.85} aria-hidden="true" />
            <span>Export CSV</span>
          </button>

          <div className="kb-search-box">
            <span className="kb-search-icon" aria-hidden="true">
              <Search size={15} strokeWidth={1.75} />
            </span>
            <input
              type="search"
              autoComplete="off"
              aria-label="Search traceability"
              placeholder="Search Task, IIR, NCR, DRN, GRN, vendor, part..."
              value={search}
              disabled={loading}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="iir-summary-strip" style={{ marginBottom: 16 }}>
        <div className="iir-summary-card">
          <span className="iir-summary-label">Total Tracked Lots</span>
          <strong className="iir-summary-value">{stats.totalLots}</strong>
        </div>
        <div className="iir-summary-card">
          <span className="iir-summary-label">IIRs Assigned</span>
          <strong className="iir-summary-value">{stats.iirsIssued}</strong>
        </div>
        <div className={`iir-summary-card ${stats.openNcrs > 0 ? 'is-warn' : ''}`}>
          <span className="iir-summary-label">Open NCRs</span>
          <strong className="iir-summary-value">{stats.openNcrs}</strong>
        </div>
        <div className={`iir-summary-card ${stats.drnsIssued > 0 ? 'is-fail' : ''}`}>
          <span className="iir-summary-label">DRNs Issued</span>
          <strong className="iir-summary-value">{stats.drnsIssued}</strong>
        </div>
        <div className="iir-summary-card is-pass">
          <span className="iir-summary-label">GRNs Closed</span>
          <strong className="iir-summary-value">{stats.grnsClosed}</strong>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 10,
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 12,
        }}
      >
        <SlidingTabList
          activeKey={filterId}
          className="ncr-filter-row"
          style={{ marginBottom: 0 }}
          ariaLabel="Filter traceability records"
        >
          {TRACE_FILTERS.map((f) => {
            const active = filterId === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`ncr-filter-tab ${active ? 'is-active' : ''}`}
                onClick={() => setFilterId(f.id)}
              >
                <span>{f.label}</span>
              </button>
            );
          })}
        </SlidingTabList>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 230 }}>
            <CustomSelect
              id="trace-product-id-select"
              ariaLabel="Filter by Product ID"
              value={productIdFilter}
              options={[
                { value: '', label: 'All Product IDs' },
                ...allProductIds.map((pid) => ({ value: pid, label: pid })),
              ]}
              placeholder="Filter by Product ID"
              searchPlaceholder="Search Product ID..."
              searchable
              allowCustom
              inlineSearch={false}
              disabled={loading}
              onChange={(val) => setProductIdFilter(val || '')}
            />
          </div>
          {productIdFilter && (
            <button
              type="button"
              className="btn btn-ghost"
              style={{ height: 34, padding: '0 8px' }}
              aria-label="Clear Product ID filter"
              onClick={() => setProductIdFilter('')}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <TraceabilitySkeletonList count={3} />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span>
            {search.trim() || productIdFilter.trim() || filterId !== 'all'
              ? 'No traceability records match your search or Product ID filter.'
              : 'No inspection records to trace yet.'}
          </span>
        </div>
      ) : (
        <div className="trace-list section-transition">
          {filtered.map((rec) => {
            const task = rec.task;
            const ncr = rec.ncr;
            const rpt = task?.iirReport || {};
            const hasIir = Boolean(rec.iirNumber || task?.iirReport);
            const hasNcr = Boolean(rec.ncrNumber);
            const capaList = getSavedCapaActivities(ncr);
            const hasCapa = capaList.length > 0;
            const hasDisposition = Boolean(
              rec.drnNumber || ncr?.grnClosed || rpt.grnClosed || task?.status === 'Complete'
            );

            const docLabel =
              rec.category === 'Device Inspection'
                ? 'FIR'
                : rec.category === 'Vendor-line Inspection'
                  ? 'VIR'
                  : 'IIR';
            const openTaskAction = task && onOpenTasks ? () => onOpenTasks(task) : undefined;
            const openIirAction = task && onOpenIir ? () => onOpenIir(task) : undefined;
            const openNcrAction = ncr
              ? () =>
                  onOpenNcrReview
                    ? onOpenNcrReview(ncr, 'ncr')
                    : onOpenNcrs?.()
              : undefined;
            const openCapaDrnAction = ncr
              ? () => {
                  const isDrn = Boolean(rec.drnNumber || ncr.status === 'DRN Issued');
                  if (onOpenNcrReview) {
                    onOpenNcrReview(ncr, isDrn ? 'drn' : 'ncr');
                  } else if (isDrn) {
                    onOpenDrns?.();
                  } else {
                    onOpenNcrs?.();
                  }
                }
              : hasDisposition && task && onOpenIir
                ? () => onOpenIir(task)
                : undefined;
            const openGrnAction = onOpenGrns
              ? () => onOpenGrns()
              : openIirAction;

            return (
              <article key={rec.id} className="trace-card">
                <div className="trace-card-head">
                  <div className="trace-card-title-wrap">
                    <div className="kb-card-refs-row" style={{ marginBottom: 4 }}>
                      {rec.taskCode && <span className="kb-code-pill">{rec.taskCode}</span>}
                      {rec.iirNumber && <span className="tm-iir-badge">{rec.iirNumber}</span>}
                      {rec.ncrNumber && <span className="tm-ncr-badge">{rec.ncrNumber}</span>}
                      {rec.drnNumber && <span className="tm-drn-badge">{rec.drnNumber}</span>}
                      {rec.isSplit && (
                        <span className="tm-split-badge">
                          Split {rec.splitGroup.part}/{rec.splitGroup.total}
                        </span>
                      )}
                      <span
                        className={`iir-balance-pill ${rec.grnClosed ? 'is-valid' : 'is-warn'}`}
                      >
                        {rec.grnClosed ? 'GRN Closed' : 'GRN Open'}
                      </span>
                    </div>
                    <h3>{rec.title}</h3>
                    <div className="ncr-card-meta-sub">
                      {rec.category && <span>{rec.category}</span>}
                      {rec.subCategory && <span>{rec.subCategory}</span>}
                      {rec.vendorName && <span>Vendor: {rec.vendorName}</span>}
                      {rec.partNumber && <span>Part #: {rec.partNumber}</span>}
                      {rec.grnNumber && <span>GRN: {rec.grnNumber}</span>}
                      <span>
                        Qty: {rec.receivedQty}
                        {rec.lotTotalQty > 0 ? ` / ${rec.lotTotalQty} lot` : ''} | Acc:{' '}
                        {rec.acceptedQty} | Rej: {rec.rejectedQty}
                      </span>
                    </div>

                    {rec.productEntries && rec.productEntries.length > 0 && (
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 6,
                          marginTop: 8,
                          alignItems: 'center',
                        }}
                      >
                        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569' }}>
                          Product IDs:
                        </span>
                        {(productIdFilter.trim()
                          ? rec.productEntries.filter((pe) =>
                              pe.productId
                                .toLowerCase()
                                .includes(productIdFilter.trim().toLowerCase())
                            )
                          : rec.productEntries.slice(0, 8)
                        ).map((pe, pIdx) => {
                          const isPass = /pass|ok|accept/i.test(pe.result || '');
                          const isFail = /fail|reject|ng/i.test(pe.result || '');
                          return (
                            <button
                              key={`${pe.productId}-${pIdx}`}
                              type="button"
                              onClick={() => setProductIdFilter(pe.productId)}
                              title={`Trace Product ID ${pe.productId}${
                                pe.result ? ` (${pe.result})` : ''
                              }${pe.remarks ? ` — ${pe.remarks}` : ''}`}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                padding: '2px 8px',
                                borderRadius: 6,
                                fontSize: '0.74rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                border: `1px solid ${
                                  isFail ? '#fecaca' : isPass ? '#bbf7d0' : '#cbd5e1'
                                }`,
                                background: isFail ? '#fef2f2' : isPass ? '#f0fdf4' : '#f8fafc',
                                color: isFail ? '#b91c1c' : isPass ? '#166534' : '#0f172a',
                              }}
                            >
                              <span>{pe.productId}</span>
                              {pe.result && (
                                <span style={{ fontWeight: 500, opacity: 0.85 }}>
                                  · {pe.result}
                                </span>
                              )}
                            </button>
                          );
                        })}
                        {!productIdFilter.trim() && rec.productEntries.length > 8 && (
                          <span style={{ fontSize: '0.74rem', color: '#64748b' }}>
                            +{rec.productEntries.length - 8} more
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* 5-Stage Clickable End-to-End Audit Trail */}
                <div className="trace-chain" aria-label="Traceability stages">
                  <StageNodeCard
                    className="is-done"
                    onClick={openTaskAction}
                    title={openTaskAction ? `Open ${rec.taskCode || 'Task'} in Task Manager` : undefined}
                  >
                    <div className="trace-node-head">
                      <GitBranch size={13} strokeWidth={2} aria-hidden="true" />
                      <span>1. Task</span>
                      {openTaskAction && (
                        <ArrowUpRight size={12} className="trace-node-open-icon" aria-hidden="true" />
                      )}
                    </div>
                    <strong>{rec.taskCode || 'Recorded'}</strong>
                    <span className="trace-node-sub">
                      {task?.assignedTo && task.assignedTo !== 'Unassigned'
                        ? task.assignedTo
                        : 'Unassigned'}
                    </span>
                    <span className="trace-node-time">{fmtDate(task?.acceptedAt || rec.createdAt)}</span>
                  </StageNodeCard>

                  <StageNodeCard
                    className={hasIir ? 'is-done' : 'is-muted'}
                    onClick={openIirAction}
                    title={openIirAction ? `Open ${rec.iirNumber || docLabel} report` : undefined}
                  >
                    <div className="trace-node-head">
                      <ClipboardCheck size={13} strokeWidth={2} aria-hidden="true" />
                      <span>2. {docLabel}</span>
                      {openIirAction && (
                        <ArrowUpRight size={12} className="trace-node-open-icon" aria-hidden="true" />
                      )}
                    </div>
                    <strong>{rec.iirNumber || 'Pending Acceptance'}</strong>
                    <span className="trace-node-sub">
                      {hasIir
                        ? `${rec.acceptedQty} acc · ${rec.rejectedQty} rej`
                        : task?.status || 'To Do'}
                    </span>
                    <span className="trace-node-time">
                      {fmtDate(rpt.inspectorCompletedAt || rpt.submittedForReviewAt || rpt.updatedAt)}
                    </span>
                  </StageNodeCard>

                  <StageNodeCard
                    className={
                      hasNcr
                        ? ncr?.grnClosed
                          ? 'is-done'
                          : 'is-warn'
                        : rec.grnClosed || task?.status === 'Complete'
                          ? 'is-done'
                          : 'is-muted'
                    }
                    onClick={openNcrAction}
                    title={openNcrAction ? `Open ${rec.ncrNumber} CAPA & Review` : undefined}
                  >
                    <div className="trace-node-head">
                      <FileWarning size={13} strokeWidth={2} aria-hidden="true" />
                      <span>3. NCR</span>
                      {openNcrAction && (
                        <ArrowUpRight size={12} className="trace-node-open-icon" aria-hidden="true" />
                      )}
                    </div>
                    <strong>
                      {rec.ncrNumber || (hasIir && rec.rejectedQty === 0 ? 'None (0 Rej)' : 'No NCR')}
                    </strong>
                    <span className="trace-node-sub">
                      {hasNcr
                        ? `${rec.rejectedQty} pcs · ${ncr?.status || 'Review'}`
                        : 'Clean lot'}
                    </span>
                    <span className="trace-node-time">{fmtDate(ncr?.createdAt)}</span>
                  </StageNodeCard>

                  <StageNodeCard
                    className={
                      rec.drnNumber
                        ? 'is-fail'
                        : hasDisposition || hasCapa
                          ? 'is-done'
                          : 'is-muted'
                    }
                    onClick={openCapaDrnAction}
                    title={
                      openCapaDrnAction
                        ? rec.drnNumber
                          ? `Open ${rec.drnNumber} Review`
                          : ncr
                            ? `Open ${rec.ncrNumber} CAPA`
                            : `Open ${rec.iirNumber || docLabel}`
                        : undefined
                    }
                  >
                    <div className="trace-node-head">
                      <ShieldCheck size={13} strokeWidth={2} aria-hidden="true" />
                      <span>4. CAPA / DRN</span>
                      {openCapaDrnAction && (
                        <ArrowUpRight size={12} className="trace-node-open-icon" aria-hidden="true" />
                      )}
                    </div>
                    <strong>
                      {rec.drnNumber
                        ? rec.drnNumber
                        : rec.isDeviation
                          ? ncr?.deviationRef || 'Deviation'
                          : hasNcr
                            ? hasCapa
                              ? `CAPA Saved (${capaList.length})`
                              : 'Pending CAPA'
                            : rpt.disposition || 'Standard Release'}
                    </strong>
                    <span className="trace-node-sub">
                      {ncr?.managerDecision ||
                        (hasCapa
                          ? formatCapaSummary(ncr)
                          : hasNcr
                            ? 'QC Review'
                            : 'No defect action')}
                    </span>
                    <span className="trace-node-time">
                      {fmtDate(ncr?.capa?.addedAt || ncr?.reviewedAt)}
                    </span>
                  </StageNodeCard>

                  <StageNodeCard
                    className={rec.grnClosed ? 'is-done' : 'is-warn'}
                    onClick={openGrnAction}
                    title={openGrnAction ? 'Open GRN / Order Register' : undefined}
                  >
                    {(() => {
                      const releaseMeta = getTaskReleaseMeta(task || rec);
                      return (
                        <>
                          <div className="trace-node-head">
                            <CheckCircle2 size={13} strokeWidth={2} aria-hidden="true" />
                            <span>
                              {releaseMeta.isOrderBased ? `5. ${releaseMeta.docType}` : '5. GRN'}
                            </span>
                            {openGrnAction && (
                              <ArrowUpRight size={12} className="trace-node-open-icon" aria-hidden="true" />
                            )}
                          </div>
                          <strong>{rec.grnClosed ? releaseMeta.closedLabel : releaseMeta.openLabel}</strong>
                          <span className="trace-node-sub">
                            {releaseMeta.refNumber
                              ? `${releaseMeta.docType} ${releaseMeta.refNumber}`
                              : `No ${releaseMeta.docType} #`}
                          </span>
                        </>
                      );
                    })()}
                    <span className="trace-node-time">
                      {rec.grnClosedAt
                        ? fmtDate(rec.grnClosedAt)
                        : ncr?.reviewedByName || rpt.reviewedByName || 'Awaiting sign-off'}
                    </span>
                  </StageNodeCard>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
