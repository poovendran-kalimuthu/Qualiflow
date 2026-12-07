import { useMemo, useState } from 'react';
import { ClipboardCheck, Clock, FileDown, FileWarning, Search } from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { TaskTimelineModal } from './TaskTimelineOverview.jsx';
import { downloadIirPdfReport } from '../utils/iirPdfReport.js';

const GRN_STATUS_FILTERS = [
  'All',
  'Pending GRN',
  'Ready for Closure',
  'Blocked by NCR',
  'GRN Closed',
];

function getInitials(name = 'Q') {
  return String(name || 'Q')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export default function GrnRegisterPanel({
  tasks = [],
  ncrs = [],
  loading = false,
  onOpenIir,
  onOpenNcrRegister,
  onOpenNcrReview,
}) {
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [timelineTaskId, setTimelineTaskId] = useState('');

  const ncrByTaskId = useMemo(() => {
    const map = new Map();
    for (const n of ncrs) {
      if (n?.taskId) map.set(n.taskId, n);
    }
    return map;
  }, [ncrs]);

  const grnItems = useMemo(
    () =>
      tasks.filter((t) => {
        const d = t.details || {};
        const hasGrnRef = Boolean(String(d.grnNumber || d.poOrGrnNumber || '').trim());
        const isInwardTask = t.category === 'Inward Inspection';
        const grnClosed = Boolean(t.iirReport?.grnClosed);
        return hasGrnRef || grnClosed || (isInwardTask && Boolean(t.iirNumber || t.iirReport));
      }),
    [tasks]
  );

  function getGrnBucket(task) {
    if (task.iirReport?.grnClosed) return 'GRN Closed';
    const linked = ncrByTaskId.get(task._id);
    const hasOpenNcr = Boolean(
      linked && ['Review', 'Pending Approval'].includes(linked.status) && !linked.grnClosed
    );
    if (hasOpenNcr) return 'Blocked by NCR';
    if (task.status === 'Complete') return 'Ready for Closure';
    return 'Pending GRN';
  }

  const openGrnCount = useMemo(
    () => grnItems.filter((t) => !t.iirReport?.grnClosed).length,
    [grnItems]
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return grnItems.filter((task) => {
      if (statusFilter !== 'All' && getGrnBucket(task) !== statusFilter) {
        return false;
      }
      if (!term) return true;
      const d = task.details || {};
      const rpt = task.iirReport || {};
      const linkedNcr = ncrByTaskId.get(task._id);
      return (
        (d.grnNumber || d.poOrGrnNumber || '').toLowerCase().includes(term) ||
        (task.iirNumber || '').toLowerCase().includes(term) ||
        (task.taskCode || '').toLowerCase().includes(term) ||
        (task.title || '').toLowerCase().includes(term) ||
        (d.vendorName || d.supplierName || '').toLowerCase().includes(term) ||
        (d.partName || d.assemblyName || '').toLowerCase().includes(term) ||
        (d.partNumber || '').toLowerCase().includes(term) ||
        (linkedNcr?.ncrNumber || rpt.ncrNumber || '').toLowerCase().includes(term) ||
        (linkedNcr?.drnNumber || rpt.drnNumber || '').toLowerCase().includes(term) ||
        (task.assignedTo || '').toLowerCase().includes(term)
      );
    });
  }, [grnItems, statusFilter, search, ncrByTaskId]);

  const timelineTask = useMemo(
    () => grnItems.find((t) => t._id === timelineTaskId) || null,
    [grnItems, timelineTaskId]
  );

  return (
    <section className="panel" aria-label="GRN Register">
      <div className="panel-header ncr-header-bar">
        <div>
          <div className="iir-band-title">
            <h2>Goods Receipt Notes Register (GRN)</h2>
            <span className="iir-count-tag">{grnItems.length}</span>
            {openGrnCount > 0 && (
              <span className="iir-balance-pill is-warn">{openGrnCount} open GRN</span>
            )}
          </div>
          <p className="panel-subtitle">
            Track every incoming GRN lot across inspection, linked NCR/DRN dispositions, and final
            GRN closure.
          </p>
        </div>

        <div className="kb-header-right">
          {loading && <SyncStatusBadge label="Syncing GRNs..." />}

          <div className="kb-search-box">
            <span className="kb-search-icon" aria-hidden="true">
              <Search size={15} strokeWidth={1.75} />
            </span>
            <input
              type="search"
              autoComplete="off"
              aria-label="Search GRN register"
              placeholder="Search GRN #, vendor, part, IIR, NCR..."
              value={search}
              disabled={loading}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="ncr-filter-row" role="tablist" aria-label="Filter GRNs by status">
        {GRN_STATUS_FILTERS.map((st) => {
          const active = statusFilter === st;
          const count =
            st === 'All'
              ? grnItems.length
              : grnItems.filter((item) => getGrnBucket(item) === st).length;
          return (
            <button
              key={st}
              type="button"
              role="tab"
              aria-selected={active}
              className={`ncr-filter-tab ${active ? 'is-active' : ''}`}
              onClick={() => setStatusFilter(st)}
            >
              <span>{st}</span>
              <span className="ncr-filter-count">{count}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <TasksSkeletonGrid count={6} label="Loading GRN register" />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span>
            {search.trim() || statusFilter !== 'All'
              ? 'No GRN records match your current filter.'
              : 'No GRN records registered yet. Create an Inward Inspection task with or without a GRN number to track it here.'}
          </span>
        </div>
      ) : (
        <div className="kb-cards-grid section-transition">
          {filtered.map((task) => {
            const d = task.details || {};
            const rpt = task.iirReport || {};
            const linkedNcr = ncrByTaskId.get(task._id) || null;
            const grnRef = String(d.grnNumber || d.poOrGrnNumber || '').trim();
            const bucket = getGrnBucket(task);
            const grnClosed = bucket === 'GRN Closed';
            const blockedByNcr = bucket === 'Blocked by NCR';
            const readyForClosure = bucket === 'Ready for Closure';
            const received = Number(d.receivedQty || d.sampleQty || rpt.receivedQty || 0);
            const accepted = Number(rpt.acceptedQty || 0);
            const rejected = Number(rpt.rejectedQty || 0);
            const ownerName =
              rpt.reviewedByName ||
              rpt.inspectorCompletedByName ||
              task.acceptedByName ||
              task.assignedTo ||
              'QC Inspector';

            const progressTarget = grnClosed ? 4 : readyForClosure ? 3 : task.status === 'Review' || blockedByNcr ? 2 : 1;

            return (
              <article key={task._id} className="kb-card">
                <div className="kb-card-top">
                  <div className="kb-card-tags">
                    <span className="tm-cat-pill tm-cat-inward">
                      {grnRef ? `GRN ${grnRef}` : 'GRN Pending'}
                    </span>
                    <span
                      className={`kb-status-pill ${
                        grnClosed
                          ? 'kb-count-complete'
                          : blockedByNcr || readyForClosure
                            ? 'kb-count-review'
                            : 'kb-count-progress'
                      }`}
                    >
                      <span
                        className={`kb-col-dot ${
                          grnClosed
                            ? 'kb-dot-complete'
                            : blockedByNcr || readyForClosure
                              ? 'kb-dot-review'
                              : 'kb-dot-progress'
                        }`}
                      />
                      <span>{bucket}</span>
                    </span>
                  </div>
                  {task.taskCode && <span className="kb-code-pill">{task.taskCode}</span>}
                </div>

                <div className="kb-card-subcat-row tone-indigo">
                  <span className="kb-subcat-label">
                    <span className="kb-subcat-dot" aria-hidden="true" />
                    <span className="kb-subcat-text">{task.subCategory || task.category}</span>
                  </span>
                </div>

                <h3 className="kb-card-title" title={task.title}>
                  {task.title}
                </h3>

                <div className="kb-card-refs-row">
                  {task.iirNumber && <span className="tm-iir-badge">{task.iirNumber}</span>}
                  {(linkedNcr?.ncrNumber || rpt.ncrNumber) && (
                    <span className="tm-ncr-badge">
                      {linkedNcr?.ncrNumber || rpt.ncrNumber}
                    </span>
                  )}
                  {(linkedNcr?.drnNumber || rpt.drnNumber) && (
                    <span className="tm-drn-badge">
                      {linkedNcr?.drnNumber || rpt.drnNumber}
                    </span>
                  )}
                  {task.splitGroup?.total > 1 && (
                    <span className="tm-split-badge">
                      Split {task.splitGroup.part}/{task.splitGroup.total}
                    </span>
                  )}
                </div>

                <div className="kb-details-box">
                  <div className="kb-details-grid">
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">Vendor</span>
                      <span className="kb-detail-value">
                        {d.vendorName || d.supplierName || '—'}
                      </span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">Part / Material</span>
                      <span className="kb-detail-value">
                        {d.partNumber || d.partName || d.assemblyName || '—'}
                      </span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">GRN / PO #</span>
                      <span className="kb-detail-value">{grnRef || 'Pending Entry'}</span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">Accepted / Rejected</span>
                      <span className="kb-detail-value">
                        {received > 0
                          ? `${accepted} acc · ${rejected} rej / ${received}`
                          : `${accepted} acc · ${rejected} rej`}
                        {Number(rpt.conditionallyApprovedQty || 0) > 0
                          ? ` (+${rpt.conditionallyApprovedQty} cond.)`
                          : ''}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="kb-card-bottom">
                  <div className="kb-progress-block">
                    <div className="kb-progress-header">
                      <span>
                        GRN Lifecycle <strong>{progressTarget}/4</strong>
                      </span>
                      <span>
                        {grnClosed
                          ? rpt.grnClosedAt
                            ? `Closed ${String(rpt.grnClosedAt).slice(0, 10)}`
                            : 'GRN Closed'
                          : readyForClosure
                            ? 'Ready in 2. GRN Approvals'
                            : blockedByNcr
                              ? 'Awaiting NCR Clearance'
                              : task.status === 'Review'
                                ? 'Awaiting IIR Approval'
                                : 'In Inspection'}
                      </span>
                    </div>
                    <div className="kb-progress-segments">
                      {[1, 2, 3, 4].map((step) => (
                        <span
                          key={step}
                          className={`kb-progress-bar ${
                            step <= progressTarget
                              ? `is-filled ${
                                  grnClosed
                                    ? 'stage-complete'
                                    : blockedByNcr || readyForClosure
                                      ? 'stage-review'
                                      : 'stage-progress'
                                }`
                              : ''
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="kb-card-footer">
                    <div className="kb-assignee" title={ownerName}>
                      <span className="kb-assignee-avatar">{getInitials(ownerName)}</span>
                      <span className="kb-assignee-name">{ownerName}</span>
                    </div>

                    <div className="kb-footer-right">
                      <button
                        type="button"
                        className="kb-advance-btn"
                        title="View task overview and activity timeline"
                        onClick={() => setTimelineTaskId(task._id)}
                      >
                        <Clock size={12} strokeWidth={1.85} aria-hidden="true" />
                        <span>Timeline</span>
                      </button>

                      {(task.iirNumber || task.iirReport) && (
                        <button
                          type="button"
                          className="kb-advance-btn"
                          title="Download IIR PDF"
                          onClick={() => downloadIirPdfReport(task)}
                        >
                          <FileDown size={12} strokeWidth={1.85} aria-hidden="true" />
                          <span>PDF</span>
                        </button>
                      )}

                      {linkedNcr && (onOpenNcrReview || onOpenNcrRegister) && (
                        <button
                          type="button"
                          className="kb-advance-btn"
                          title={`Open ${linkedNcr.ncrNumber} CAPA & Review`}
                          onClick={() =>
                            onOpenNcrReview
                              ? onOpenNcrReview(linkedNcr)
                              : onOpenNcrRegister?.()
                          }
                        >
                          <FileWarning size={12} strokeWidth={1.85} aria-hidden="true" />
                          <span>NCR</span>
                        </button>
                      )}

                      {onOpenIir && (
                        <button
                          type="button"
                          className="kb-advance-btn is-view-iir"
                          title="Open Task / IIR workspace"
                          onClick={() => onOpenIir(task)}
                        >
                          <ClipboardCheck size={12} strokeWidth={1.85} aria-hidden="true" />
                          <span>Open IIR</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <TaskTimelineModal
        task={timelineTask}
        linkedNcr={timelineTask ? ncrByTaskId.get(timelineTask._id) || null : null}
        onDownloadPdf={downloadIirPdfReport}
        onClose={() => setTimelineTaskId('')}
        onOpenIir={onOpenIir}
      />
    </section>
  );
}
