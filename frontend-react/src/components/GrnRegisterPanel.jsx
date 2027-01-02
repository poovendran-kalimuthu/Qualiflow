import { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, Clock, FileDown, FileWarning, PackageCheck, Search } from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import {
  REGISTER_PAGE_SIZE,
  RegisterPagination,
  useRealtimeRegisterSync,
} from './RegisterPagination.jsx';
import { TaskTimelineModal } from './TaskTimelineOverview.jsx';
import { downloadIirPdfReport } from '../utils/iirPdfReport.js';
import {
  getTaskReleaseMeta,
  isOrderOrGrnRegisterTask,
} from '../utils/releaseLabelHelpers.js';
import { SlidingTabList } from './ui/SlidingTabList.jsx';

const GRN_STATUS_FILTERS = [
  'All',
  'Pending Release',
  'Ready for Closure',
  'Blocked by NCR',
  'Closed',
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
  syncing = false,
  onSync,
  onOpenIir,
  onOpenNcrRegister,
  onOpenNcrReview,
}) {
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [timelineTaskId, setTimelineTaskId] = useState('');
  const { isSyncing, triggerSync } = useRealtimeRegisterSync(onSync);

  const ncrByTaskId = useMemo(() => {
    const map = new Map();
    for (const n of ncrs) {
      if (n?.taskId) map.set(n.taskId, n);
    }
    return map;
  }, [ncrs]);

  const grnItems = useMemo(
    () => tasks.filter(isOrderOrGrnRegisterTask),
    [tasks]
  );

  function getGrnBucket(task) {
    if (task.iirReport?.grnClosed) return 'Closed';
    const linked = ncrByTaskId.get(task._id);
    const hasOpenNcr = Boolean(
      linked && ['Review', 'Pending Approval'].includes(linked.status) && !linked.grnClosed
    );
    if (hasOpenNcr) return 'Blocked by NCR';
    if (task.status === 'Complete') return 'Ready for Closure';
    return 'Pending Release';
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
        (d.workOrderNumber || '').toLowerCase().includes(term) ||
        (d.productionOrderNumber || '').toLowerCase().includes(term) ||
        (task.iirNumber || '').toLowerCase().includes(term) ||
        (task.taskCode || '').toLowerCase().includes(term) ||
        (task.title || '').toLowerCase().includes(term) ||
        (d.vendorName || d.supplierName || d.vendor || '').toLowerCase().includes(term) ||
        (d.partName || d.assemblyName || d.deviceModel || '').toLowerCase().includes(term) ||
        (d.partNumber || '').toLowerCase().includes(term) ||
        (linkedNcr?.ncrNumber || rpt.ncrNumber || '').toLowerCase().includes(term) ||
        (linkedNcr?.drnNumber || rpt.drnNumber || '').toLowerCase().includes(term) ||
        (task.assignedTo || '').toLowerCase().includes(term)
      );
    });
  }, [grnItems, statusFilter, search, ncrByTaskId]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, search]);

  const paginatedItems = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filtered.length / REGISTER_PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * REGISTER_PAGE_SIZE;
    return filtered.slice(start, start + REGISTER_PAGE_SIZE);
  }, [filtered, currentPage]);

  const timelineTask = useMemo(
    () => grnItems.find((t) => t._id === timelineTaskId) || null,
    [grnItems, timelineTaskId]
  );

  return (
    <section className="kb-shell" aria-label="GRN / Order Register">
      <div className="tm-sticky-header">
        <div className="kb-header-bar">
          <div className="kb-brand-title">
            <span className="kb-brand-square" aria-hidden="true">
              <PackageCheck size={18} strokeWidth={2} color="#ffffff" />
            </span>
            <div className="tm-header-copy">
              <div className="tm-header-title-row">
                <h1>GRN / Order Register</h1>
                <span className="tm-header-count-pill">{grnItems.length}</span>
                {openGrnCount > 0 && (
                  <span className="iir-balance-pill is-warn">{openGrnCount} open</span>
                )}
                {(loading || syncing || isSyncing) && (
                  <SyncStatusBadge label="Syncing..." />
                )}
              </div>
              <p className="tm-header-subtitle">
                Track every GRN, Production Order, and Work Order across inspection, linked NCR/DRN
                dispositions, and final closure.
              </p>
            </div>
          </div>

          <div className="kb-header-right">
            <div className="kb-search-box">
              <span className="kb-search-icon" aria-hidden="true">
                <Search size={15} strokeWidth={1.75} />
              </span>
              <input
                type="search"
                autoComplete="off"
                aria-label="Search GRN / Order register"
                placeholder="Search GRN / Order #, vendor, part, IIR/FIR, NCR..."
                value={search}
                disabled={loading}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
        </div>

        <SlidingTabList
          activeKey={statusFilter}
          className="ncr-filter-row"
          ariaLabel="Filter GRN and Order records by status"
          style={{ marginBottom: 0 }}
        >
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
                onClick={() => {
                  setStatusFilter(st);
                  triggerSync();
                }}
              >
                <span>{st}</span>
                <span className="ncr-filter-count">{count}</span>
              </button>
            );
          })}
        </SlidingTabList>
      </div>

      {loading || isSyncing ? (
        <TasksSkeletonGrid count={6} label="Loading GRN / Order register" />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span>
            {search.trim() || statusFilter !== 'All'
              ? 'No GRN or Order records match your current filter.'
              : 'No GRN or Order records registered yet. Create an Inward, Sub-Assembly, or Device Inspection task to track it here.'}
          </span>
        </div>
      ) : (
        <div className="kb-cards-grid section-transition">
          {paginatedItems.map((task) => {
            const d = task.details || {};
            const rpt = task.iirReport || {};
            const linkedNcr = ncrByTaskId.get(task._id) || null;
            const releaseMeta = getTaskReleaseMeta(task);
            const docShortLabel =
              releaseMeta.docType === 'Production Order' ? 'Prod Order' : releaseMeta.docType;
            const bucket = getGrnBucket(task);
            const grnClosed = bucket === 'Closed';
            const blockedByNcr = bucket === 'Blocked by NCR';
            const readyForClosure = bucket === 'Ready for Closure';
            const statusPillLabel = grnClosed
              ? releaseMeta.closedLabel
              : blockedByNcr || readyForClosure
                ? bucket
                : releaseMeta.isOrderBased
                  ? 'Pending Release'
                  : 'Pending GRN';
            const isFirTask = task.category === 'Device Inspection';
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
                      {releaseMeta.refNumber
                        ? `${docShortLabel} ${releaseMeta.refNumber}`
                        : `${docShortLabel} Pending`}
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
                      <span>{statusPillLabel}</span>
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
                        {d.vendorName || d.supplierName || d.vendor || '—'}
                      </span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">
                        {isFirTask ? 'Device / Model' : 'Part / Material'}
                      </span>
                      <span className="kb-detail-value">
                        {d.partNumber || d.partName || d.assemblyName || d.deviceModel || '—'}
                      </span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">{releaseMeta.refLabel}</span>
                      <span className="kb-detail-value">
                        {releaseMeta.refNumber || 'Pending Entry'}
                      </span>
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
                        {releaseMeta.closureHeading} <strong>{progressTarget}/4</strong>
                      </span>
                      <span>
                        {grnClosed
                          ? rpt.grnClosedAt
                            ? `Closed ${String(rpt.grnClosedAt).slice(0, 10)}`
                            : releaseMeta.closedLabel
                          : readyForClosure
                            ? 'Ready in 2. GRN / Order Approvals'
                            : blockedByNcr
                              ? 'Awaiting NCR Clearance'
                              : task.status === 'Review'
                                ? `Awaiting ${isFirTask ? 'FIR' : 'IIR'} Approval`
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
                          title={isFirTask ? 'Download FIR PDF' : 'Download IIR PDF'}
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
                          title={isFirTask ? 'Open Task / FIR workspace' : 'Open Task / IIR workspace'}
                          onClick={() => onOpenIir(task)}
                        >
                          <ClipboardCheck size={12} strokeWidth={1.85} aria-hidden="true" />
                          <span>{isFirTask ? 'Open FIR' : 'Open IIR'}</span>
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

      {!loading && !isSyncing && (
        <RegisterPagination
          totalItems={filtered.length}
          currentPage={currentPage}
          itemLabel="records"
          onPageChange={(page) => {
            setCurrentPage(page);
            triggerSync();
          }}
        />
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
