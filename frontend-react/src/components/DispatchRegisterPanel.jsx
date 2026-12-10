import { useMemo, useRef, useState } from 'react';
import { ClipboardCheck, Clock, FileDown, Search, Truck } from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { TaskTimelineModal } from './TaskTimelineOverview.jsx';
import { downloadIirPdfReport } from '../utils/iirPdfReport.js';
import {
  AnimatedNumber,
  useFlipListAnimation,
  useSlidingTabIndicator,
} from '../utils/animations.js';

const DISPATCH_FILTERS = ['All', 'Closed VIR', 'Pending VIR Approval'];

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
  return entry.task?.status === 'Complete' ? 'Closed VIR' : 'Pending VIR Approval';
}

export default function DispatchRegisterPanel({
  tasks = [],
  loading = false,
  onOpenIir,
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [timelineTaskId, setTimelineTaskId] = useState('');
  const filterTabsRef = useRef(null);
  const cardsGridRef = useRef(null);

  const dispatchEntries = useMemo(() => {
    const rows = [];
    for (const task of tasks) {
      if (task?.category !== 'Vendor-line Inspection') continue;
      const parts = Array.isArray(task?.iirReport?.virParts) ? task.iirReport.virParts : [];
      parts.forEach((part, idx) => {
        if (!part?.approvedForDispatch) return;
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
        entry.vendorName,
        entry.virNumber,
        entry.task.taskCode,
        entry.task.title,
        entry.disposition,
        entry.rejectionReason,
        entry.dispatchedByName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [dispatchEntries, search, statusFilter]);

  const stats = useMemo(() => {
    const totalParts = dispatchEntries.length;
    const closedVirCount = dispatchEntries.filter(
      (item) => getDispatchBucket(item) === 'Closed VIR'
    ).length;
    return { totalParts, closedVirCount };
  }, [dispatchEntries]);

  const timelineTask = useMemo(
    () => tasks.find((item) => item._id === timelineTaskId) || null,
    [tasks, timelineTaskId]
  );
  const tabIndicator = useSlidingTabIndicator(filterTabsRef, statusFilter);
  const flipOrderKey = filteredEntries.map((item) => item.id).join('|');
  useFlipListAnimation(cardsGridRef, flipOrderKey);

  return (
    <section className="panel" aria-label="Dispatch Register">
      <div className="panel-header ncr-header-bar">
        <div>
          <div className="iir-band-title">
            <h2>Dispatch Register</h2>
            <span className="iir-count-tag">{dispatchEntries.length}</span>
          </div>
          <p className="panel-subtitle">
            Vendor-line Inspection (VIR) parts approved for dispatch, including accepted/rejected
            quantities, dispositions, and inspection sign-off status.
          </p>
        </div>

        <div className="kb-header-right">
          {loading && <SyncStatusBadge label="Syncing dispatch records..." />}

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

      <div className="iir-summary-strip" aria-label="Dispatch summary">
        <div className="iir-summary-card">
          <span>Dispatched Parts</span>
          <strong>
            <AnimatedNumber value={stats.totalParts} />
          </strong>
        </div>
        <div className="iir-summary-card">
          <span>Closed VIR</span>
          <strong>
            <AnimatedNumber value={stats.closedVirCount} />
          </strong>
        </div>
      </div>

      <div
        ref={filterTabsRef}
        className="ncr-filter-row qms-sliding-tablist"
        role="tablist"
        aria-label="Filter dispatch records by status"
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
              onClick={() => setStatusFilter(st)}
            >
              <span>{st}</span>
              <span className="ncr-filter-count">{count}</span>
            </button>
          );
        })}
        {tabIndicator.ready && (
          <span
            className="qms-tab-indicator"
            aria-hidden="true"
            style={{
              width: `${tabIndicator.width}px`,
              transform: `translate3d(${tabIndicator.left}px, ${tabIndicator.top}px, 0)`,
            }}
          />
        )}
      </div>

      {loading ? (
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
          {filteredEntries.map((entry) => {
            const { task } = entry;
            const bucket = getDispatchBucket(entry);
            const virClosed = bucket === 'Closed VIR';

            return (
              <article
                key={entry.id}
                data-flip-id={entry.id}
                className="kb-card stage-complete qms-expand-card"
                aria-label={`${entry.partName} ${entry.virNumber}`}
              >
                <div className="kb-card-top">
                  <div className="kb-pill-group">
                    <span className="tm-cat-pill">
                      <Truck size={11} strokeWidth={2} aria-hidden="true" />
                      <span>Approved for Dispatch</span>
                    </span>
                    <span className="tm-iir-badge">{entry.virNumber}</span>
                    {task.taskCode && <span className="kb-code-pill">{task.taskCode}</span>}
                  </div>
                  <span className={`kb-status-pill ${virClosed ? 'is-complete' : 'is-review'}`}>
                    {bucket}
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
                  </div>
                </div>

                <div className="kb-card-bottom">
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

      <TaskTimelineModal
        task={timelineTask}
        onDownloadPdf={downloadIirPdfReport}
        onClose={() => setTimelineTaskId('')}
        onOpenIir={onOpenIir}
      />
    </section>
  );
}
