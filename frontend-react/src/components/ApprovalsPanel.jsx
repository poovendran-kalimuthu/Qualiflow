import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  FileWarning,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { QualityRecordDetailModal } from './QualityRecordCard.jsx';
import {
  downloadDrnPdfReport,
  downloadIirPdfReport,
  downloadNcrPdfReport,
} from '../utils/iirPdfReport.js';

function getInitials(name = 'Q') {
  return String(name || 'Q')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export default function ApprovalsPanel({
  tasks = [],
  ncrs = [],
  currentUser,
  loading = false,
  onApproveTask,
  onReturnTask,
  onReleaseGrn,
  onReviewNcr,
  onOpenIir,
  onOpenNcrs,
  onOpenDrns,
}) {
  const [activeTab, setActiveTab] = useState('task'); // 'task' | 'iir-grn' | 'ncr-drn' | 'ncr-iir'
  const [viewFilter, setViewFilter] = useState('pending'); // 'pending' | 'completed'
  const [search, setSearch] = useState('');
  const [taskNotesById, setTaskNotesById] = useState({});
  const [busyTaskId, setBusyTaskId] = useState('');

  // Shared modal state for CAPA & NCR dispositions
  const [selectedNcrId, setSelectedNcrId] = useState('');
  const [capaDrafts, setCapaDrafts] = useState({});
  const [ncrNotesById, setNcrNotesById] = useState({});
  const [deviationRefsById, setDeviationRefsById] = useState({});
  const [ncrErrorById, setNcrErrorById] = useState({});
  const [busyNcrId, setBusyNcrId] = useState('');

  const isManagerOrAdmin = ['QC Manager', 'Administration'].includes(currentUser?.role);
  const term = search.trim().toLowerCase();

  // Map open/linked NCRs by taskId
  const ncrByTaskId = useMemo(() => {
    const map = new Map();
    for (const n of ncrs) {
      if (n.taskId) map.set(n.taskId, n);
    }
    return map;
  }, [ncrs]);

  const taskById = useMemo(() => {
    const map = new Map();
    for (const t of tasks) map.set(t._id, t);
    return map;
  }, [tasks]);

  // Tab 1: Task Approvals (Review -> Complete)
  const taskApprovals = useMemo(() => {
    return tasks.filter((t) => {
      const matchesBucket =
        viewFilter === 'pending' ? t.status === 'Review' : t.status === 'Complete';
      if (!matchesBucket) return false;
      if (!term) return true;
      return (
        (t.taskCode || '').toLowerCase().includes(term) ||
        (t.iirNumber || '').toLowerCase().includes(term) ||
        (t.title || '').toLowerCase().includes(term) ||
        (t.assignedTo || '').toLowerCase().includes(term) ||
        (t.details?.vendorName || '').toLowerCase().includes(term) ||
        (t.details?.grnNumber || '').toLowerCase().includes(term)
      );
    });
  }, [tasks, viewFilter, term]);

  // Tab 2: IIR to GRN (IIR tasks needing GRN Closure / Release)
  const iirToGrnItems = useMemo(() => {
    return tasks
      .filter((t) => Boolean(t.iirNumber || t.iirReport))
      .filter((t) => {
        const closed = Boolean(t.iirReport?.grnClosed);
        if (viewFilter === 'pending') {
          return (t.status === 'Review' || t.status === 'Complete') && !closed;
        }
        return closed;
      })
      .filter((t) => {
        if (!term) return true;
        const d = t.details || {};
        return (
          (t.iirNumber || '').toLowerCase().includes(term) ||
          (t.iirReport?.ncrNumber || '').toLowerCase().includes(term) ||
          (t.taskCode || '').toLowerCase().includes(term) ||
          (t.title || '').toLowerCase().includes(term) ||
          (d.vendorName || '').toLowerCase().includes(term) ||
          (d.grnNumber || d.poOrGrnNumber || '').toLowerCase().includes(term)
        );
      });
  }, [tasks, viewFilter, term]);

  // Tab 3: NCR to DRN (Open NCRs pending DRN disposition -> completed DRN Issued)
  const ncrToDrnItems = useMemo(() => {
    return ncrs
      .filter((n) => {
        if (viewFilter === 'pending') return !n.grnClosed;
        return n.status === 'DRN Issued' || Boolean(n.drnNumber);
      })
      .filter((n) => {
        if (!term) return true;
        return (
          (n.ncrNumber || '').toLowerCase().includes(term) ||
          (n.drnNumber || '').toLowerCase().includes(term) ||
          (n.iirNumber || '').toLowerCase().includes(term) ||
          (n.taskCode || '').toLowerCase().includes(term) ||
          (n.title || '').toLowerCase().includes(term) ||
          (n.vendorName || '').toLowerCase().includes(term) ||
          (n.grnNumber || '').toLowerCase().includes(term)
        );
      });
  }, [ncrs, viewFilter, term]);

  // Tab 4: Pending NCR to IIR (Open NCRs to approve/rework back to accepted IIR -> completed Approved / Accepted with Deviation)
  const ncrToIirItems = useMemo(() => {
    return ncrs
      .filter((n) => {
        if (viewFilter === 'pending') return !n.grnClosed;
        return ['Approved', 'Accepted with Deviation', 'Closed'].includes(n.status);
      })
      .filter((n) => {
        if (!term) return true;
        return (
          (n.ncrNumber || '').toLowerCase().includes(term) ||
          (n.iirNumber || '').toLowerCase().includes(term) ||
          (n.taskCode || '').toLowerCase().includes(term) ||
          (n.title || '').toLowerCase().includes(term) ||
          (n.vendorName || '').toLowerCase().includes(term) ||
          (n.grnNumber || '').toLowerCase().includes(term)
        );
      });
  }, [ncrs, viewFilter, term]);

  const pendingTaskCount = tasks.filter((t) => t.status === 'Review').length;
  const pendingIirToGrnCount = tasks.filter(
    (t) =>
      Boolean(t.iirNumber || t.iirReport) &&
      (t.status === 'Review' || t.status === 'Complete') &&
      !t.iirReport?.grnClosed
  ).length;
  const pendingOpenNcrCount = ncrs.filter((n) => !n.grnClosed).length;
  const totalBadgeCount = pendingTaskCount + pendingIirToGrnCount + pendingOpenNcrCount;

  const selectedNcr = useMemo(
    () => ncrs.find((n) => n._id === selectedNcrId) || null,
    [ncrs, selectedNcrId]
  );

  function getCapaState(ncr) {
    if (!ncr) return { rootCause: '', correctiveAction: '', preventiveAction: '' };
    const draft = capaDrafts[ncr._id];
    return {
      rootCause: draft?.rootCause ?? ncr.capa?.rootCause ?? '',
      correctiveAction: draft?.correctiveAction ?? ncr.capa?.correctiveAction ?? '',
      preventiveAction: draft?.preventiveAction ?? ncr.capa?.preventiveAction ?? '',
    };
  }

  function updateCapaField(ncr, field, value) {
    if (!ncr) return;
    setNcrErrorById((prev) => ({ ...prev, [ncr._id]: '' }));
    setCapaDrafts((prev) => ({
      ...prev,
      [ncr._id]: {
        ...getCapaState(ncr),
        [field]: value,
      },
    }));
  }

  async function handleNcrAction(ncr, action) {
    if (!ncr || !onReviewNcr || busyNcrId) return;
    const capa = getCapaState(ncr);
    const hasCapa =
      Boolean(capa.rootCause.trim()) ||
      Boolean(capa.correctiveAction.trim()) ||
      Boolean(capa.preventiveAction.trim());

    if (!hasCapa) {
      setNcrErrorById((prev) => ({
        ...prev,
        [ncr._id]:
          action === 'save_capa'
            ? 'Enter Root Cause, Corrective Action, or Preventive Action to save CAPA.'
            : 'Add CAPA details before completing this NCR approval.',
      }));
      return;
    }

    setNcrErrorById((prev) => ({ ...prev, [ncr._id]: '' }));
    setBusyNcrId(ncr._id);
    try {
      await onReviewNcr(ncr._id, {
        action,
        capa,
        managerNotes: ncrNotesById[ncr._id] ?? ncr.managerNotes ?? '',
        deviationRef: deviationRefsById[ncr._id] ?? ncr.deviationRef ?? '',
      });
    } catch (err) {
      setNcrErrorById((prev) => ({ ...prev, [ncr._id]: err.message }));
    } finally {
      setBusyNcrId('');
    }
  }

  async function handleTaskDecision(task, decision) {
    if (!task || busyTaskId) return;
    setBusyTaskId(task._id);
    try {
      const notes = taskNotesById[task._id] ?? task.iirReport?.managerReviewNotes ?? '';
      if (decision === 'approve') {
        await onApproveTask?.(task, notes);
      } else if (decision === 'close_grn') {
        await onReleaseGrn?.(task, notes);
      } else {
        await onReturnTask?.(task, notes);
      }
    } finally {
      setBusyTaskId('');
    }
  }

  function renderNcrWorkflowCard(ncr, queueMode) {
    const linkedTask = ncr.taskId ? taskById.get(ncr.taskId) : null;
    const isDrnQueue = queueMode === 'ncr-drn';
    const isOpen = !ncr.grnClosed;
    const ownerName = ncr.reviewedByName || ncr.createdByName || 'QC Inspector';
    const hasCapa = Boolean(
      ncr.capa?.rootCause || ncr.capa?.correctiveAction || ncr.capa?.preventiveAction
    );
    const rejText =
      Array.isArray(ncr.rejections) && ncr.rejections.length > 0
        ? ncr.rejections.map((r) => `${r.qty ?? 0} pcs: ${r.reason}`).join(' | ')
        : ncr.remarks || 'Pending NCR disposition.';

    return (
      <article key={ncr._id} className="kb-card">
        <div className="kb-card-top">
          <div className="kb-card-tags">
            <span className={`tm-cat-pill ${isDrnQueue ? 'tm-cat-vendor' : 'tm-cat-device'}`}>
              {isDrnQueue ? 'NCR → DRN' : 'NCR → IIR'}
            </span>
            <span
              className={`kb-status-pill ${
                isOpen
                  ? 'kb-count-review'
                  : ncr.status === 'DRN Issued'
                    ? 'kb-count-todo'
                    : 'kb-count-complete'
              }`}
            >
              <span
                className={`kb-col-dot ${
                  isOpen
                    ? 'kb-dot-review'
                    : ncr.status === 'DRN Issued'
                      ? 'kb-dot-todo'
                      : 'kb-dot-complete'
                }`}
              />
              <span>{isOpen ? 'Pending Approval' : ncr.status}</span>
            </span>
          </div>
          {ncr.taskCode && <span className="kb-code-pill">{ncr.taskCode}</span>}
        </div>

        <div className={`kb-card-subcat-row tone-${isDrnQueue ? 'amber' : 'indigo'}`}>
          <span className="kb-subcat-label">
            <span className="kb-subcat-dot" aria-hidden="true" />
            <span className="kb-subcat-text">{ncr.subCategory || ncr.category}</span>
          </span>
        </div>

        <h3 className="kb-card-title" title={ncr.title}>
          {ncr.title || ncr.ncrNumber}
        </h3>

        <div className="kb-card-refs-row">
          <span className="tm-ncr-badge">{ncr.ncrNumber}</span>
          {ncr.drnNumber && <span className="tm-drn-badge">{ncr.drnNumber}</span>}
          {ncr.iirNumber && <span className="tm-iir-badge">{ncr.iirNumber}</span>}
        </div>

        <p className="kb-card-desc" title={rejText}>
          {rejText}
        </p>

        <div className="kb-details-box">
          <div className="kb-details-grid">
            <div className="kb-detail-item">
              <span className="kb-detail-label">Vendor</span>
              <span className="kb-detail-value">{ncr.vendorName || '—'}</span>
            </div>
            <div className="kb-detail-item">
              <span className="kb-detail-label">Part / GRN</span>
              <span className="kb-detail-value">
                {[ncr.partNumber, ncr.grnNumber].filter(Boolean).join(' · ') ||
                  ncr.partName ||
                  '—'}
              </span>
            </div>
            <div className="kb-detail-item">
              <span className="kb-detail-label">Accepted (IIR)</span>
              <span className="kb-detail-value">
                {ncr.acceptedQty ?? 0} / {ncr.receivedQty ?? 0} pcs
              </span>
            </div>
            <div className="kb-detail-item">
              <span className="kb-detail-label">Rejected (NCR)</span>
              <span className="kb-detail-value">{ncr.rejectedQty ?? 0} pcs</span>
            </div>
          </div>
        </div>

        <div className="kb-card-bottom">
          <div className="kb-progress-block">
            <div className="kb-progress-header">
              <span>
                Status <strong>{isOpen ? (hasCapa ? '3/4' : '2/4') : '4/4'}</strong>
              </span>
              <span>{hasCapa ? 'CAPA Saved' : 'Needs CAPA'}</span>
            </div>
            <div className="kb-progress-segments">
              {[1, 2, 3, 4].map((step) => {
                const count = isOpen ? (hasCapa ? 3 : 2) : 4;
                return (
                  <span
                    key={step}
                    className={`kb-progress-bar ${
                      step <= count
                        ? `is-filled ${isOpen ? 'stage-review' : 'stage-complete'}`
                        : ''
                    }`}
                  />
                );
              })}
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
                title={ncr.drnNumber && isDrnQueue ? 'Download DRN PDF' : 'Download NCR PDF'}
                onClick={() =>
                  ncr.drnNumber && isDrnQueue
                    ? downloadDrnPdfReport(ncr)
                    : downloadNcrPdfReport(ncr)
                }
              >
                <FileDown size={12} strokeWidth={1.85} aria-hidden="true" />
                <span>PDF</span>
              </button>

              {linkedTask && onOpenIir && (
                <button
                  type="button"
                  className="kb-advance-btn"
                  title="Open Linked IIR"
                  onClick={() => onOpenIir(linkedTask)}
                >
                  <ClipboardCheck size={12} strokeWidth={1.85} aria-hidden="true" />
                  <span>IIR</span>
                </button>
              )}

              <button
                type="button"
                className={`kb-advance-btn ${
                  isOpen && isManagerOrAdmin ? 'is-accept' : 'is-view-iir'
                }`}
                onClick={() => setSelectedNcrId(ncr._id)}
              >
                {isDrnQueue ? (
                  <FileWarning size={12} strokeWidth={1.9} aria-hidden="true" />
                ) : (
                  <ShieldCheck size={12} strokeWidth={1.9} aria-hidden="true" />
                )}
                <span>
                  {isOpen && isManagerOrAdmin
                    ? isDrnQueue
                      ? 'CAPA → DRN'
                      : 'CAPA → IIR'
                    : 'View'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <section className="panel" aria-label="QC Manager Approvals">
      <div className="panel-header ncr-header-bar">
        <div>
          <div className="iir-band-title">
            <h2>QC Manager Approvals</h2>
            {totalBadgeCount > 0 && (
              <span className="iir-balance-pill is-warn">
                {totalBadgeCount} pending
              </span>
            )}
          </div>
          <p className="panel-subtitle">
            Approve inspection tasks, release IIR to GRN, convert NCR to DRN, and clear pending NCRs back to IIR.
          </p>
        </div>

        <div className="kb-header-right">
          {loading && <SyncStatusBadge label="Syncing approvals..." />}

          <div className="kb-search-box">
            <span className="kb-search-icon" aria-hidden="true">
              <Search size={15} strokeWidth={1.75} />
            </span>
            <input
              type="search"
              autoComplete="off"
              aria-label="Search approvals"
              placeholder="Search task, IIR, NCR, DRN, GRN..."
              value={search}
              disabled={loading}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="approvals-toolbar">
        <div className="approvals-tabs" role="tablist" aria-label="Approval queues">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'task'}
            className={`approvals-tab ${activeTab === 'task' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('task')}
          >
            <span>1. Task</span>
            <span className="ncr-filter-count">{pendingTaskCount}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'iir-grn'}
            className={`approvals-tab ${activeTab === 'iir-grn' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('iir-grn')}
          >
            <span>2. IIR to GRN</span>
            <span className="ncr-filter-count">{pendingIirToGrnCount}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ncr-drn'}
            className={`approvals-tab ${activeTab === 'ncr-drn' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('ncr-drn')}
          >
            <span>3. NCR to DRN</span>
            <span className="ncr-filter-count">{pendingOpenNcrCount}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ncr-iir'}
            className={`approvals-tab ${activeTab === 'ncr-iir' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('ncr-iir')}
          >
            <span>4. Pending NCR to IIR</span>
            <span className="ncr-filter-count">{pendingOpenNcrCount}</span>
          </button>
        </div>

        <div className="ncr-filter-row" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={`ncr-filter-tab ${viewFilter === 'pending' ? 'is-active' : ''}`}
            onClick={() => setViewFilter('pending')}
          >
            Pending
          </button>
          <button
            type="button"
            className={`ncr-filter-tab ${viewFilter === 'completed' ? 'is-active' : ''}`}
            onClick={() => setViewFilter('completed')}
          >
            Approved / Closed
          </button>
        </div>
      </div>

      {/* 1. Task Approvals */}
      {activeTab === 'task' &&
        (loading ? (
          <TasksSkeletonGrid count={6} label="Loading task approvals" />
        ) : taskApprovals.length === 0 ? (
          <div className="empty-state">
            <span>
              {viewFilter === 'pending'
                ? 'No tasks awaiting QC Manager approval right now.'
                : 'No approved tasks match your search.'}
            </span>
          </div>
        ) : (
          <div className="kb-cards-grid section-transition">
            {taskApprovals.map((task) => {
              const rpt = task.iirReport || {};
              const d = task.details || {};
              const received = Number(d.receivedQty || d.sampleQty || rpt.receivedQty || 0);
              const accepted = Number(rpt.acceptedQty || 0);
              const rejected = Number(rpt.rejectedQty || 0);
              const inspectorName =
                rpt.inspectorCompletedByName ||
                rpt.submittedForReviewByName ||
                task.assignedTo ||
                'QC Inspector';
              const isPending = task.status === 'Review';
              const isBusy = busyTaskId === task._id;

              return (
                <article key={task._id} className="kb-card">
                  <div className="kb-card-top">
                    <div className="kb-card-tags">
                      <span className="tm-cat-pill tm-cat-inward">Task</span>
                      <span
                        className={`kb-status-pill ${
                          isPending ? 'kb-count-review' : 'kb-count-complete'
                        }`}
                      >
                        <span
                          className={`kb-col-dot ${
                            isPending ? 'kb-dot-review' : 'kb-dot-complete'
                          }`}
                        />
                        <span>{isPending ? 'Awaiting Approval' : 'Approved'}</span>
                      </span>
                    </div>
                    {task.taskCode && <span className="kb-code-pill">{task.taskCode}</span>}
                  </div>

                  <div className="kb-card-subcat-row tone-cyan">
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
                    {rpt.ncrNumber && <span className="tm-ncr-badge">{rpt.ncrNumber}</span>}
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
                        <span className="kb-detail-label">GRN / Part</span>
                        <span className="kb-detail-value">
                          {[d.grnNumber || d.poOrGrnNumber, d.partNumber || d.deviceModel]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </span>
                      </div>
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">Accepted (IIR)</span>
                        <span className="kb-detail-value">
                          {accepted} / {received || rpt.sampledQty || 0} pcs
                        </span>
                      </div>
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">Rejected</span>
                        <span className="kb-detail-value">{rejected} pcs</span>
                      </div>
                    </div>
                  </div>

                  {isPending && isManagerOrAdmin && (
                    <div className="approvals-note-row">
                      <input
                        type="text"
                        autoComplete="off"
                        aria-label={`Approval comment for ${task.taskCode}`}
                        placeholder="Optional QC Manager approval comment..."
                        value={taskNotesById[task._id] ?? rpt.managerReviewNotes ?? ''}
                        disabled={isBusy}
                        onChange={(e) =>
                          setTaskNotesById((prev) => ({ ...prev, [task._id]: e.target.value }))
                        }
                      />
                    </div>
                  )}

                  <div className="kb-card-bottom">
                    <div className="kb-card-footer">
                      <div className="kb-assignee" title={inspectorName}>
                        <span className="kb-assignee-avatar">{getInitials(inspectorName)}</span>
                        <span className="kb-assignee-name">{inspectorName}</span>
                      </div>

                      <div className="kb-footer-right">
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

                        {onOpenIir && (
                          <button
                            type="button"
                            className="kb-advance-btn"
                            title="Open full IIR workspace"
                            onClick={() => onOpenIir(task)}
                          >
                            <ClipboardCheck size={12} strokeWidth={1.85} aria-hidden="true" />
                            <span>IIR</span>
                          </button>
                        )}

                        {isPending && isManagerOrAdmin && (
                          <>
                            <button
                              type="button"
                              className="kb-advance-btn"
                              disabled={isBusy}
                              title="Return to inspector for revision"
                              onClick={() => handleTaskDecision(task, 'return')}
                            >
                              <RotateCcw size={12} strokeWidth={1.85} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="kb-advance-btn is-accept"
                              disabled={isBusy}
                              onClick={() => handleTaskDecision(task, 'approve')}
                            >
                              <CheckCircle2 size={12} strokeWidth={2} aria-hidden="true" />
                              <span>{isBusy ? 'Saving...' : 'Approve'}</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ))}

      {/* 2. IIR to GRN Approvals */}
      {activeTab === 'iir-grn' &&
        (loading ? (
          <TasksSkeletonGrid count={6} label="Loading IIR to GRN approvals" />
        ) : iirToGrnItems.length === 0 ? (
          <div className="empty-state">
            <span>
              {viewFilter === 'pending'
                ? 'No IIR reports awaiting GRN release / closure.'
                : 'No released GRN records match your search.'}
            </span>
          </div>
        ) : (
          <div className="kb-cards-grid section-transition">
            {iirToGrnItems.map((task) => {
              const d = task.details || {};
              const rpt = task.iirReport || {};
              const linkedNcr = ncrByTaskId.get(task._id);
              const hasOpenNcr = Boolean(linkedNcr && !linkedNcr.grnClosed);
              const grnClosed = Boolean(rpt.grnClosed);
              const received = Number(d.receivedQty || d.sampleQty || rpt.receivedQty || 0);
              const accepted = Number(rpt.acceptedQty || 0);
              const rejected = Number(rpt.rejectedQty || 0);
              const ownerName = rpt.reviewedByName || rpt.inspectorCompletedByName || task.assignedTo || 'QC Inspector';
              const isBusy = busyTaskId === task._id;

              return (
                <article key={task._id} className="kb-card">
                  <div className="kb-card-top">
                    <div className="kb-card-tags">
                      <span className="tm-cat-pill tm-cat-device">IIR → GRN</span>
                      <span
                        className={`kb-status-pill ${
                          grnClosed ? 'kb-count-complete' : 'kb-count-review'
                        }`}
                      >
                        <span
                          className={`kb-col-dot ${
                            grnClosed ? 'kb-dot-complete' : 'kb-dot-review'
                          }`}
                        />
                        <span>{grnClosed ? 'GRN Closed' : 'Awaiting GRN Closure'}</span>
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
                        <span className="kb-detail-label">Part / GRN</span>
                        <span className="kb-detail-value">
                          {[d.partNumber || d.deviceModel, d.grnNumber || d.poOrGrnNumber]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </span>
                      </div>
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">Accepted (IIR)</span>
                        <span className="kb-detail-value">
                          {accepted} / {received} pcs
                        </span>
                      </div>
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">Rejected</span>
                        <span className="kb-detail-value">{rejected} pcs</span>
                      </div>
                    </div>
                  </div>

                  <div className="kb-card-bottom">
                    <div className="kb-progress-block">
                      <div className="kb-progress-header">
                        <span>
                          GRN Closure <strong>{grnClosed ? '4/4' : hasOpenNcr ? '2/4' : '3/4'}</strong>
                        </span>
                        <span>
                          {grnClosed
                            ? 'GRN Closed'
                            : hasOpenNcr
                              ? 'Open NCR Pending'
                              : 'Ready to Release GRN'}
                        </span>
                      </div>
                      <div className="kb-progress-segments">
                        {[1, 2, 3, 4].map((step) => {
                          const target = grnClosed ? 4 : hasOpenNcr ? 2 : 3;
                          return (
                            <span
                              key={step}
                              className={`kb-progress-bar ${
                                step <= target
                                  ? `is-filled ${grnClosed ? 'stage-complete' : 'stage-review'}`
                                  : ''
                              }`}
                            />
                          );
                        })}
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
                          title="Download IIR PDF"
                          onClick={() => downloadIirPdfReport(task)}
                        >
                          <FileDown size={12} strokeWidth={1.85} aria-hidden="true" />
                          <span>PDF</span>
                        </button>

                        {!grnClosed && isManagerOrAdmin && (
                          hasOpenNcr ? (
                            <button
                              type="button"
                              className="kb-advance-btn is-accept"
                              onClick={() => setSelectedNcrId(linkedNcr._id)}
                            >
                              <ShieldCheck size={12} strokeWidth={1.9} aria-hidden="true" />
                              <span>Resolve NCR</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="kb-advance-btn is-accept"
                              disabled={isBusy}
                              onClick={() => handleTaskDecision(task, 'close_grn')}
                            >
                              <ArrowRight size={12} strokeWidth={2} aria-hidden="true" />
                              <span>{isBusy ? 'Closing...' : 'Approve IIR → GRN'}</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ))}

      {/* 3. NCR to DRN */}
      {activeTab === 'ncr-drn' &&
        (loading ? (
          <TasksSkeletonGrid count={6} label="Loading NCR to DRN approvals" />
        ) : ncrToDrnItems.length === 0 ? (
          <div className="empty-state">
            <span>
              {viewFilter === 'pending'
                ? 'No open NCR records pending DRN conversion.'
                : 'No issued DRNs match your search.'}
            </span>
          </div>
        ) : (
          <div className="kb-cards-grid section-transition">
            {ncrToDrnItems.map((ncr) => renderNcrWorkflowCard(ncr, 'ncr-drn'))}
          </div>
        ))}

      {/* 4. Pending NCR to IIR */}
      {activeTab === 'ncr-iir' &&
        (loading ? (
          <TasksSkeletonGrid count={6} label="Loading Pending NCR to IIR approvals" />
        ) : ncrToIirItems.length === 0 ? (
          <div className="empty-state">
            <span>
              {viewFilter === 'pending'
                ? 'No pending NCR records waiting to be approved back to IIR.'
                : 'No NCR-to-IIR approvals match your search.'}
            </span>
          </div>
        ) : (
          <div className="kb-cards-grid section-transition">
            {ncrToIirItems.map((ncr) => renderNcrWorkflowCard(ncr, 'ncr-iir'))}
          </div>
        ))}

      <QualityRecordDetailModal
        mode="ncr"
        record={selectedNcr}
        isManagerOrAdmin={isManagerOrAdmin}
        capa={getCapaState(selectedNcr)}
        deviationRef={
          selectedNcr ? deviationRefsById[selectedNcr._id] ?? selectedNcr.deviationRef ?? '' : ''
        }
        managerNotes={
          selectedNcr ? ncrNotesById[selectedNcr._id] ?? selectedNcr.managerNotes ?? '' : ''
        }
        error={selectedNcr ? ncrErrorById[selectedNcr._id] || '' : ''}
        busy={Boolean(selectedNcr && busyNcrId === selectedNcr._id)}
        onClose={() => setSelectedNcrId('')}
        onChangeCapa={(field, value) => updateCapaField(selectedNcr, field, value)}
        onChangeDeviationRef={(value) => {
          if (!selectedNcr) return;
          setDeviationRefsById((prev) => ({ ...prev, [selectedNcr._id]: value }));
        }}
        onChangeManagerNotes={(value) => {
          if (!selectedNcr) return;
          setNcrNotesById((prev) => ({ ...prev, [selectedNcr._id]: value }));
        }}
        onNcrAction={(action) => handleNcrAction(selectedNcr, action)}
        onDownloadPrimaryPdf={downloadNcrPdfReport}
        onDownloadDrnPdf={downloadDrnPdfReport}
        onOpenLinkedIir={(taskId) => {
          const matched = tasks.find((t) => t._id === taskId);
          if (matched && onOpenIir) onOpenIir(matched);
        }}
        onSwitchRegister={selectedNcr?.drnNumber ? onOpenDrns : onOpenNcrs}
      />
    </section>
  );
}
