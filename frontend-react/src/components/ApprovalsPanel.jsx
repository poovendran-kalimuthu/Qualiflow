import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileDown,
  FileWarning,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  X,
} from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { TaskTimelineModal } from './TaskTimelineOverview.jsx';
import { confirmAction } from '../utils/confirmBus.js';
import {
  downloadDrnPdfReport,
  downloadIirPdfReport,
  downloadNcrPdfReport,
} from '../utils/iirPdfReport.js';
import { downloadDirPdfReport } from '../utils/dirPdfReport.js';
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
import { canApproveSubmittedIir, isTaskAssigner } from '../utils/taskAccess.js';
import {
  getApprovalsReleaseTabMeta,
  getTaskReleaseMeta,
  isValidGrnNumber,
  normalizeGrnNumber,
} from '../utils/releaseLabelHelpers.js';
import { useSlidingTabIndicator } from '../utils/animations.js';
import { notifyError } from '../utils/toastBus.js';

function isInwardNcrEligible(ncr) {
  return !ncr?.category || ncr.category === 'Inward Inspection';
}

function isDrnRecord(ncr) {
  return isInwardNcrEligible(ncr) && (Boolean(ncr?.drnNumber) || ncr?.status === 'DRN Issued');
}

function isDrnApprovedRecord(ncr) {
  return ncr?.drnStatus === 'Approved' || Boolean(ncr?.grnClosed);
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
  dirs = [],
  currentUser,
  loading = false,
  onApproveTask,
  onReturnTask,
  onReleaseGrn,
  onReviewNcr,
  onReviewDir,
  onOpenIir,
  onOpenNcrs,
  onOpenDrns,
  onOpenDirs,
  onOpenNcrReview,
}) {
  const isQcManager = currentUser?.role === 'QC Manager';
  const isQcEngineerLimited = currentUser?.role === 'QC Engineer';
  const isVendorEngineerLimited = currentUser?.role === 'QC Engineer Vendor Line';
  const isManagerOrAdmin = Boolean(
    currentUser?.permissions?.approvals?.approve ??
      ['QC Manager', 'Administration'].includes(currentUser?.role)
  );
  const [activeTab, setActiveTabState] = useState(() =>
    isManagerOrAdmin ? 'grn' : isVendorEngineerLimited ? 'dispatch' : 'iir'
  ); // 'grn' | 'iir' | 'ncr' | 'drn' | 'dir' | 'dispatch'
  const [slideDirClass, setSlideDirClass] = useState('qms-slide-forward');
  const tabsListRef = useRef(null);
  const TAB_ORDER = ['grn', 'iir', 'ncr', 'drn', 'dir', 'dispatch'];
  function setActiveTab(nextTab) {
    const prevIdx = TAB_ORDER.indexOf(activeTab);
    const nextIdx = TAB_ORDER.indexOf(nextTab);
    setSlideDirClass(nextIdx >= prevIdx ? 'qms-slide-forward' : 'qms-slide-backward');
    setActiveTabState(nextTab);
  }
  const [viewFilter, setViewFilter] = useState('pending'); // 'pending' | 'completed'
  const [search, setSearch] = useState('');
  const [taskNotesById, setTaskNotesById] = useState({});
  const [releaseOrderNoById, setReleaseOrderNoById] = useState({});
  const [busyTaskId, setBusyTaskId] = useState('');
  const [timelineTaskId, setTimelineTaskId] = useState('');
  const [timelineModalMode, setTimelineModalMode] = useState(''); // '' | 'task' | 'grn'

  // Shared modal state for CAPA & NCR dispositions
  const [selectedNcrId, setSelectedNcrId] = useState('');
  const [capaDrafts, setCapaDrafts] = useState({});
  const [ncrNotesById, setNcrNotesById] = useState({});
  const [deviationRefsById, setDeviationRefsById] = useState({});
  const [conditionalQtyById, setConditionalQtyById] = useState({});
  const [ncrErrorById, setNcrErrorById] = useState({});
  const [busyNcrId, setBusyNcrId] = useState('');

  // DIR Verify Modal state
  const [verifyDirId, setVerifyDirId] = useState('');
  const [dirNotesById, setDirNotesById] = useState({});
  const [dirErrorById, setDirErrorById] = useState({});
  const [busyDirId, setBusyDirId] = useState('');

  const effectiveTab = isManagerOrAdmin
    ? activeTab === 'task'
      ? 'grn'
      : activeTab
    : isVendorEngineerLimited
      ? 'dispatch'
      : activeTab === 'dispatch' && !isQcEngineerLimited
        ? 'dispatch'
        : 'iir';
  const term = search.trim().toLowerCase();
  const approvalsTabIndicator = useSlidingTabIndicator(tabsListRef, effectiveTab);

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
        !linked.grnClosed &&
        (['Review', 'Pending Approval'].includes(linked.status) ||
          (linked.status === 'DRN Issued' && !isDrnApprovedRecord(linked)))
      ) {
        entry.openNcrCodes.push(linked.drnNumber || linked.ncrNumber);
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
      (d.grnNumber || d.poOrGrnNumber || '').toLowerCase().includes(term) ||
      (d.workOrderNumber || '').toLowerCase().includes(term) ||
      (d.productionOrderNumber || '').toLowerCase().includes(term)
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
    if (t.category === 'Vendor-line Inspection') return false;
    if (t.category === 'Device Inspection') return true;
    const linked = ncrByTaskId.get(t._id);
    const hasOpenNcr = Boolean(
      linked &&
        !linked.grnClosed &&
        (['Review', 'Pending Approval'].includes(linked.status) ||
          (linked.status === 'DRN Issued' && !isDrnApprovedRecord(linked)))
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

  // 3. IIR / FIR Approvals: Inspector-completed IIR/FIRs awaiting assigned Manager/Engineer verification & approval
  const iirApprovalItems = useMemo(() => {
    return tasks
      .filter((t) => Boolean(t.iirNumber || t.iirReport) && t.category !== 'Vendor-line Inspection')
      .filter((t) => {
        if (viewFilter === 'pending') {
          return t.status === 'Review' && canApproveSubmittedIir(t, currentUser);
        }
        return t.status === 'Complete' && (isManagerOrAdmin || canApproveSubmittedIir(t, currentUser));
      })
      .filter(matchesTaskSearch);
  }, [tasks, viewFilter, term, currentUser, isManagerOrAdmin]);

  // 7. Dispatch Approvals: Vendor-line Inspection (VIR) reports & dispatched parts awaiting Dispatch Approval
  const dispatchApprovalItems = useMemo(() => {
    return tasks
      .filter((t) => t.category === 'Vendor-line Inspection' && Boolean(t.iirNumber || t.iirReport))
      .filter((t) => {
        if (viewFilter === 'pending') {
          return t.status === 'Review' && canApproveSubmittedIir(t, currentUser);
        }
        return t.status === 'Complete' && (isManagerOrAdmin || canApproveSubmittedIir(t, currentUser));
      })
      .filter(matchesTaskSearch);
  }, [tasks, viewFilter, term, currentUser, isManagerOrAdmin]);

  // 4. NCR Approvals: Non-DRN Inward NCR records needing CAPA / approval / disposition
  const ncrApprovalItems = useMemo(() => {
    return ncrs
      .filter((n) => isInwardNcrEligible(n) && !isDrnRecord(n))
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

  // 5. DRN Approvals: Registered DRNs needing QC Manager verification & approval / GRN closure
  const drnApprovalItems = useMemo(() => {
    return ncrs
      .filter((n) => isDrnRecord(n))
      .filter((n) => {
        const approvedAndClosed = isDrnApprovedRecord(n) && Boolean(n.grnClosed);
        if (viewFilter === 'pending') {
          return !approvedAndClosed;
        }
        return approvedAndClosed;
      })
      .filter(matchesNcrSearch);
  }, [ncrs, viewFilter, term]);

  // 6. DIR Approvals: Daily Inspection Reports (Pending Approval or Edit Requests)
  const isPendingDirItem = (d) =>
    d?.status === 'Pending Approval' || d?.editRequest?.status === 'Pending';

  const matchesDirSearch = (d) => {
    if (!term) return true;
    const entriesMatch = Array.isArray(d?.entries)
      ? d.entries.some(
          (e) =>
            (e.partName || '').toLowerCase().includes(term) ||
            (e.qcCategory || '').toLowerCase().includes(term) ||
            (e.refNumber || '').toLowerCase().includes(term)
        )
      : false;
    return (
      entriesMatch ||
      (d.dirNumber || '').toLowerCase().includes(term) ||
      (d.staffName || '').toLowerCase().includes(term) ||
      (d.staffEmail || '').toLowerCase().includes(term) ||
      (d.reportDate || '').toLowerCase().includes(term) ||
      (d.editRequest?.reason || '').toLowerCase().includes(term)
    );
  };

  const dirApprovalItems = useMemo(() => {
    return dirs
      .filter((d) => {
        if (viewFilter === 'pending') return isPendingDirItem(d);
        return d.status === 'Approved' && d.editRequest?.status !== 'Pending';
      })
      .filter(matchesDirSearch)
      .sort((a, b) => {
        const rank = (d) =>
          d.editRequest?.status === 'Pending' ? 0 : d.status === 'Pending Approval' ? 1 : 2;
        return rank(a) - rank(b);
      });
  }, [dirs, viewFilter, term]);

  const pendingTaskCount = tasks.filter(isPendingTaskApproval).length;
  const pendingGrnCount = tasks.filter(isGrnReadyTask).length;
  const pendingIirCount = tasks.filter(
    (t) =>
      Boolean(t.iirNumber || t.iirReport) &&
      t.category !== 'Vendor-line Inspection' &&
      t.status === 'Review' &&
      canApproveSubmittedIir(t, currentUser)
  ).length;
  const pendingDispatchCount = tasks.filter(
    (t) =>
      t.category === 'Vendor-line Inspection' &&
      Boolean(t.iirNumber || t.iirReport) &&
      t.status === 'Review' &&
      canApproveSubmittedIir(t, currentUser)
  ).length;
  const pendingNcrCount = ncrs.filter(
    (n) => isInwardNcrEligible(n) && !isDrnRecord(n) && !n.grnClosed
  ).length;
  const pendingDrnCount = ncrs.filter(
    (n) => isDrnRecord(n) && !(isDrnApprovedRecord(n) && Boolean(n.grnClosed))
  ).length;
  const pendingDirCount = dirs.filter(isPendingDirItem).length;
  const releaseTabMeta = useMemo(() => getApprovalsReleaseTabMeta(tasks), [tasks]);
  const totalBadgeCount = isManagerOrAdmin
    ? pendingGrnCount +
      pendingIirCount +
      pendingNcrCount +
      pendingDrnCount +
      pendingDirCount +
      pendingDispatchCount
    : pendingIirCount + pendingDispatchCount;

  const selectedNcr = useMemo(
    () => ncrs.find((n) => n._id === selectedNcrId) || null,
    [ncrs, selectedNcrId]
  );

  const timelineTask = useMemo(
    () => tasks.find((t) => t._id === timelineTaskId) || null,
    [tasks, timelineTaskId]
  );

  const verifyDirDoc = useMemo(
    () => dirs.find((d) => d._id === verifyDirId) || null,
    [dirs, verifyDirId]
  );

  async function handleDirDecision(dirDoc, action) {
    if (!dirDoc || !onReviewDir || busyDirId) return;
    setDirErrorById((prev) => ({ ...prev, [dirDoc._id]: '' }));
    setBusyDirId(dirDoc._id);
    try {
      await onReviewDir(dirDoc._id, {
        action,
        managerNotes: dirNotesById[dirDoc._id] ?? dirDoc.managerNotes ?? '',
        allowLinkedFieldEdit:
          action === 'grant_edit' &&
          (dirDoc.editRequest?.scope === 'linked_fields' ||
            dirDoc.editRequest?.scope === 'both' ||
            !dirDoc.editRequest?.scope),
      });
      setVerifyDirId('');
    } catch (err) {
      setDirErrorById((prev) => ({ ...prev, [dirDoc._id]: err.message }));
      notifyError(err.message, 'DIR Review');
    } finally {
      setBusyDirId('');
    }
  }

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
      const msg =
        action === 'save_capa'
          ? 'Enter Root Cause, Corrective Action, or Preventive Action to save CAPA.'
          : 'Add CAPA details before completing this NCR disposition.';
      setNcrErrorById((prev) => ({
        ...prev,
        [ncr._id]: msg,
      }));
      notifyError(msg, 'CAPA Required');
      return;
    }

    let conditionalQtyPayload;
    if (action === 'conditionally_approved') {
      const check = validateConditionalQty(ncr, conditionalQtyById);
      if (check.error) {
        setNcrErrorById((prev) => ({ ...prev, [ncr._id]: check.error }));
        notifyError(check.error, 'Conditional Quantity');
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
      setConditionalQtyById((prev) => {
        const next = { ...prev };
        delete next[ncr._id];
        return next;
      });
    } catch (err) {
      setNcrErrorById((prev) => ({ ...prev, [ncr._id]: err.message }));
      notifyError(err.message, 'NCR Review');
    } finally {
      setBusyNcrId('');
    }
  }

  async function handleTaskDecision(task, decision) {
    if (!task || busyTaskId) return;
    const meta = getTaskReleaseMeta(task);
    const enteredOrderNo =
      decision === 'close_grn'
        ? (meta.isOrderBased
            ? String(releaseOrderNoById[task._id] ?? meta.refNumber ?? '').trim()
            : normalizeGrnNumber(releaseOrderNoById[task._id] ?? meta.refNumber ?? ''))
        : '';

    if (decision === 'close_grn') {
      if (meta.isOrderBased && !enteredOrderNo) {
        notifyError(
          'Enter Production Order / Work Order No before closing this FIR / Order.',
          'Order Number Required'
        );
        requestAnimationFrame(() => {
          document.getElementById('verify-modal-order-ref')?.focus();
        });
        return;
      }
      if (!meta.isOrderBased) {
        if (!enteredOrderNo) {
          notifyError(
            'Enter GRN Number before approving and closing this GRN.',
            'GRN Number Required'
          );
          requestAnimationFrame(() => {
            document.getElementById('verify-modal-order-ref')?.focus();
          });
          return;
        }
        if (!meta.refNumber && !isValidGrnNumber(enteredOrderNo)) {
          notifyError(
            'GRN Number must match format GRN- followed by 1 to 10 digits (e.g. GRN-000472).',
            'Invalid GRN Number'
          );
          requestAnimationFrame(() => {
            document.getElementById('verify-modal-order-ref')?.focus();
          });
          return;
        }
      }
    }

    const confirmed = await confirmAction({
      title:
        decision === 'approve'
          ? 'Approve Task'
          : decision === 'close_grn'
            ? 'Approve & Close GRN / Order'
            : 'Return / Reject',
      message:
        decision === 'approve'
          ? `Approve task ${task.taskCode || task.title}?`
          : decision === 'close_grn'
            ? `Approve and close GRN / Work Order for ${task.iirNumber || task.taskCode}?`
            : `Return ${task.iirNumber || task.taskCode} for revision?`,
      confirmLabel:
        decision === 'approve'
          ? 'Approve'
          : decision === 'close_grn'
            ? 'Approve & Close'
            : 'Return',
      tone: decision === 'return' ? 'warn' : 'primary',
    });
    if (!confirmed) return;

    setBusyTaskId(task._id);
    try {
      const notes =
        taskNotesById[task._id] ??
        (task.requiresTaskApproval ? task.taskApprovalNotes : task.iirReport?.managerReviewNotes) ??
        '';
      if (decision === 'approve') {
        await onApproveTask?.(task, notes);
      } else if (decision === 'close_grn') {
        await onReleaseGrn?.(task, notes, enteredOrderNo);
      } else {
        await onReturnTask?.(task, notes);
      }
      if (timelineTaskId === task._id) {
        setTimelineTaskId('');
        setTimelineModalMode('');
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
                    ? isDrnApprovedRecord(ncr)
                      ? 'DRN Approved · Batch GRN Pending'
                      : 'DRN · Pending Manager Approval'
                    : ncr.status === 'Pending Approval'
                      ? `Pending NCR Approval${ncr.proposedDisposition ? ` · ${ncr.proposedDisposition}` : ''}`
                      : ncr.status === 'Approved'
                        ? 'IIR · Pending Approval'
                        : 'Pending CAPA (Engineer)'
                  : ncr.status === 'DRN Issued'
                    ? 'DRN Approved & Closed'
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
                {Number(ncr.conditionallyApprovedQty || 0) > 0
                  ? ` (+${ncr.conditionallyApprovedQty} cond.)`
                  : ''}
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
                Status{' '}
                <strong>
                  {isDrnQueue
                    ? isDrnApprovedRecord(ncr) && ncr.grnClosed
                      ? '4/4'
                      : '3/4'
                    : isOpen
                      ? hasCapa
                        ? '3/4'
                        : '2/4'
                      : '4/4'}
                </strong>
              </span>
              <span>
                {isDrnQueue
                  ? ncr.drnApprovalConfirmation?.confirmedByName
                    ? `Confirmed by ${ncr.drnApprovalConfirmation.confirmedByName}`
                    : 'Awaiting QC Manager'
                  : hasCapa
                    ? 'CAPA Saved'
                    : 'Needs CAPA'}
              </span>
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
                onClick={() =>
                  onOpenNcrReview
                    ? onOpenNcrReview(ncr, isDrnQueue ? 'drn' : 'ncr')
                    : setSelectedNcrId(ncr._id)
                }
                title={
                  isOpen && isManagerOrAdmin
                    ? isDrnQueue
                      ? isDrnApprovedRecord(ncr)
                        ? 'Close GRN for approved DRN'
                        : 'Verify Part Name, Part No, Vendor, Rejection Reason & Approve DRN'
                      : 'Verify NCR & CAPA details before approving'
                    : 'View details'
                }
              >
                {isDrnQueue ? (
                  <FileWarning size={12} strokeWidth={1.9} aria-hidden="true" />
                ) : (
                  <ShieldCheck size={12} strokeWidth={1.9} aria-hidden="true" />
                )}
                <span>
                  {isOpen && isManagerOrAdmin
                    ? isDrnQueue
                      ? isDrnApprovedRecord(ncr)
                        ? isQcManager
                          ? 'Close GRN'
                          : 'View (QC Mgr Only)'
                        : 'Approve DRN'
                      : 'Verify NCR'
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
            Manage {releaseTabMeta.searchToken} releases, IIR reviews, NCR dispositions, DRN approvals,
            and Daily QC Work Logs (DIR).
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
              placeholder="Search task, GRN, Order #, IIR, NCR, DRN, DIR..."
              value={search}
              disabled={loading}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="approvals-toolbar">
        <div
          ref={tabsListRef}
          className="approvals-tabs qms-sliding-tablist"
          role="tablist"
          aria-label="Approval queues"
        >
          {isManagerOrAdmin && (
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'grn'}
              className={`approvals-tab ${effectiveTab === 'grn' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('grn')}
            >
              <span>{releaseTabMeta.tabLabel}</span>
              <span className="ncr-filter-count">{pendingGrnCount}</span>
            </button>
          )}

          {!isVendorEngineerLimited && (
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'iir'}
              className={`approvals-tab ${effectiveTab === 'iir' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('iir')}
            >
              <span>{isManagerOrAdmin ? '2. IIR / FIR Approvals' : 'IIR / FIR Approvals'}</span>
              <span className="ncr-filter-count">{pendingIirCount}</span>
            </button>
          )}

          {isManagerOrAdmin && (
            <>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'ncr'}
                className={`approvals-tab ${effectiveTab === 'ncr' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('ncr')}
              >
                <span>3. NCR Approvals</span>
                <span className="ncr-filter-count">{pendingNcrCount}</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'drn'}
                className={`approvals-tab ${effectiveTab === 'drn' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('drn')}
              >
                <span>4. DRN Approvals</span>
                <span className="ncr-filter-count">{pendingDrnCount}</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'dir'}
                className={`approvals-tab ${effectiveTab === 'dir' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('dir')}
              >
                <span>5. DIR Approvals</span>
                <span className="ncr-filter-count">{pendingDirCount}</span>
              </button>
            </>
          )}

          {isManagerOrAdmin && (
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'dispatch'}
              className={`approvals-tab ${effectiveTab === 'dispatch' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('dispatch')}
            >
              <span>6. VIR Approvals</span>
              <span className="ncr-filter-count">{pendingDispatchCount}</span>
            </button>
          )}
          {approvalsTabIndicator.ready && (
            <span
              className="qms-tab-indicator"
              aria-hidden="true"
              style={{
                width: `${approvalsTabIndicator.width}px`,
                transform: `translate3d(${approvalsTabIndicator.left}px, ${approvalsTabIndicator.top}px, 0)`,
              }}
            />
          )}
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

      {/* 2. IIR/FIR Approvals & 6. Dispatch Approvals */}
      {(effectiveTab === 'iir' || effectiveTab === 'dispatch') &&
        (() => {
          const isDispatchTab = effectiveTab === 'dispatch';
          const isIirTab = true;
          const list = isDispatchTab ? dispatchApprovalItems : iirApprovalItems;
          if (loading) {
            return (
              <TasksSkeletonGrid
                count={6}
                label={
                  isDispatchTab
                    ? 'Loading dispatch approvals'
                    : isIirTab
                      ? 'Loading IIR approvals'
                      : 'Loading task approvals'
                }
              />
            );
          }
          if (list.length === 0) {
            return (
              <div className="empty-state">
                <span>
                  {isDispatchTab
                    ? viewFilter === 'pending'
                      ? 'No VIR reports awaiting Dispatch Approval right now.'
                      : 'No approved / closed VIR dispatches match your search.'
                    : isIirTab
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
            <div className={`kb-cards-grid ${slideDirClass}`}>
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
                const canActOnThisItem = isIirTab
                  ? canApproveSubmittedIir(task, currentUser)
                  : isManagerOrAdmin;
                const isFirTask = task.category === 'Device Inspection';
                const reportShortLabel = isFirTask
                  ? 'FIR'
                  : task.category === 'Vendor-line Inspection'
                    ? 'VIR'
                    : 'IIR';
                const designatedApproverLabel = isFirTask
                  ? 'QC Manager Only'
                  : (task.assignedByRole === 'QC Inspector'
                      ? task.taskApprovedByName || task.taskApprovedBy
                      : task.assignedByName || task.assignedBy || task.createdBy) ||
                    'Assigned Approver';
                const isBusy = busyTaskId === task._id;
                const isVirTask = task.category === 'Vendor-line Inspection';
                const virDispatchedParts = isVirTask && Array.isArray(rpt.virParts)
                  ? rpt.virParts.filter((p) => p?.approvedForDispatch)
                  : [];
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
                    ? isVirTask
                      ? 'Closed VIR'
                      : `${reportShortLabel} Approved`
                    : isReview
                      ? isFirTask
                        ? `FIR Review · ${accepted} Acc / ${rejected} Rej`
                        : isVirTask
                          ? `Pending VIR Approval · ${virDispatchedParts.length} Part(s)`
                          : `Accepted Qty: ${accepted} pcs`
                      : task.status || 'To Do';

                return (
                  <article key={task._id} className="kb-card">
                    <div className="kb-card-top">
                      <div className="kb-card-tags">
                        <span
                          className={`tm-cat-pill ${isIirTab ? 'tm-cat-device' : 'tm-cat-inward'}`}
                        >
                          {isIirTab ? reportShortLabel : 'Task'}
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
                          <span
                            className="tm-split-badge"
                            title={
                              isFirTask
                                ? 'Device Inspection FIR review & approval by QC Manager only (no NCR required)'
                                : isVirTask
                                  ? 'Vendor-line Inspection Dispatch Approval (no NCR created)'
                                  : 'IIR approval applies to Accepted Qty only; rejected qty stays in NCR'
                            }
                          >
                            {isFirTask
                              ? 'Manager Review Only'
                              : isVirTask
                                ? `${virDispatchedParts.length} Dispatched Part(s)`
                                : 'Accepted Qty Only'}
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
                      {!isVirTask && (linkedNcr?.ncrNumber || rpt.ncrNumber) && (
                        <span className="tm-ncr-badge">
                          {linkedNcr?.ncrNumber || rpt.ncrNumber}
                        </span>
                      )}
                      {!isVirTask && (linkedNcr?.drnNumber || rpt.drnNumber) && (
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
                            {task.category === 'Device Inspection' ? 'Device Category' : 'Vendor'}
                          </span>
                          <span className="kb-detail-value">
                            {task.category === 'Device Inspection'
                              ? d.deviceCategory || 'New'
                              : d.vendorName || d.supplierName || '—'}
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
                            onClick={() => {
                              setTimelineModalMode('');
                              setTimelineTaskId(task._id);
                            }}
                          >
                            <Clock size={12} strokeWidth={1.85} aria-hidden="true" />
                            <span>Timeline</span>
                          </button>

                          {(task.iirNumber || task.iirReport) && (
                            <button
                              type="button"
                              className="kb-advance-btn"
                              title={`Download ${reportShortLabel} PDF`}
                              onClick={() => downloadIirPdfReport(task)}
                            >
                              <FileDown size={12} strokeWidth={1.85} aria-hidden="true" />
                              <span>PDF</span>
                            </button>
                          )}

                          {isIirTab ? (
                            canActOnThisItem && showTaskApprovalBar ? (
                              onOpenIir && (
                                <button
                                  type="button"
                                  className="kb-advance-btn is-accept"
                                  title={`Open ${reportShortLabel} inspection sheet to verify details before approving or returning`}
                                  onClick={() => onOpenIir(task)}
                                >
                                  <ClipboardCheck size={12} strokeWidth={1.85} aria-hidden="true" />
                                  <span>Verify {reportShortLabel}</span>
                                </button>
                              )
                            ) : showTaskApprovalBar ? (
                              <>
                                {onOpenIir && (
                                  <button
                                    type="button"
                                    className="kb-advance-btn"
                                    title={`View ${reportShortLabel} inspection sheet`}
                                    onClick={() => onOpenIir(task)}
                                  >
                                    <ClipboardCheck size={12} strokeWidth={1.85} aria-hidden="true" />
                                    <span>View {reportShortLabel}</span>
                                  </button>
                                )}
                                <span
                                  className="kb-locked-pill is-pending"
                                  title={`Only ${designatedApproverLabel} can approve this ${reportShortLabel}`}
                                >
                                  <span>Approver: {designatedApproverLabel}</span>
                                </span>
                              </>
                            ) : (
                              onOpenIir && (
                                <button
                                  type="button"
                                  className="kb-advance-btn"
                                  title={`View approved ${reportShortLabel} inspection sheet`}
                                  onClick={() => onOpenIir(task)}
                                >
                                  <ClipboardCheck size={12} strokeWidth={1.85} aria-hidden="true" />
                                  <span>View {reportShortLabel}</span>
                                </button>
                              )
                            )
                          ) : showTaskApprovalBar && canActOnThisItem ? (
                            <button
                              type="button"
                              className="kb-advance-btn is-accept"
                              disabled={isBusy}
                              title="Verify task details and timeline before approving"
                              onClick={() => {
                                setTimelineModalMode('task');
                                setTimelineTaskId(task._id);
                              }}
                            >
                              <ShieldCheck size={12} strokeWidth={1.9} aria-hidden="true" />
                              <span>Verify Task</span>
                            </button>
                          ) : (
                            onOpenIir && (
                              <button
                                type="button"
                                className="kb-advance-btn"
                                title={`Open Task / ${reportShortLabel} workspace`}
                                onClick={() => onOpenIir(task)}
                              >
                                <ClipboardCheck size={12} strokeWidth={1.85} aria-hidden="true" />
                                <span>{task.iirNumber ? `Open ${reportShortLabel}` : 'Open'}</span>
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
          );
        })()}

      {/* 2. GRN / Order Approvals */}
      {isManagerOrAdmin && effectiveTab === 'grn' &&
        (loading ? (
          <TasksSkeletonGrid count={6} label="Loading release approvals" />
        ) : grnApprovalItems.length === 0 ? (
          <div className="empty-state">
            <span>
              {viewFilter === 'pending'
                ? releaseTabMeta.emptyPending
                : releaseTabMeta.emptyClosed}
            </span>
          </div>
        ) : (
          <div className="kb-cards-grid section-transition">
            {grnApprovalItems.map((task) => {
              const d = task.details || {};
              const rpt = task.iirReport || {};
              const releaseMeta = getTaskReleaseMeta(task);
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
                      <span className="tm-cat-pill tm-cat-device">{releaseMeta.approvalBadge}</span>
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
                        <span>{grnClosed ? releaseMeta.closedLabel : releaseMeta.awaitingLabel}</span>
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
                        <span className="kb-detail-label">
                          {releaseMeta.isOrderBased ? releaseMeta.refLabel : 'Part / GRN'}
                        </span>
                        <span className="kb-detail-value">
                          {releaseMeta.isOrderBased
                            ? releaseMeta.refNumber || d.deviceModel || '—'
                            : [d.partNumber || d.deviceModel, d.grnNumber || d.poOrGrnNumber]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                        </span>
                      </div>
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">
                          Accepted ({task.category === 'Device Inspection' ? 'FIR' : 'IIR'})
                        </span>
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
                          {releaseMeta.closureHeading} <strong>{grnClosed ? '4/4' : hasOpenNcr ? '2/4' : '3/4'}</strong>
                        </span>
                        <span>
                          {grnClosed
                            ? releaseMeta.closedLabel
                            : hasOpenNcr
                              ? 'Open NCR Pending'
                              : splitBlocked
                                ? splitStats.pendingCodes.length === 0 &&
                                  splitStats.openNcrCodes.length > 0
                                  ? `Split NCR Pending (${splitStats.openNcrCodes.join(', ')})`
                                  : `Split Batch ${splitStats.completed}/${splitStats.total} Complete`
                                : linkedNcr?.status === 'DRN Issued'
                                  ? releaseMeta.movedToDrnReadyText
                                  : linkedNcr?.status === 'Approved'
                                    ? releaseMeta.movedToIirReadyText
                                    : releaseMeta.readyText}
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
                          onClick={() => {
                            setTimelineModalMode('');
                            setTimelineTaskId(task._id);
                          }}
                        >
                          <Clock size={12} strokeWidth={1.85} aria-hidden="true" />
                          <span>Timeline</span>
                        </button>

                        <button
                          type="button"
                          className="kb-advance-btn"
                          title={task.category === 'Device Inspection' ? 'Download FIR PDF' : 'Download IIR PDF'}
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
                              onClick={() =>
                                onOpenNcrReview
                                  ? onOpenNcrReview(linkedNcr, 'ncr')
                                  : setSelectedNcrId(linkedNcr._id)
                              }
                            >
                              <ShieldCheck size={12} strokeWidth={1.9} aria-hidden="true" />
                              <span>Verify NCR</span>
                            </button>
                          ) : splitBlocked ? (
                            <button
                              type="button"
                              className="kb-advance-btn"
                              disabled
                              title={`Complete all split tasks before closing ${releaseMeta.docType} (pending: ${[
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
                              title={releaseMeta.verifyBtnTitle}
                              onClick={() => {
                                setTimelineModalMode('grn');
                                setTimelineTaskId(task._id);
                              }}
                            >
                              <ShieldCheck size={12} strokeWidth={1.9} aria-hidden="true" />
                              <span>{releaseMeta.verifyBtnText}</span>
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
      {effectiveTab === 'ncr' &&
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
      {effectiveTab === 'drn' &&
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

      {/* 6. DIR Approvals */}
      {effectiveTab === 'dir' &&
        (loading ? (
          <TasksSkeletonGrid count={6} label="Loading DIR approvals" />
        ) : dirApprovalItems.length === 0 ? (
          <div className="empty-state">
            <span>
              {viewFilter === 'pending'
                ? 'No Daily Work Logs (DIR) or edit requests awaiting approval.'
                : 'No approved DIR records match your search.'}
            </span>
          </div>
        ) : (
          <div className="kb-cards-grid section-transition">
            {dirApprovalItems.map((d) => {
              const hasPendingEdit = d.editRequest?.status === 'Pending';
              const isPendingDir = d.status === 'Pending Approval' || hasPendingEdit;
              const totals = d.totals || {};
              return (
                <article key={d._id} className="kb-card">
                  <div className="kb-card-top">
                    <div className="kb-card-tags">
                      <span className={`tm-cat-pill ${hasPendingEdit ? 'tm-cat-vendor' : 'tm-cat-inward'}`}>
                        {hasPendingEdit ? 'Edit Request' : 'DIR Log'}
                      </span>
                      <span
                        className={`kb-status-pill ${
                          d.status === 'Approved' && !hasPendingEdit
                            ? 'kb-count-complete'
                            : 'kb-count-review'
                        }`}
                      >
                        <span
                          className={`kb-col-dot ${
                            d.status === 'Approved' && !hasPendingEdit
                              ? 'kb-dot-complete'
                              : 'kb-dot-review'
                          }`}
                        />
                        <span>{hasPendingEdit ? 'Edit Requested' : d.status}</span>
                      </span>
                    </div>
                    <span className="kb-code-pill">{d.dirNumber}</span>
                  </div>

                  <div className="kb-card-subcat-row tone-teal">
                    <span className="kb-subcat-label">
                      <span className="kb-subcat-dot" aria-hidden="true" />
                      <span className="kb-subcat-text">
                        {d.staffRole || 'QC Staff'} · {d.reportDate}
                      </span>
                    </span>
                  </div>

                  <h3 className="kb-card-title" title={`${d.staffName} — ${d.reportDate}`}>
                    {d.staffName} · Daily QC Work Log ({d.reportDate})
                  </h3>

                  <p className="kb-card-desc">
                    {d.overallRemarks ||
                      `${Array.isArray(d.entries) ? d.entries.length : 0} work log entries recorded.`}
                  </p>

                  {hasPendingEdit && (
                    <div className="notice-info" style={{ marginBottom: 8, padding: '8px 10px' }}>
                      <span>
                        <ShieldAlert size={13} style={{ marginRight: 5, verticalAlign: 'middle' }} />
                        <strong>Edit Request:</strong> “{d.editRequest.reason}”
                      </span>
                    </div>
                  )}

                  <div className="kb-details-box">
                    <div className="kb-details-grid">
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">Entries</span>
                        <span className="kb-detail-value">
                          {Array.isArray(d.entries) ? d.entries.length : 0} rows
                        </span>
                      </div>
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">Hours (Manual / Auto)</span>
                        <span className="kb-detail-value">
                          {Number(totals.totalManualWorkedHours || 0).toFixed(2)}h /{' '}
                          {Number(totals.totalActualWorkedHours || 0).toFixed(2)}h
                        </span>
                      </div>
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">Inspected / Pass</span>
                        <span className="kb-detail-value">
                          {totals.totalQtyInspected ?? 0} / {totals.totalQtyPassed ?? 0}
                        </span>
                      </div>
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">Failed / Submitted</span>
                        <span className="kb-detail-value">
                          {totals.totalQtyFailed ?? 0} · {d.submissionDate || d.reportDate}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="kb-card-footer">
                    <div className="kb-assignee-row">
                      <span className="kb-avatar">{getInitials(d.staffName)}</span>
                      <div className="kb-assignee-meta">
                        <strong>{d.staffName}</strong>
                        <span>
                          {d.approvedByName
                            ? `QC Head: ${d.approvedByName}`
                            : 'Awaiting QC Head Sign-off'}
                        </span>
                      </div>
                    </div>

                    <div className="kb-card-actions">
                      <button
                        type="button"
                        className="kb-advance-btn"
                        title="Download Daily Work Log PDF"
                        onClick={() => downloadDirPdfReport(d)}
                      >
                        <FileDown size={12} strokeWidth={1.85} aria-hidden="true" />
                        <span>PDF</span>
                      </button>

                      <button
                        type="button"
                        className={`kb-advance-btn ${isPendingDir ? 'is-accept' : 'is-view-iir'}`}
                        onClick={() => setVerifyDirId(d._id)}
                        title={
                          isPendingDir
                            ? 'Verify Daily QC Work Log entries before approving or granting edit'
                            : 'View approved Daily QC Work Log'
                        }
                      >
                        <ShieldCheck size={12} strokeWidth={1.9} aria-hidden="true" />
                        <span>
                          {hasPendingEdit
                            ? 'Verify Edit'
                            : isPendingDir
                              ? 'Verify DIR'
                              : 'View'}
                        </span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ))}

      {verifyDirDoc &&
        createPortal(
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`Verify Daily Work Log ${verifyDirDoc.dirNumber}`}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !busyDirId) setVerifyDirId('');
            }}
          >
            <div className="modal-card" style={{ maxWidth: '1040px', width: '95vw' }}>
              <div className="modal-header">
                <div>
                  <div className="ncr-card-refs" style={{ marginBottom: 8 }}>
                    <span className="kb-code-pill">{verifyDirDoc.dirNumber}</span>
                    <span
                      className={`kb-status-pill ${
                        verifyDirDoc.status === 'Approved'
                          ? 'kb-count-complete'
                          : 'kb-count-review'
                      }`}
                    >
                      {verifyDirDoc.status}
                    </span>
                    {verifyDirDoc.editRequest?.status === 'Pending' && (
                      <span className="iir-balance-pill is-warn">Edit Request Pending</span>
                    )}
                  </div>
                  <h3>
                    Verify &amp; Review DIR · {verifyDirDoc.staffName} ({verifyDirDoc.reportDate})
                  </h3>
                </div>
                <button
                  type="button"
                  className="modal-close-icon-btn"
                  aria-label="Close DIR verification modal"
                  disabled={busyDirId === verifyDirDoc._id}
                  onClick={() => setVerifyDirId('')}
                >
                  <X size={16} strokeWidth={2} />
                </button>
              </div>

              <div className="ncr-modal-body">
                {dirErrorById[verifyDirDoc._id] && (
                  <div className="auth-error" role="alert">
                    {dirErrorById[verifyDirDoc._id]}
                  </div>
                )}

                {verifyDirDoc.editRequest?.status === 'Pending' && (
                  <div className="notice-info" role="status">
                    <span>
                      <ShieldAlert size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
                      <strong>Edit Permission Request</strong> by{' '}
                      {verifyDirDoc.editRequest.requestedByName} ({verifyDirDoc.editRequest.scope || 'both'}
                      ): “{verifyDirDoc.editRequest.reason}”
                    </span>
                  </div>
                )}

                <div className="kb-details-grid">
                  <div className="kb-detail-item">
                    <span className="kb-detail-label">Staff / Role</span>
                    <span className="kb-detail-value">
                      {verifyDirDoc.staffName} ({verifyDirDoc.staffRole})
                    </span>
                  </div>
                  <div className="kb-detail-item">
                    <span className="kb-detail-label">Report / Submission Date</span>
                    <span className="kb-detail-value">
                      {verifyDirDoc.reportDate} · {verifyDirDoc.submissionDate || 'Draft'}
                    </span>
                  </div>
                  <div className="kb-detail-item">
                    <span className="kb-detail-label">Worked Hrs (Manual / Auto)</span>
                    <span className="kb-detail-value">
                      {Number(verifyDirDoc.totals?.totalManualWorkedHours || 0).toFixed(2)}h /{' '}
                      {Number(verifyDirDoc.totals?.totalActualWorkedHours || 0).toFixed(2)}h (
                      {verifyDirDoc.totals?.totalActualMinutes ?? 0}m)
                    </span>
                  </div>
                  <div className="kb-detail-item">
                    <span className="kb-detail-label">Inspected / Pass / Fail</span>
                    <span className="kb-detail-value">
                      {verifyDirDoc.totals?.totalQtyInspected ?? 0} /{' '}
                      {verifyDirDoc.totals?.totalQtyPassed ?? 0} /{' '}
                      {verifyDirDoc.totals?.totalQtyFailed ?? 0}
                    </span>
                  </div>
                </div>

                <div className="dir-table-wrap">
                  <table className="dir-table">
                    <thead>
                      <tr>
                        <th>Sl.</th>
                        <th>Source / Ref</th>
                        <th>QC Category</th>
                        <th>Part Name / Product</th>
                        <th>Start – End</th>
                        <th>Actual Hrs</th>
                        <th>Worked Hrs</th>
                        <th>Insp.</th>
                        <th>Pass</th>
                        <th>Fail</th>
                        <th>Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(verifyDirDoc.entries || []).map((row, idx) => (
                        <tr key={idx}>
                          <td className="dir-cell-center">{idx + 1}</td>
                          <td>{row.refNumber || 'Manual'}</td>
                          <td>{row.qcCategory}</td>
                          <td>{row.partName}</td>
                          <td>
                            {row.startTime || '-'} – {row.endTime || '-'}
                          </td>
                          <td>
                            {Number(row.actualWorkedHours || 0).toFixed(2)}h ({row.actualMinutes || 0}m)
                          </td>
                          <td>{Number(row.manualWorkedHours || 0).toFixed(2)}h</td>
                          <td>{row.qtyInspected ?? 0}</td>
                          <td>{row.qtyPassed ?? 0}</td>
                          <td>{row.qtyFailed ?? 0}</td>
                          <td>{row.remarks || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {verifyDirDoc.overallRemarks && (
                  <p className="panel-subtitle" style={{ margin: 0 }}>
                    <strong>Staff Overall Remarks:</strong> {verifyDirDoc.overallRemarks}
                  </p>
                )}

                <div className="auth-field">
                  <label htmlFor="dir-verify-modal-notes">QC Head / Manager Review Notes</label>
                  <input
                    id="dir-verify-modal-notes"
                    type="text"
                    autoComplete="off"
                    placeholder="Optional approval or edit request decision notes..."
                    disabled={busyDirId === verifyDirDoc._id}
                    value={dirNotesById[verifyDirDoc._id] ?? verifyDirDoc.managerNotes ?? ''}
                    onChange={(e) =>
                      setDirNotesById((prev) => ({ ...prev, [verifyDirDoc._id]: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="ncr-modal-footer">
                <div className="iir-banner-actions">
                  <button
                    type="button"
                    className="btn btn-ghost tm-btn-icon"
                    disabled={busyDirId === verifyDirDoc._id}
                    onClick={() => downloadDirPdfReport(verifyDirDoc)}
                  >
                    <FileDown size={14} strokeWidth={1.85} aria-hidden="true" />
                    <span>Download PDF</span>
                  </button>
                  {onOpenDirs && (
                    <button
                      type="button"
                      className="btn btn-ghost tm-btn-icon"
                      disabled={busyDirId === verifyDirDoc._id}
                      onClick={() => {
                        setVerifyDirId('');
                        onOpenDirs();
                      }}
                    >
                      <span>Open Daily Work Log</span>
                    </button>
                  )}
                </div>

                <div className="iir-banner-actions">
                  {verifyDirDoc.editRequest?.status === 'Pending' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={busyDirId === verifyDirDoc._id}
                        onClick={() => handleDirDecision(verifyDirDoc, 'reject_edit')}
                      >
                        Reject Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary tm-btn-icon"
                        disabled={busyDirId === verifyDirDoc._id}
                        onClick={() => handleDirDecision(verifyDirDoc, 'grant_edit')}
                      >
                        <Unlock size={14} strokeWidth={1.85} aria-hidden="true" />
                        <span>Grant Edit Permission</span>
                      </button>
                    </>
                  )}
                  {verifyDirDoc.status === 'Pending Approval' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost tm-btn-icon"
                        disabled={busyDirId === verifyDirDoc._id}
                        onClick={() => handleDirDecision(verifyDirDoc, 'return')}
                      >
                        <RotateCcw size={14} strokeWidth={1.85} aria-hidden="true" />
                        <span>Return to Staff</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary tm-btn-icon"
                        disabled={busyDirId === verifyDirDoc._id}
                        onClick={() => handleDirDecision(verifyDirDoc, 'approve')}
                      >
                        <CheckCircle2 size={14} strokeWidth={1.9} aria-hidden="true" />
                        <span>
                          {busyDirId === verifyDirDoc._id ? 'Approving...' : 'Approve DIR'}
                        </span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busyDirId === verifyDirDoc._id}
                    onClick={() => setVerifyDirId('')}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      <TaskTimelineModal
        task={timelineTask}
        linkedNcr={timelineTask ? ncrByTaskId.get(timelineTask._id) || null : null}
        verifyMode={timelineModalMode}
        approvalNotes={
          timelineTask
            ? taskNotesById[timelineTask._id] ??
              (timelineTask.requiresTaskApproval
                ? timelineTask.taskApprovalNotes
                : timelineTask.iirReport?.managerReviewNotes) ??
              ''
            : ''
        }
        orderNumber={
          timelineTask
            ? releaseOrderNoById[timelineTask._id] ??
              getTaskReleaseMeta(timelineTask).refNumber ??
              ''
            : ''
        }
        busy={Boolean(timelineTask && busyTaskId === timelineTask._id)}
        canReturn={Boolean(
          timelineModalMode === 'task' && timelineTask && timelineTask.status === 'Review'
        )}
        approveLabel={
          timelineModalMode === 'grn'
            ? timelineTask
              ? getTaskReleaseMeta(timelineTask).modalConfirmText
              : 'Approve & Close'
            : timelineTask?.requiresTaskApproval && timelineTask?.status !== 'Review'
              ? 'Approve Task'
              : 'Approve'
        }
        returnLabel="Return"
        onChangeApprovalNotes={(val) => {
          if (!timelineTask) return;
          setTaskNotesById((prev) => ({ ...prev, [timelineTask._id]: val }));
        }}
        onChangeOrderNumber={(val) => {
          if (!timelineTask) return;
          setReleaseOrderNoById((prev) => ({ ...prev, [timelineTask._id]: val }));
        }}
        onApprove={
          timelineModalMode === 'grn' && !isQcManager
            ? undefined
            : (t) => handleTaskDecision(t, timelineModalMode === 'grn' ? 'close_grn' : 'approve')
        }
        onReturn={(t) => handleTaskDecision(t, 'return')}
        onDownloadPdf={downloadIirPdfReport}
        onClose={() => {
          setTimelineTaskId('');
          setTimelineModalMode('');
        }}
        onOpenIir={onOpenIir}
      />
    </section>
  );
}
