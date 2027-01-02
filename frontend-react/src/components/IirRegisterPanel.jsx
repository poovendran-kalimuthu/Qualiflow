import { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, Clock, Cpu, Factory, FileCheck2, FileDown, Search } from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import {
  REGISTER_PAGE_SIZE,
  RegisterPagination,
  useRealtimeRegisterSync,
} from './RegisterPagination.jsx';
import { TaskTimelineModal } from './TaskTimelineOverview.jsx';
import { downloadIirPdfReport } from '../utils/iirPdfReport.js';
import { getTaskReleaseMeta } from '../utils/releaseLabelHelpers.js';
import { SlidingTabList } from './ui/SlidingTabList.jsx';

const IIR_STATUS_FILTERS = ['All', 'To Do', 'In Progress', 'Pending Approval', 'Approved'];

function getInitials(name = 'Q') {
  return String(name || 'Q')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function getIirFilterBucket(task) {
  if (task.status === 'Complete') return 'Approved';
  if (task.status === 'Review') return 'Pending Approval';
  if (task.status === 'To Do') return 'To Do';
  return 'In Progress';
}

const REGISTER_MODE_META = {
  iir: {
    category: 'Inward Inspection',
    title: 'IIR Register (Inward Inspection)',
    subtitle:
      'Inward Material Inspection reports (IIR) with sampling quantities, approval status, and PDF exports.',
    ariaLabel: 'IIR Register',
  },
  fir: {
    category: 'Device Inspection',
    title: 'FIR Register (Final / Device Inspection)',
    subtitle:
      'Device & Final Inspection reports (FIR) across Intermediate QC, Final QC, and Visual QC.',
    ariaLabel: 'FIR Register',
  },
  vir: {
    category: 'Vendor-line Inspection',
    title: 'VIR Register (Vendor-line Inspection)',
    subtitle:
      'Vendor-line Inspection reports (VIR) across Development Sample Inspection, First Article Inspection, In-Process QC, and Finished Goods QC.',
    ariaLabel: 'VIR Register',
  },
  all: {
    category: null,
    title: 'Inspection Reports Register (IIR / FIR / VIR)',
    subtitle:
      'Complete register of Inward (IIR), Final/Device (FIR), and Vendor-Line (VIR) inspection reports with approval status, dispositions, and PDF exports.',
    ariaLabel: 'IIR Register',
  },
};

export default function IirRegisterPanel({
  tasks = [],
  ncrs = [],
  loading = false,
  syncing = false,
  onSync,
  categoryMode = 'all',
  onOpenIir,
}) {
  const modeMeta = REGISTER_MODE_META[categoryMode] || REGISTER_MODE_META.all;
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [timelineTaskId, setTimelineTaskId] = useState('');
  const { isSyncing, triggerSync } = useRealtimeRegisterSync(onSync);
  const ModeIcon =
    categoryMode === 'fir' ? Cpu : categoryMode === 'vir' ? Factory : FileCheck2;

  const ncrByTaskId = useMemo(() => {
    const map = new Map();
    for (const n of ncrs) {
      if (n?.taskId) map.set(n.taskId, n);
    }
    return map;
  }, [ncrs]);

  const iirItems = useMemo(
    () =>
      tasks.filter(
        (t) =>
          (!modeMeta.category || t.category === modeMeta.category) &&
          (Boolean(t.iirNumber) ||
            Boolean(t.iirReport && (t.iirReport.sampledQty > 0 || t.iirReport.checks?.length > 0)))
      ),
    [tasks, modeMeta.category]
  );

  const pendingApprovalCount = useMemo(
    () => iirItems.filter((t) => t.status === 'Review').length,
    [iirItems]
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return iirItems.filter((task) => {
      if (statusFilter !== 'All' && getIirFilterBucket(task) !== statusFilter) {
        return false;
      }
      if (!term) return true;
      const d = task.details || {};
      const rpt = task.iirReport || {};
      const linkedNcr = ncrByTaskId.get(task._id);
      return (
        (task.iirNumber || '').toLowerCase().includes(term) ||
        (task.taskCode || '').toLowerCase().includes(term) ||
        (task.title || '').toLowerCase().includes(term) ||
        (task.category || '').toLowerCase().includes(term) ||
        (task.subCategory || '').toLowerCase().includes(term) ||
        (task.assignedTo || '').toLowerCase().includes(term) ||
        (d.vendorName || d.supplierName || '').toLowerCase().includes(term) ||
        (d.partName || d.assemblyName || d.deviceModel || '').toLowerCase().includes(term) ||
        (d.partNumber || d.serialNumber || '').toLowerCase().includes(term) ||
        (d.grnNumber || d.poOrGrnNumber || '').toLowerCase().includes(term) ||
        (d.workOrderNumber || '').toLowerCase().includes(term) ||
        (d.productionOrderNumber || '').toLowerCase().includes(term) ||
        (rpt.disposition || '').toLowerCase().includes(term) ||
        (linkedNcr?.ncrNumber || rpt.ncrNumber || '').toLowerCase().includes(term) ||
        (linkedNcr?.drnNumber || rpt.drnNumber || '').toLowerCase().includes(term)
      );
    });
  }, [iirItems, statusFilter, search, ncrByTaskId]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, search, categoryMode]);

  const paginatedItems = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filtered.length / REGISTER_PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * REGISTER_PAGE_SIZE;
    return filtered.slice(start, start + REGISTER_PAGE_SIZE);
  }, [filtered, currentPage]);

  const timelineTask = useMemo(
    () => iirItems.find((t) => t._id === timelineTaskId) || null,
    [iirItems, timelineTaskId]
  );

  return (
    <section className="kb-shell" aria-label={modeMeta.ariaLabel}>
      <div className="tm-sticky-header">
        <div className="kb-header-bar">
          <div className="kb-brand-title">
            <span className="kb-brand-square" aria-hidden="true">
              <ModeIcon size={18} strokeWidth={2} color="#ffffff" />
            </span>
            <div className="tm-header-copy">
              <div className="tm-header-title-row">
                <h1>{modeMeta.title}</h1>
                <span className="tm-header-count-pill">{iirItems.length}</span>
                {pendingApprovalCount > 0 && (
                  <span className="iir-balance-pill is-warn">
                    {pendingApprovalCount} awaiting approval
                  </span>
                )}
                {(loading || syncing || isSyncing) && (
                  <SyncStatusBadge label="Syncing..." />
                )}
              </div>
              <p className="tm-header-subtitle">{modeMeta.subtitle}</p>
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
                aria-label="Search IIR register"
                placeholder="Search IIR #, FIR #, VIR #, GRN, vendor..."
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
          ariaLabel="Filter inspection reports by status"
          style={{ marginBottom: 0 }}
        >
          {IIR_STATUS_FILTERS.map((st) => {
            const active = statusFilter === st;
            const count =
              st === 'All'
                ? iirItems.length
                : iirItems.filter((item) => getIirFilterBucket(item) === st).length;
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
        <TasksSkeletonGrid count={6} label="Loading inspection reports" />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span>
            {search.trim() || statusFilter !== 'All'
              ? 'No inspection reports match your current filter.'
              : 'No inspection reports registered yet. Accepting an inspection task generates its IIR / FIR / VIR reference.'}
          </span>
        </div>
      ) : (
        <div className="kb-cards-grid section-transition">
          {paginatedItems.map((task) => {
            const d = task.details || {};
            const rpt = task.iirReport || {};
            const linkedNcr = ncrByTaskId.get(task._id) || null;
            const received = Number(d.receivedQty || d.sampleQty || rpt.receivedQty || 0);
            const sampled = Number(rpt.sampledQty || 0);
            const accepted = Number(rpt.acceptedQty || 0);
            const rejected = Number(rpt.rejectedQty || 0);
            const grnClosed = Boolean(rpt.grnClosed);
            const isComplete = task.status === 'Complete';
            const isReview = task.status === 'Review';
            const isTodo = task.status === 'To Do';
            const ownerName =
              rpt.inspectorCompletedByName ||
              rpt.submittedForReviewByName ||
              task.acceptedByName ||
              task.assignedTo ||
              'QC Inspector';

            const statusLabel = isComplete
              ? grnClosed
                ? 'Approved · GRN Closed'
                : 'Approved'
              : isReview
                ? 'Pending Approval'
                : isTodo
                  ? 'To Do'
                  : 'In Progress';

            const progressTarget = grnClosed ? 4 : isComplete ? 3 : isReview ? 2 : isTodo ? 0 : 1;

            return (
              <article key={task._id} className="kb-card">
                <div className="kb-card-top">
                  <div className="kb-card-tags">
                    <span className="tm-cat-pill tm-cat-device">{task.category}</span>
                    <span
                      className={`kb-status-pill ${
                        isComplete
                          ? 'kb-count-complete'
                          : isReview
                            ? 'kb-count-review'
                            : isTodo
                              ? 'kb-count-todo'
                              : 'kb-count-progress'
                      }`}
                    >
                      <span
                        className={`kb-col-dot ${
                          isComplete
                            ? 'kb-dot-complete'
                            : isReview
                              ? 'kb-dot-review'
                              : isTodo
                                ? 'kb-dot-todo'
                                : 'kb-dot-progress'
                        }`}
                      />
                      <span>{statusLabel}</span>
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
                  {task.category !== 'Vendor-line Inspection' &&
                    (linkedNcr?.ncrNumber || rpt.ncrNumber) && (
                      <span className="tm-ncr-badge">
                        {linkedNcr?.ncrNumber || rpt.ncrNumber}
                      </span>
                    )}
                  {task.category !== 'Vendor-line Inspection' &&
                    (linkedNcr?.drnNumber || rpt.drnNumber) && (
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
                      <span className="kb-detail-label">
                        {task.category === 'Device Inspection' ? 'Device Category' : 'Vendor / Line'}
                      </span>
                      <span className="kb-detail-value">
                        {task.category === 'Device Inspection'
                          ? d.deviceCategory || 'New'
                          : d.vendorName || d.supplierName || d.productionLine || '—'}
                      </span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">
                        {task.subCategory === 'Sub - Assembly QC'
                          ? 'Prod / Work Order'
                          : task.category === 'Device Inspection'
                            ? 'Prod Order No'
                            : 'Part / GRN'}
                      </span>
                      <span className="kb-detail-value">
                        {task.subCategory === 'Sub - Assembly QC'
                          ? d.workOrderNumber || '—'
                          : task.category === 'Device Inspection'
                            ? d.productionOrderNumber || d.deviceModel || '—'
                            : [d.partNumber || d.deviceModel, d.grnNumber || d.poOrGrnNumber]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                      </span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">
                        {task.category === 'Device Inspection'
                          ? 'Passed / Inspected'
                          : 'Accepted / Sampled'}
                      </span>
                      <span className="kb-detail-value">
                        {received > 0
                          ? `${accepted} / ${received} pcs`
                          : sampled > 0
                            ? `${accepted} / ${sampled} ${
                                task.category === 'Device Inspection' ? 'inspected' : 'sampled'
                              }`
                            : 'Draft'}
                        {Number(rpt.conditionallyApprovedQty || 0) > 0
                          ? ` (+${rpt.conditionallyApprovedQty} cond.)`
                          : ''}
                      </span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">Disposition</span>
                      <span className="kb-detail-value">
                        {task.category === 'Device Inspection'
                          ? 'Accepted'
                          : rpt.disposition || (rejected > 0 ? `${rejected} rejected` : 'Pending')}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="kb-card-bottom">
                  <div className="kb-progress-block">
                    <div className="kb-progress-header">
                      <span>
                        Lifecycle <strong>{progressTarget}/4</strong>
                      </span>
                      <span>
                        {grnClosed
                          ? getTaskReleaseMeta(task).closedLabel
                          : isComplete
                            ? task.category === 'Device Inspection'
                              ? 'FIR Approved'
                              : 'IIR Approved'
                            : isReview
                              ? 'Awaiting Approver'
                              : 'Inspection Active'}
                      </span>
                    </div>
                    <div className="kb-progress-segments">
                      {[1, 2, 3, 4].map((step) => (
                        <span
                          key={step}
                          className={`kb-progress-bar ${
                            step <= progressTarget
                              ? `is-filled ${
                                  isComplete
                                    ? 'stage-complete'
                                    : isReview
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

                      <button
                        type="button"
                        className="kb-advance-btn"
                        title={`Download ${
                          task.category === 'Device Inspection'
                            ? 'FIR'
                            : task.category === 'Vendor-line Inspection'
                              ? 'VIR'
                              : 'IIR'
                        } PDF`}
                        onClick={() => downloadIirPdfReport(task)}
                      >
                        <FileDown size={12} strokeWidth={1.85} aria-hidden="true" />
                        <span>PDF</span>
                      </button>

                      {onOpenIir && (
                        <button
                          type="button"
                          className="kb-advance-btn is-view-iir"
                          title={`Open ${
                            task.category === 'Device Inspection'
                              ? 'FIR'
                              : task.category === 'Vendor-line Inspection'
                                ? 'VIR'
                                : 'IIR'
                          } inspection workspace`}
                          onClick={() => onOpenIir(task)}
                        >
                          <ClipboardCheck size={12} strokeWidth={1.85} aria-hidden="true" />
                          <span>
                            {task.category === 'Device Inspection'
                              ? 'Open FIR'
                              : task.category === 'Vendor-line Inspection'
                                ? 'Open VIR'
                                : 'Open IIR'}
                          </span>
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
          itemLabel="reports"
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
