import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Clock, FileDown, Search, Truck } from 'lucide-react';
import Modal from './Modal.jsx';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import {
  REGISTER_PAGE_SIZE,
  RegisterPagination,
  useRealtimeRegisterSync,
} from './RegisterPagination.jsx';
import { TaskTimelineModal } from './TaskTimelineOverview.jsx';
import { downloadIirPdfReport } from '../utils/iirPdfReport.js';
import { confirmAction } from '../utils/confirmBus.js';
import { isTaskAssignee } from '../utils/taskAccess.js';
import {
  AnimatedNumber,
  useFlipListAnimation,
  useSlidingTabIndicator,
} from '../utils/animations.js';
import { SlidingTabList } from './ui/SlidingTabList.jsx';

const DISPATCH_FILTERS = ['All', 'Pending for Dispatch Status Update', 'Dispatch Approved'];

function getInitials(name = 'Q') {
  return String(name || 'Q')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function formatShortDate(value) {
  if (!value) return '—';
  const raw = String(value).trim();
  if (!raw) return '—';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw.slice(0, 10);
  const dd = String(parsed.getDate()).padStart(2, '0');
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const yyyy = parsed.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function getDispatchBucket(entry) {
  return entry.dispatchApproved ? 'Dispatch Approved' : 'Pending for Dispatch Status Update';
}

export default function DispatchRegisterPanel({
  tasks = [],
  currentUser = null,
  loading = false,
  syncing = false,
  onSync,
  onApproveDispatchStatus,
  onOpenIir,
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [currentPage, setCurrentPage] = useState(1);
  const [timelineTaskId, setTimelineTaskId] = useState('');
  const [dispatchModalEntry, setDispatchModalEntry] = useState(null);
  const [dispatchNotesInput, setDispatchNotesInput] = useState('');
  const [submittingDispatch, setSubmittingDispatch] = useState(false);
  const { isSyncing, triggerSync } = useRealtimeRegisterSync(onSync);
  const filterTabsRef = useRef(null);
  const cardsGridRef = useRef(null);

  const dispatchEntries = useMemo(() => {
    const rows = [];
    for (const task of tasks) {
      if (task?.category !== 'Vendor-line Inspection') continue;
      const parts = Array.isArray(task?.iirReport?.virParts) ? task.iirReport.virParts : [];
      parts.forEach((part, idx) => {
        if (!part?.approvedForDispatch) return;
        const received = Number(part.receivedQty || 0);
        const sampled = Number(part.sampledQty || 0);
        const accepted = Number(part.acceptedQty || 0);
        const rejected = Number(part.rejectedQty ?? Math.max(0, sampled - accepted));
        rows.push({
          id: `${task._id}-${part.partKey || idx}`,
          partIndex: idx + 1,
          task,
          part,
          partName: part.partName || `Part #${idx + 1}`,
          deviceName: part.deviceName || '',
          poNumber: part.poNumber || '',
          drawingNumber: part.drawingNumber || '',
          revNumber: part.revNumber || '',
          received,
          vendorName: task.details?.vendorName || task.details?.supplierName || 'Vendor / Line',
          virNumber: task.iirNumber || task.taskCode || 'VIR',
          sampled,
          accepted,
          rejected,
          disposition: part.disposition || 'Accepted',
          rejectionReason: part.rejectionReason || '',
          dispatchedAt: part.dispatchedAt || task.updatedAt || task.createdAt || '',
          dispatchedByName:
            part.dispatchedByName ||
            task.assignee?.name ||
            task.iirReport?.inspectorName ||
            'QC Inspector',
          dispatchApproved: Boolean(part.dispatchApproved),
          dispatchUpdatedAt: part.dispatchUpdatedAt || null,
          dispatchUpdatedByName: part.dispatchUpdatedByName || '',
          dispatchNotes: part.dispatchNotes || '',
        });
      });
    }

    rows.sort((a, b) => new Date(b.dispatchedAt || 0) - new Date(a.dispatchedAt || 0));
    return rows;
  }, [tasks]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dispatchEntries.filter((entry) => {
      if (statusFilter !== 'All' && getDispatchBucket(entry) !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        entry.partName,
        entry.deviceName,
        entry.poNumber,
        entry.drawingNumber,
        entry.revNumber,
        entry.vendorName,
        entry.virNumber,
        entry.task.taskCode,
        entry.task.title,
        entry.disposition,
        entry.rejectionReason,
        entry.dispatchedByName,
        entry.dispatchNotes,
        entry.dispatchUpdatedByName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [dispatchEntries, search, statusFilter]);

  const stats = useMemo(() => {
    const totalParts = dispatchEntries.length;
    const pendingCount = dispatchEntries.filter(
      (item) => getDispatchBucket(item) === 'Pending for Dispatch Status Update'
    ).length;
    const approvedCount = dispatchEntries.filter(
      (item) => getDispatchBucket(item) === 'Dispatch Approved'
    ).length;
    return { totalParts, pendingCount, approvedCount };
  }, [dispatchEntries]);

  const timelineTask = useMemo(
    () => tasks.find((item) => item._id === timelineTaskId) || null,
    [tasks, timelineTaskId]
  );
  const tabIndicator = useSlidingTabIndicator(filterTabsRef, statusFilter);
  const flipOrderKey = filteredEntries.map((item) => item.id).join('|');
  useFlipListAnimation(cardsGridRef, flipOrderKey);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, search]);

  const paginatedEntries = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredEntries.length / REGISTER_PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * REGISTER_PAGE_SIZE;
    return filteredEntries.slice(start, start + REGISTER_PAGE_SIZE);
  }, [filteredEntries, currentPage]);

  return (
    <section className="kb-shell" aria-label="Dispatch Register">
      <div className="tm-sticky-header">
        <div className="kb-header-bar">
          <div className="kb-brand-title">
            <span className="kb-brand-square" aria-hidden="true">
              <Truck size={18} strokeWidth={2} color="#ffffff" />
            </span>
            <div className="tm-header-copy">
              <div className="tm-header-title-row">
                <h1>Dispatch Register</h1>
                <span className="tm-header-count-pill">{dispatchEntries.length}</span>
                {(loading || syncing || isSyncing) && (
                  <SyncStatusBadge label="Syncing..." />
                )}
              </div>
              <p className="tm-header-subtitle">
                Vendor-line Inspection (VIR) parts approved for dispatch, including accepted/rejected
                quantities, dispositions, and inspection sign-off status.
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
                aria-label="Search dispatch register"
                placeholder="Search part, device, VIR #, vendor, inspector..."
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
          ariaLabel="Filter dispatch records by status"
          style={{ marginBottom: 0 }}
        >
          {DISPATCH_FILTERS.map((st) => {
            const active = statusFilter === st;
            const count =
              st === 'All'
                ? dispatchEntries.length
                : dispatchEntries.filter((entry) => getDispatchBucket(entry) === st).length;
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

      <div className="iir-summary-strip" aria-label="Dispatch summary">
        <div className="iir-summary-card">
          <span>Dispatched Parts</span>
          <strong>
            <AnimatedNumber value={stats.totalParts} />
          </strong>
        </div>
        <div className="iir-summary-card">
          <span>Pending Status Update</span>
          <strong>
            <AnimatedNumber value={stats.pendingCount} />
          </strong>
        </div>
        <div className="iir-summary-card is-pass">
          <span>Dispatch Approved</span>
          <strong>
            <AnimatedNumber value={stats.approvedCount} />
          </strong>
        </div>
      </div>

      {loading || isSyncing ? (
        <TasksSkeletonGrid count={6} label="Loading dispatch register" />
      ) : filteredEntries.length === 0 ? (
        <div className="empty-state">
          <span>
            {search.trim() || statusFilter !== 'All'
              ? 'No dispatch records match your current filter.'
              : 'No parts moved to Approved for Dispatch yet. Enter Part Summary & Disposition in a Vendor-line Inspection (VIR) and click Move to Approved for Dispatch.'}
          </span>
        </div>
      ) : (
        <div ref={cardsGridRef} className="kb-cards-grid qms-slide-forward">
          {paginatedEntries.map((entry) => {
            const { task } = entry;
            const bucket = getDispatchBucket(entry);
            const isDispatchApproved = bucket === 'Dispatch Approved';
            const canApproveDispatch =
              !isDispatchApproved &&
              Boolean(onApproveDispatchStatus) &&
              (isTaskAssignee(task, currentUser) ||
                ['QC Manager', 'Administration'].includes(currentUser?.role));

            return (
              <article
                key={entry.id}
                data-flip-id={entry.id}
                className="kb-card stage-complete qms-expand-card"
                aria-label={`${entry.partName} ${entry.virNumber}`}
              >
                <div className="kb-card-top">
                  <div className="kb-pill-group" style={{ flexWrap: 'wrap' }}>
                    <span className="tm-cat-pill">
                      <Truck size={11} strokeWidth={2} aria-hidden="true" />
                      <span>Approved for Dispatch</span>
                    </span>
                    <span className="tm-iir-badge">{entry.virNumber}</span>
                    {task.taskCode && <span className="kb-code-pill">{task.taskCode}</span>}
                  </div>
                  <span className={`kb-status-pill ${isDispatchApproved ? 'is-complete' : 'is-review'}`}>
                    {isDispatchApproved ? 'Dispatch Approved' : 'Pending Dispatch Update'}
                  </span>
                </div>

                <h3 className="kb-card-title">
                  {entry.partName}
                  {entry.deviceName ? ` — ${entry.deviceName}` : ''}
                </h3>
                <p className="kb-card-sub">
                  {task.title || 'Vendor-line Inspection'} · Part #{entry.partIndex}
                </p>

                <div className="kb-details-box">
                  <div className="kb-details-grid">
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">Vendor / Line</span>
                      <span className="kb-detail-value">{entry.vendorName}</span>
                    </div>
                    {entry.poNumber && (
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">PO Number</span>
                        <span className="kb-detail-value">{entry.poNumber}</span>
                      </div>
                    )}
                    {(entry.drawingNumber || entry.revNumber) && (
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">Drawing / Rev</span>
                        <span className="kb-detail-value">
                          {entry.drawingNumber || '—'}
                          {entry.revNumber ? ` (${entry.revNumber})` : ''}
                        </span>
                      </div>
                    )}
                    {entry.received > 0 && (
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">Received Qty</span>
                        <span className="kb-detail-value">{entry.received} pcs</span>
                      </div>
                    )}
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">Dispatched / Accepted</span>
                      <span className="kb-detail-value">
                        {entry.accepted} / {entry.sampled} pcs
                        {entry.rejected > 0 ? ` (${entry.rejected} rej)` : ''}
                      </span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">Disposition</span>
                      <span className="kb-detail-value">{entry.disposition}</span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">Dispatched Date</span>
                      <span className="kb-detail-value">{formatShortDate(entry.dispatchedAt)}</span>
                    </div>
                    {entry.rejectionReason && (
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">Rejection Reason</span>
                        <span className="kb-detail-value">{entry.rejectionReason}</span>
                      </div>
                    )}
                    {isDispatchApproved && (
                      <div className="kb-detail-item">
                        <span className="kb-detail-label">Dispatch Update</span>
                        <span className="kb-detail-value">
                          {entry.dispatchNotes || 'Approved'}
                          {entry.dispatchUpdatedByName ? ` · by ${entry.dispatchUpdatedByName}` : ''}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="kb-card-bottom">
                  {canApproveDispatch && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
                      <button
                        type="button"
                        className="kb-advance-btn is-complete"
                        title="Update dispatch details and approve dispatch status"
                        onClick={() => {
                          setDispatchModalEntry(entry);
                          setDispatchNotesInput('');
                        }}
                      >
                        <CheckCircle2 size={12} strokeWidth={1.9} aria-hidden="true" />
                        <span>Update &amp; Approve Dispatch</span>
                      </button>
                    </div>
                  )}

                  <div className="kb-card-footer">
                    <div className="kb-assignee" title={`Dispatched by ${entry.dispatchedByName}`}>
                      <span className="kb-assignee-avatar">
                        {getInitials(entry.dispatchedByName)}
                      </span>
                      <span className="kb-assignee-name">{entry.dispatchedByName}</span>
                    </div>

                    <div className="kb-footer-right">
                      <button
                        type="button"
                        className="kb-advance-btn"
                        title="View VIR overview and activity timeline"
                        onClick={() => setTimelineTaskId(task._id)}
                      >
                        <Clock size={12} strokeWidth={1.85} aria-hidden="true" />
                        <span>Timeline</span>
                      </button>

                      {(task.iirNumber || task.iirReport) && (
                        <button
                          type="button"
                          className="kb-advance-btn"
                          title="Download VIR PDF"
                          onClick={() => downloadIirPdfReport(task)}
                        >
                          <FileDown size={12} strokeWidth={1.85} aria-hidden="true" />
                          <span>PDF</span>
                        </button>
                      )}

                      {onOpenIir && (
                        <button
                          type="button"
                          className="kb-advance-btn is-view-iir"
                          title="Open VIR Inspection Sheet"
                          onClick={() => onOpenIir(task)}
                        >
                          <ClipboardCheck size={12} strokeWidth={1.85} aria-hidden="true" />
                          <span>Open VIR</span>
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
          totalItems={filteredEntries.length}
          currentPage={currentPage}
          itemLabel="dispatches"
          onPageChange={(page) => {
            setCurrentPage(page);
            triggerSync();
          }}
        />
      )}

      <TaskTimelineModal
        task={timelineTask}
        onDownloadPdf={downloadIirPdfReport}
        onClose={() => setTimelineTaskId('')}
        onOpenIir={onOpenIir}
      />

      {dispatchModalEntry && (
        <Modal
          isOpen
          onClose={() => {
            if (!submittingDispatch) setDispatchModalEntry(null);
          }}
          title="Update & Approve Dispatch Status"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!onApproveDispatchStatus || submittingDispatch) return;
              const confirmed = await confirmAction({
                title: 'Approve Dispatch Status',
                message: `Confirm dispatch update and approve "${dispatchModalEntry.partName}" (${dispatchModalEntry.virNumber})?`,
                confirmLabel: 'Approve Dispatch',
                tone: 'primary',
              });
              if (!confirmed) return;
              setSubmittingDispatch(true);
              try {
                await onApproveDispatchStatus(
                  dispatchModalEntry.task._id,
                  dispatchModalEntry.part.partKey,
                  { dispatchNotes: dispatchNotesInput.trim() }
                );
                setDispatchModalEntry(null);
                setDispatchNotesInput('');
              } finally {
                setSubmittingDispatch(false);
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#475569' }}>
              Part: <strong>{dispatchModalEntry.partName}</strong>
              {dispatchModalEntry.deviceName ? ` (${dispatchModalEntry.deviceName})` : ''} ·{' '}
              <strong>{dispatchModalEntry.virNumber}</strong>
            </p>
            <div className="iir-cell-field">
              <label htmlFor="dispatch-update-notes">
                Dispatch Update Details (DC / Courier / Vehicle / Notes)
              </label>
              <textarea
                id="dispatch-update-notes"
                rows={3}
                disabled={submittingDispatch}
                placeholder="e.g. Dispatched via BlueDart AWB #123456, DC-089"
                value={dispatchNotesInput}
                onChange={(e) => setDispatchNotesInput(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={submittingDispatch}
                onClick={() => setDispatchModalEntry(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary tm-btn-icon"
                disabled={submittingDispatch}
              >
                <CheckCircle2 size={14} strokeWidth={1.9} aria-hidden="true" />
                <span>{submittingDispatch ? 'Approving...' : 'Approve Dispatch Status'}</span>
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
