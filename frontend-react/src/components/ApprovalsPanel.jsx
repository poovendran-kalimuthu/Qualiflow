import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileDown,
  FileWarning,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { QualityRecordDetailModal } from './QualityRecordCard.jsx';
import { TaskTimelineModal } from './TaskTimelineOverview.jsx';
import {
  downloadDrnPdfReport,
  downloadIirPdfReport,
  downloadNcrPdfReport,
} from '../utils/iirPdfReport.js';
import {
  addCapaDraftRow,
  getCapaDraftRows,
  getConditionalQtyInput,
  getSavedCapaActivities,
  removeCapaDraftRow,
  serializeCapaPayload,
  updateCapaDraftRow,
  validateConditionalQty,
} from '../utils/capaHelpers.js';
import { isTaskAssigner } from '../utils/taskAccess.js';

function isDrnRecord(ncr) {
  return Boolean(ncr?.drnNumber) || ncr?.status === 'DRN Issued';
}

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
  const [activeTab, setActiveTab] = useState('task'); // 'task' | 'grn' | 'iir' | 'ncr' | 'drn'
  const [viewFilter, setViewFilter] = useState('pending'); // 'pending' | 'completed'
  const [search, setSearch] = useState('');
  const [taskNotesById, setTaskNotesById] = useState({});
  const [busyTaskId, setBusyTaskId] = useState('');
  const [timelineTaskId, setTimelineTaskId] = useState('');

  // Shared modal state for CAPA & NCR dispositions
  const [selectedNcrId, setSelectedNcrId] = useState('');
  const [capaDrafts, setCapaDrafts] = useState({});
  const [ncrNotesById, setNcrNotesById] = useState({});
  const [deviationRefsById, setDeviationRefsById] = useState({});
  const [conditionalQtyById, setConditionalQtyById] = useState({});
  const [ncrErrorById, setNcrErrorById] = useState({});
  const [busyNcrId, setBusyNcrId] = useState('');

  const isManagerOrAdmin = Boolean(
    currentUser?.permissions?.approvals?.approve ??
      ['QC Manager', 'Administration'].includes(currentUser?.role)
  );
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

  const splitBatchById = useMemo(() => {
    const map = new Map();
    for (const t of tasks) {
      const batchId = String(t.splitGroup?.batchId || '').trim();
      const total = Number(t.splitGroup?.total || 0);
      if (!batchId || total <= 1) continue;
      const entry = map.get(batchId) || {
        batchId,
        total,
        completed: 0,
        pendingCodes: [],
        openNcrCodes: [],
        allReady: false,
      };
      if (t.status === 'Complete') {
        entry.completed += 1;
      } else {
        entry.pendingCodes.push(t.taskCode);
      }
      const linked = ncrByTaskId.get(t._id);
      if (
        linked &&
        ['Review', 'Pending Approval'].includes(linked.status) &&
        !linked.grnClosed
      ) {
        entry.openNcrCodes.push(linked.ncrNumber);
      }
      entry.total = Math.max(entry.total, entry.completed + entry.pendingCodes.length);
      map.set(batchId, entry);
    }
    for (const entry of map.values()) {
      entry.allReady = entry.pendingCodes.length === 0 && entry.openNcrCodes.length === 0;
    }
    return map;
  }, [tasks, ncrByTaskId]);

  const currentUserEmail = String(currentUser?.email || '').trim().toLowerCase();
  const isOwnCreatedTask = (task) =>
    isTaskAssigner(task, currentUser) ||
    Boolean(currentUserEmail && String(task?.createdBy || '').trim().toLowerCase() === currentUserEmail);

  const matchesTaskSearch = (t) => {
    if (!term) return true;
    const d = t.details || {};
    return (
      (t.taskCode || '').toLowerCase().includes(term) ||
      (t.iirNumber || '').toLowerCase().includes(term) ||
      (t.iirReport?.ncrNumber || '').toLowerCase().includes(term) ||
      (t.title || '').toLowerCase().includes(term) ||
      (t.assignedTo || '').toLowerCase().includes(term) ||
      (d.vendorName || d.supplierName || '').toLowerCase().includes(term) ||
      (d.grnNumber || d.poOrGrnNumber || '').toLowerCase().includes(term)
    );
  };

  const matchesNcrSearch = (n) => {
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
  };

  const isPendingTaskApproval = (task) =>
    Boolean(task?.requiresTaskApproval) ||
    Boolean(!task?.iirNumber && !task?.iirReport && task?.status === 'Review');

  const isSelfAssignedTask = (task) => {
    const creator = String(task?.createdBy || task?.assignedBy || '').trim().toLowerCase();
    if (!creator) return false;
    if (String(task?.assignedToEmail || '').trim().toLowerCase() === creator) return true;
    return Array.isArray(task?.assignedInspectors)
      ? task.assignedInspectors.some(
          (a) => String(a?.email || '').trim().toLowerCase() === creator
        )
      : false;
  };

  // 1. Task: Tasks created by Inspectors/Engineers or self-assigned tasks needing Task Approval
  const taskApprovalItems = useMemo(() => {
    return tasks
      .filter((t) => {
        if (viewFilter === 'pending') {
          return isPendingTaskApproval(t);
        }
        return (
          Boolean(t.taskApprovedAt) ||
          Boolean(!t.iirNumber && !t.iirReport && t.status === 'Complete')
        );
      })
      .filter(matchesTaskSearch);
  }, [tasks, viewFilter, term]);

  const isGrnReadyTask = (t) => {
    if (!t.iirNumber && !t.iirReport) return false;
    if (t.iirReport?.grnClosed) return false;
    if (t.status !== 'Complete') return false;
    const linked = ncrByTaskId.get(t._id);
    const hasOpenNcr = Boolean(
      linked &&
        ['Review', 'Pending Approval'].includes(linked.status) &&
        !linked.grnClosed
    );
    return !hasOpenNcr;
  };

  // 2. GRN Approvals: Approved IIRs with no open NCR (or NCR cleared/approved) needing GRN closure
  const grnApprovalItems = useMemo(() => {
    return tasks
      .filter((t) => Boolean(t.iirNumber || t.iirReport))
      .filter((t) => {
        if (viewFilter === 'pending') {
          return isGrnReadyTask(t);
        }
        return Boolean(t.iirReport?.grnClosed);
      })
      .filter(matchesTaskSearch);
  }, [tasks, ncrByTaskId, viewFilter, term]);

  // 3. IIR Approvals: Inspector-completed IIRs awaiting QC Manager verification & approval (Accepted Qty only)
  const iirApprovalItems = useMemo(() => {
    return tasks
      .filter((t) => Boolean(t.iirNumber || t.iirReport))
      .filter((t) => {
        if (viewFilter === 'pending') {
          return t.status === 'Review';
        }
        return t.status === 'Complete';
      })
      .filter(matchesTaskSearch);
  }, [tasks, viewFilter, term]);

  // 4. NCR Approvals: Non-DRN NCR records needing CAPA / approval / disposition
  const ncrApprovalItems = useMemo(() => {
    return ncrs
      .filter((n) => !isDrnRecord(n))
      .filter((n) => {
        if (viewFilter === 'pending') {
          return !n.grnClosed;
        }
        return Boolean(n.grnClosed);
      })
      .filter(matchesNcrSearch)
      .sort((a, b) => {
        const rank = (s) => (s === 'Pending Approval' ? 0 : s === 'Review' ? 1 : 2);
        return rank(a.status) - rank(b.status);
      });
  }, [ncrs, viewFilter, term]);

  // 5. DRN Approvals: Registered DRNs needing final GRN approval
  const drnApprovalItems = useMemo(() => {
    return ncrs
      .filter((n) => isDrnRecord(n))
      .filter((n) => {
        if (viewFilter === 'pending') {
          return !n.grnClosed;
        }
        return Boolean(n.grnClosed);
      })
      .filter(matchesNcrSearch);
  }, [ncrs, viewFilter, term]);

  const pendingTaskCount = tasks.filter(isPendingTaskApproval).length;
  const pendingGrnCount = tasks.filter(isGrnReadyTask).length;
  const pendingIirCount = tasks.filter(
    (t) => Boolean(t.iirNumber || t.iirReport) && t.status === 'Review'
  ).length;
  const pendingNcrCount = ncrs.filter((n) => !isDrnRecord(n) && !n.grnClosed).length;
  const pendingDrnCount = ncrs.filter((n) => isDrnRecord(n) && !n.grnClosed).length;
  const totalBadgeCount =
    pendingTaskCount + pendingGrnCount + pendingIirCount + pendingNcrCount + pendingDrnCount;

  const selectedNcr = useMemo(
    () => ncrs.find((n) => n._id === selectedNcrId) || null,
    [ncrs, selectedNcrId]
  );

  const timelineTask = useMemo(
    () => tasks.find((t) => t._id === timelineTaskId) || null,
    [tasks, timelineTaskId]
  );

  function updateCapaField(ncr, rowIdx, field, value) {
    if (!ncr) return;
    setNcrErrorById((prev) => ({ ...prev, [ncr._id]: '' }));
    setCapaDrafts((prev) => updateCapaDraftRow(prev, ncr, rowIdx, field, value));
  }

  function addCapaRow(ncr) {
    if (!ncr) return;
    setNcrErrorById((prev) => ({ ...prev, [ncr._id]: '' }));
    setCapaDrafts((prev) => addCapaDraftRow(prev, ncr));
  }

  function removeCapaRow(ncr, rowIdx) {
    if (!ncr) return;
    setNcrErrorById((prev) => ({ ...prev, [ncr._id]: '' }));
    setCapaDrafts((prev) => removeCapaDraftRow(prev, ncr, rowIdx));
  }

  async function handleNcrAction(ncr, action) {
    if (!ncr || !onReviewNcr || busyNcrId) return;
    const rawRows = getCapaDraftRows(ncr, capaDrafts);
    const capaActivities = serializeCapaPayload(rawRows);

    if (
      !['close_grn', 'return_to_engineer', 'approve_ncr'].includes(action) &&
      capaActivities.length === 0
    ) {
      setNcrErrorById((prev) => ({
        ...prev,
        [ncr._id]:
          action === 'save_capa'
            ? 'Enter Root Cause, Corrective Action, or Preventive Action to save CAPA.'
            : 'Add CAPA details before completing this NCR disposition.',
      }));
      return;
    }

    let conditionalQtyPayload;
    if (action === 'conditionally_approved') {
      const check = validateConditionalQty(ncr, conditionalQtyById);
      if (check.error) {
        setNcrErrorById((prev) => ({ ...prev, [ncr._id]: check.error }));
        return;
      }
      conditionalQtyPayload = check.qty;
    }

    setNcrErrorById((prev) => ({ ...prev, [ncr._id]: '' }));
    setBusyNcrId(ncr._id);
    try {
      await onReviewNcr(ncr._id, {
        action,
        capaActivities,
        capa: capaActivities[0],
        ...(conditionalQtyPayload !== undefined
          ? { conditionalQty: conditionalQtyPayload }
          : {}),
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
    const splitBatchId = String(linkedTask?.splitGroup?.batchId || '').trim();
    const splitStats =
      splitBatchId && linkedTask?.splitGroup?.total > 1
        ? splitBatchById.get(splitBatchId) || null
        : null;
    const splitBlocked = Boolean(splitStats && !splitStats.allReady);
    const isDrnQueue = queueMode === 'drn';
    const isOpen = !ncr.grnClosed;
    const ownerName = ncr.reviewedByName || ncr.createdByName || 'QC Inspector';
    const savedCapaList = getSavedCapaActivities(ncr);
    const hasCapa = savedCapaList.length > 0;
    const rejText =
      Array.isArray(ncr.rejections) && ncr.rejections.length > 0
        ? ncr.rejections
            .map((r) =>
              r.observedMeasurement
                ? `${r.qty ?? 0} pcs: ${r.reason} (Obs: ${r.observedMeasurement})`
                : `${r.qty ?? 0} pcs: ${r.reason}`
            )
            .join(' | ')
        : ncr.remarks || 'Pending NCR disposition.';

    return (
      <article key={ncr._id} className="kb-card">
        <div className="kb-card-top">
          <div className="kb-card-tags">
            <span className={`tm-cat-pill ${isDrnQueue ? 'tm-cat-vendor' : 'tm-cat-device'}`}>
              {isDrnQueue ? 'DRN Approval' : 'NCR Approval'}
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
              <span>
                {isOpen
                  ? ncr.status === 'DRN Issued'
                    ? 'DRN · Pending Approval'
                    : ncr.status === 'Pending Approval'
                      ? `Pending NCR Approval${ncr.proposedDisposition ? ` · ${ncr.proposedDisposition}` : ''}`
                      : ncr.status === 'Approved'
                        ? 'IIR · Pending Approval'
                        : 'Pending CAPA (Engineer)'
                  : ncr.status}
              </span>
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

              {isOpen && ncr.status === 'Pending Approval' && isManagerOrAdmin && (
                <>
                  <button
                    type="button"
                    className="kb-advance-btn"
                    disabled={busyNcrId === ncr._id}
                    title="Return NCR back to QC Engineer"
                    onClick={() => handleNcrAction(ncr, 'return_to_engineer')}
                  >
                    <RotateCcw size={12} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="kb-advance-btn is-accept"
                    disabled={busyNcrId === ncr._id}
                    title={`Approve NCR (${ncr.proposedDisposition || 'Proceed'})`}
                    onClick={() => handleNcrAction(ncr, 'approve_ncr')}
                  >
                    <CheckCircle2 size={12} strokeWidth={2} aria-hidden="true" />
                    <span>{busyNcrId === ncr._id ? 'Approving...' : 'Approve NCR'}</span>
                  </button>
                </>
              )}

              {isOpen &&
                !['Review', 'Pending Approval'].includes(ncr.status) &&
                isManagerOrAdmin && (
                <button
                  type="button"
                  className="kb-advance-btn is-accept"
                  disabled={busyNcrId === ncr._id || splitBlocked}
                  title={
                    splitBlocked
                      ? `Complete all split tasks (${splitStats.completed}/${splitStats.total}) before closing GRN`
                      : 'Approve and close linked GRN'
                  }
                  onClick={() => handleNcrAction(ncr, 'close_grn')}
                >
                  <CheckCircle2 size={12} strokeWidth={2} aria-hidden="true" />
                  <span>
                    {busyNcrId === ncr._id
                      ? 'Closing...'
                      : splitBlocked
                        ? `Waiting Split (${splitStats.completed}/${splitStats.total})`
                        : 'Approve GRN'}
                  </span>
                </button>
              )}

              <button
                type="button"
                className={`kb-advance-btn ${
                  isOpen && isManagerOrAdmin && ncr.status === 'Review'
                    ? 'is-accept'
                    : 'is-view-iir'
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
                    ? ncr.status === 'Review'
                      ? 'CAPA & Review'
                      : 'Details'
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
            Manage tasks created by you, GRN releases, IIR reviews, NCR dispositions, and DRN approvals.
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
              placeholder="Search task, GRN, IIR, NCR, DRN..."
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
            aria-selected={activeTab === 'grn'}
            className={`approvals-tab ${activeTab === 'grn' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('grn')}
          >
            <span>2. GRN Approvals</span>
            <span className="ncr-filter-count">{pendingGrnCount}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'iir'}
            className={`approvals-tab ${activeTab === 'iir' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('iir')}
          >
            <span>3. IIR Approvals</span>
            <span className="ncr-filter-count">{pendingIirCount}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ncr'}
            className={`approvals-tab ${activeTab === 'ncr' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('ncr')}
          >
            <span>4. NCR Approvals</span>
            <span className="ncr-filter-count">{pendingNcrCount}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'drn'}
            className={`approvals-tab ${activeTab === 'drn' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('drn')}
          >
            <span>5. DRN Approvals</span>
            <span className="ncr-filter-count">{pendingDrnCount}</span>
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

      {/* 1. Task & 3. IIR Approvals */}
      {(activeTab === 'task' || activeTab === 'iir') &&
        (() => {
          const isIirTab = activeTab === 'iir';
          const list = isIirTab ? iirApprovalItems : taskApprovalItems;
          if (loading) {
            return (
              <TasksSkeletonGrid
                count={6}
                label={isIirTab ? 'Loading IIR approvals' : 'Loading task approvals'}
              />
            );
          }
          if (list.length === 0) {
            return (
              <div className="empty-state">
                <span>
                  {isIirTab
                    ? viewFilter === 'pending'
                      ? 'No IIR reports awaiting approval right now.'
                      : 'No approved IIR reports match your search.'
                    : viewFilter === 'pending'
                      ? 'No Inspector/Engineer-created or self-assigned tasks awaiting approval right now.'
                      : 'No approved tasks match your search.'}
                </span>
              </div>
            );
          }

          return (
            <div className="kb-cards-grid section-transition">
              {list.map((task) => {
                const rpt = task.iirReport || {};
                const d = task.details || {};
                const linkedNcr = ncrByTaskId.get(task._id);
                const received = Number(d.receivedQty || d.sampleQty || rpt.receivedQty || 0);
                const accepted = Number(rpt.acceptedQty || 0);
                const rejected = Number(rpt.rejectedQty || 0);
                const inspectorName =
                  rpt.inspectorCompletedByName ||
                  rpt.submittedForReviewByName ||
                  task.assignedTo ||
                  'QC Inspector';
                const ownTask = isOwnCreatedTask(task);
                const selfAssigned = isSelfAssignedTask(task);
                const awaitingTaskApproval = Boolean(task.requiresTaskApproval);
                const isReview = task.status === 'Review';
                const isComplete = task.status === 'Complete';
                const showTaskApprovalBar = !isIirTab
                  ? awaitingTaskApproval || isReview
                  : isReview;
                const isBusy = busyTaskId === task._id;
                const statusLabel = !isIirTab
                  ? task.taskApprovedAt && !awaitingTaskApproval
                    ? 'Task Approved'
                    : awaitingTaskApproval
                      ? 'Pending Task Approval'
                      : isComplete
                        ? 'Approved'
                        : isReview
                          ? 'Awaiting Approval'
                          : task.status || 'To Do'
                  : isComplete
                    ? 'IIR Approved'
                    : isReview
                      ? `Accepted Qty: ${accepted} pcs`
                      : task.status || 'To Do';

                return (
                  <article key={task._id} className="kb-card">
                    <div className="kb-card-top">
                      <div className="kb-card-tags">
                        <span
                          className={`tm-cat-pill ${isIirTab ? 'tm-cat-device' : 'tm-cat-inward'}`}
                        >
                          {isIirTab ? 'IIR' : 'Task'}
                        </span>
                        <span
                          className={`kb-status-pill ${
                            isComplete || (!isIirTab && task.taskApprovedAt && !awaitingTaskApproval)
                              ? 'kb-count-complete'
                              : isReview || awaitingTaskApproval
                                ? 'kb-count-review'
                                : 'kb-count-todo'
                          }`}
                        >
                          <span
                            className={`kb-col-dot ${
                              isComplete || (!isIirTab && task.taskApprovedAt && !awaitingTaskApproval)
                                ? 'kb-dot-complete'
                                : isReview || awaitingTaskApproval
                                  ? 'kb-dot-review'
                                  : 'kb-dot-todo'
                            }`}
                          />
                          <span>{statusLabel}</span>
                        </span>
                        {!isIirTab &&
                          (['QC Inspector', 'QC Engineer', 'QC Engineer Vendor Line'].includes(
                            task.createdByRole
                          ) ? (
                            <span className="tm-split-badge">By {task.createdByRole}</span>
                          ) : selfAssigned ? (
                            <span className="tm-split-badge">Self-Assigned</span>
                          ) : ownTask ? (
                            <span className="tm-split-badge">Created by You</span>
                          ) : null)}
                        {isIirTab && isReview && (
                          <span className="tm-split-badge" title="IIR approval applies to Accepted Qty only; rejected qty stays in NCR">
                            Accepted Qty Only
                          </span>
                        )}
                      </div>
                      {task.taskCode && <span className="kb-code-pill">{task.taskCode}</span>}
                    </div>

                    <div className={`kb-card-subcat-row tone-${isIirTab ? 'indigo' : 'cyan'}`}>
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
                          <span className="kb-detail-label">Part / Model</span>
                          <span className="kb-detail-value">
                            {d.deviceModel ||
                              [d.partName || d.assemblyName, d.partNumber]
                                .filter(Boolean)
                                .join(' · ') ||
                              d.grnNumber ||
                              '—'}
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

                    {showTaskApprovalBar && isManagerOrAdmin && (
                      <div className="approvals-note-row">
                        <input
                          type="text"
                          autoComplete="off"
                          aria-label={`Approval comment for ${task.taskCode}`}
                          placeholder="Optional QC Manager approval comment..."
                          value={
                            taskNotesById[task._id] ??
                            (awaitingTaskApproval ? task.taskApprovalNotes : rpt.managerReviewNotes) ??
                            ''
                          }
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

                          {onOpenIir && (
                            <button
                              type="button"
                              className="kb-advance-btn"
                              title={isIirTab ? 'Verify IIR inspection details & measurements' : 'Open Task / IIR workspace'}
                              onClick={() => onOpenIir(task)}
                            >
                              <ClipboardCheck size={12} strokeWidth={1.85} aria-hidden="true" />
                              <span>{isIirTab ? 'Verify IIR' : task.iirNumber ? 'IIR' : 'Open'}</span>
                            </button>
                          )}

                          {showTaskApprovalBar && isManagerOrAdmin && (
                            !isIirTab && awaitingTaskApproval && !isReview ? (
                              <button
                                type="button"
                                className="kb-advance-btn is-accept"
                                disabled={isBusy}
                                onClick={() => handleTaskDecision(task, 'approve')}
                              >
                                <CheckCircle2 size={12} strokeWidth={2} aria-hidden="true" />
                                <span>{isBusy ? 'Approving...' : 'Approve Task'}</span>
                              </button>
                            ) : (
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
                                  title={
                                    isIirTab
                                      ? `Approve IIR for ${accepted} accepted pcs only`
                                      : 'Approve task'
                                  }
                                  onClick={() => handleTaskDecision(task, 'approve')}
                                >
                                  <CheckCircle2 size={12} strokeWidth={2} aria-hidden="true" />
                                  <span>
                                    {isBusy
                                      ? 'Approving...'
                                      : isIirTab
                                        ? 'Approve IIR'
                                        : 'Approve'}
                                  </span>
                                </button>
                              </>
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          );
        })()}

      {/* 2. GRN Approvals */}
      {activeTab === 'grn' &&
        (loading ? (
          <TasksSkeletonGrid count={6} label="Loading GRN approvals" />
        ) : grnApprovalItems.length === 0 ? (
          <div className="empty-state">
            <span>
              {viewFilter === 'pending'
                ? 'No inspection records awaiting GRN approval / closure.'
                : 'No closed GRN records match your search.'}
            </span>
          </div>
        ) : (
          <div className="kb-cards-grid section-transition">
            {grnApprovalItems.map((task) => {
              const d = task.details || {};
              const rpt = task.iirReport || {};
              const linkedNcr = ncrByTaskId.get(task._id);
              const hasOpenNcr = Boolean(
                linkedNcr &&
                  ['Review', 'Pending Approval'].includes(linkedNcr.status) &&
                  !linkedNcr.grnClosed
              );
              const splitBatchId = String(task.splitGroup?.batchId || '').trim();
              const splitStats =
                splitBatchId && task.splitGroup?.total > 1
                  ? splitBatchById.get(splitBatchId) || null
                  : null;
              const splitBlocked = Boolean(splitStats && !splitStats.allReady);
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
                      <span className="tm-cat-pill tm-cat-device">GRN Approval</span>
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
                              : splitBlocked
                                ? splitStats.pendingCodes.length === 0 &&
                                  splitStats.openNcrCodes.length > 0
                                  ? `Split NCR Pending (${splitStats.openNcrCodes.join(', ')})`
                                  : `Split Batch ${splitStats.completed}/${splitStats.total} Complete`
                                : linkedNcr?.status === 'DRN Issued'
                                  ? 'DRN Registered · Ready for GRN'
                                  : linkedNcr?.status === 'Approved'
                                    ? 'Moved to IIR · Ready for GRN'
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
                          title="View task overview and activity timeline"
                          onClick={() => setTimelineTaskId(task._id)}
                        >
                          <Clock size={12} strokeWidth={1.85} aria-hidden="true" />
                          <span>Timeline</span>
                        </button>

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
                          ) : splitBlocked ? (
                            <button
                              type="button"
                              className="kb-advance-btn"
                              disabled
                              title={`Complete all split tasks before closing GRN (pending: ${[
                                ...splitStats.pendingCodes,
                                ...splitStats.openNcrCodes,
                              ].join(', ')})`}
                            >
                              <Clock size={12} strokeWidth={1.9} aria-hidden="true" />
                              <span>Waiting Split ({splitStats.completed}/{splitStats.total})</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="kb-advance-btn is-accept"
                              disabled={isBusy}
                              onClick={() => handleTaskDecision(task, 'close_grn')}
                            >
                              <ArrowRight size={12} strokeWidth={2} aria-hidden="true" />
                              <span>{isBusy ? 'Closing...' : 'Approve & Close GRN'}</span>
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

      {/* 4. NCR Approvals */}
      {activeTab === 'ncr' &&
        (loading ? (
          <TasksSkeletonGrid count={6} label="Loading NCR approvals" />
        ) : ncrApprovalItems.length === 0 ? (
          <div className="empty-state">
            <span>
              {viewFilter === 'pending'
                ? 'No pending NCR records awaiting review or approval.'
                : 'No closed NCR approvals match your search.'}
            </span>
          </div>
        ) : (
          <div className="kb-cards-grid section-transition">
            {ncrApprovalItems.map((ncr) => renderNcrWorkflowCard(ncr, 'ncr'))}
          </div>
        ))}

      {/* 5. DRN Approvals */}
      {activeTab === 'drn' &&
        (loading ? (
          <TasksSkeletonGrid count={6} label="Loading DRN approvals" />
        ) : drnApprovalItems.length === 0 ? (
          <div className="empty-state">
            <span>
              {viewFilter === 'pending'
                ? 'No registered DRNs awaiting final GRN approval.'
                : 'No approved / closed DRN records match your search.'}
            </span>
          </div>
        ) : (
          <div className="kb-cards-grid section-transition">
            {drnApprovalItems.map((ncr) => renderNcrWorkflowCard(ncr, 'drn'))}
          </div>
        ))}

      <QualityRecordDetailModal
        mode="ncr"
        record={selectedNcr}
        isManagerOrAdmin={isManagerOrAdmin}
        capaActivities={getCapaDraftRows(selectedNcr, capaDrafts)}
        deviationRef={
          selectedNcr ? deviationRefsById[selectedNcr._id] ?? selectedNcr.deviationRef ?? '' : ''
        }
        conditionalQty={getConditionalQtyInput(selectedNcr, conditionalQtyById)}
        managerNotes={
          selectedNcr ? ncrNotesById[selectedNcr._id] ?? selectedNcr.managerNotes ?? '' : ''
        }
        error={selectedNcr ? ncrErrorById[selectedNcr._id] || '' : ''}
        busy={Boolean(selectedNcr && busyNcrId === selectedNcr._id)}
        onClose={() => setSelectedNcrId('')}
        onChangeCapaRow={(rowIdx, field, value) =>
          updateCapaField(selectedNcr, rowIdx, field, value)
        }
        onAddCapaRow={() => addCapaRow(selectedNcr)}
        onRemoveCapaRow={(rowIdx) => removeCapaRow(selectedNcr, rowIdx)}
        onChangeDeviationRef={(value) => {
          if (!selectedNcr) return;
          setDeviationRefsById((prev) => ({ ...prev, [selectedNcr._id]: value }));
        }}
        onChangeConditionalQty={(value) => {
          if (!selectedNcr) return;
          setNcrErrorById((prev) => ({ ...prev, [selectedNcr._id]: '' }));
          setConditionalQtyById((prev) => ({ ...prev, [selectedNcr._id]: value }));
        }}
        onChangeManagerNotes={(value) => {
          if (!selectedNcr) return;
          setNcrNotesById((prev) => ({ ...prev, [selectedNcr._id]: value }));
        }}
        onSaveDetails={(details) =>
          selectedNcr && onReviewNcr
            ? onReviewNcr(selectedNcr._id, { action: 'update_details', ...details })
            : undefined
        }
        onNcrAction={(action) => handleNcrAction(selectedNcr, action)}
        onDownloadPrimaryPdf={downloadNcrPdfReport}
        onDownloadDrnPdf={downloadDrnPdfReport}
        onOpenLinkedIir={(taskId) => {
          const matched = tasks.find((t) => t._id === taskId);
          if (matched && onOpenIir) onOpenIir(matched);
        }}
        onSwitchRegister={selectedNcr?.drnNumber ? onOpenDrns : onOpenNcrs}
      />

      <TaskTimelineModal
        task={timelineTask}
        linkedNcr={timelineTask ? ncrByTaskId.get(timelineTask._id) || null : null}
        onClose={() => setTimelineTaskId('')}
        onOpenIir={onOpenIir}
      />
    </section>
  );
}
