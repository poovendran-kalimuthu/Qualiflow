import { useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  ArrowUpRight,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { useFlipListAnimation } from '../utils/animations.js';
import { SlidingTabList } from './ui/SlidingTabList.jsx';

const RECORD_TYPES = [
  'Customer Complaint',
  'Field Failure',
  'Warranty Failure',
  'Installation Failure',
];
const STATUS_TABS = [
  'All',
  'Registered',
  'Under Investigation',
  'R&D Investigation',
  'Assembly Team Review & Implementation',
  'Procurement Team Review & Implementation',
  'CAPA In Progress',
  'Resolved',
  'Closed',
];

const LIFECYCLE_PROGRESS = {
  Registered: 1,
  'Under Investigation': 2,
  'R&D Investigation': 2,
  'Assembly Team Review & Implementation': 2,
  'Procurement Team Review & Implementation': 3,
  'CAPA In Progress': 3,
  Resolved: 4,
  Closed: 4,
};

function fmtDate(val) {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val).slice(0, 10);
  return dt.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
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

function getSeverityTone(severity = 'Medium') {
  const s = String(severity).toLowerCase();
  if (s === 'critical' || s === 'high') return 'is-high';
  if (s === 'low') return 'is-low';
  return 'is-medium';
}

function getStatusTone(status = 'Registered') {
  if (status === 'Resolved' || status === 'Closed') return 'kb-count-complete';
  if (status === 'CAPA In Progress' || status === 'Under Investigation') return 'kb-count-progress';
  return 'kb-count-review';
}

function getDotTone(status = 'Registered') {
  if (status === 'Resolved' || status === 'Closed') return 'kb-dot-complete';
  if (status === 'CAPA In Progress' || status === 'Under Investigation') return 'kb-dot-progress';
  return 'kb-dot-review';
}

/**
 * Field Failure & Customer Complaint Management registry list
 * linking to the full-page Registration workflow and individual per-case pages.
 */
export default function ComplaintsPanel({
  complaints = [],
  currentUser,
  loading = false,
  onOpenRegisterPage,
  onOpenComplaint,
  onDeleteComplaint,
}) {
  const isAdmin = currentUser?.role === 'Administration';
  const [statusFilter, setStatusFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [search, setSearch] = useState('');
  const cardsGridRef = useRef(null);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return complaints.filter((item) => {
      if (statusFilter !== 'All' && item.status !== statusFilter) return false;
      if (typeFilter !== 'All') {
        if (typeFilter === 'Warranty Failure') {
          if (item.recordType !== 'Warranty Failure' && item.recordType !== 'Warranty Return') {
            return false;
          }
        } else if (item.recordType !== typeFilter) {
          return false;
        }
      }
      if (!term) return true;
      return (
        (item.complaintNumber || '').toLowerCase().includes(term) ||
        (item.issueTitle || '').toLowerCase().includes(term) ||
        (item.customerName || '').toLowerCase().includes(term) ||
        (item.siteLocation || '').toLowerCase().includes(term) ||
        (item.reportedPersonName || '').toLowerCase().includes(term) ||
        (item.deviceModel || '').toLowerCase().includes(term) ||
        (item.serialOrBatchNo || '').toLowerCase().includes(term) ||
        (item.productionOrderNo || '').toLowerCase().includes(term) ||
        (item.failureDescription || '').toLowerCase().includes(term) ||
        (item.linkedRef || '').toLowerCase().includes(term)
      );
    });
  }, [complaints, statusFilter, typeFilter, search]);

  const activeCount = useMemo(
    () => complaints.filter((c) => c.status !== 'Resolved' && c.status !== 'Closed').length,
    [complaints]
  );
  const flipOrderKey = filtered.map((c) => c._id).join('|');
  useFlipListAnimation(cardsGridRef, flipOrderKey);
  const criticalHighCount = useMemo(
    () =>
      complaints.filter(
        (c) =>
          (c.severity === 'Critical' || c.severity === 'High') &&
          c.status !== 'Resolved' &&
          c.status !== 'Closed'
      ).length,
    [complaints]
  );
  const affectedUnitsTotal = useMemo(
    () => complaints.reduce((acc, c) => acc + Number(c.affectedQty || 0), 0),
    [complaints]
  );
  const resolutionRate = useMemo(() => {
    if (complaints.length === 0) return 100;
    const closed = complaints.filter((c) => c.status === 'Resolved' || c.status === 'Closed').length;
    return Math.round((closed / complaints.length) * 100);
  }, [complaints]);

  return (
    <section
      className="panel complaints-shell section-transition"
      aria-label="Field Failure & Complaint Management"
    >
      {/* Header */}
      <div className="panel-header ncr-header-bar">
        <div>
          <div className="iir-band-title">
            <AlertOctagon
              size={20}
              strokeWidth={1.9}
              style={{ color: '#e11d48' }}
              aria-hidden="true"
            />
            <h2>Field Failure &amp; Complaint Management</h2>
            <span className="iir-count-tag">{complaints.length}</span>
            {activeCount > 0 && (
              <span className="iir-balance-pill is-warn">{activeCount} open</span>
            )}
          </div>
          <p className="panel-subtitle">
            Register customer complaints, field &amp; installation failures, open individual case
            workspaces for RCA &amp; CAPA, and track closure.
          </p>
        </div>

        <div className="kb-header-right">
          {loading && <SyncStatusBadge label="Syncing complaints..." />}

          <div className="kb-search-box">
            <span className="kb-search-icon" aria-hidden="true">
              <Search size={15} strokeWidth={1.75} />
            </span>
            <input
              type="search"
              autoComplete="off"
              aria-label="Search complaints"
              placeholder="Search CMP #, title, customer, product..."
              value={search}
              disabled={loading}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <button
            type="button"
            className="btn btn-primary cmp-register-btn qms-expand-btn"
            onClick={() => onOpenRegisterPage?.()}
          >
            <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
            <span>Register Complaint</span>
            <span className="qms-expand-btn-extra">· New Case</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Strip */}
      <div className="cmp-kpi-grid">
        <div className="cmp-kpi-card">
          <div className="cmp-kpi-label">Active / Open Cases</div>
          <div className="cmp-kpi-val">{activeCount}</div>
          <div className="cmp-kpi-sub">{complaints.length} total logged</div>
        </div>
        <div className="cmp-kpi-card">
          <div className="cmp-kpi-label">Critical / High Severity</div>
          <div className="cmp-kpi-val is-danger">{criticalHighCount}</div>
          <div className="cmp-kpi-sub">Open high-impact failures</div>
        </div>
        <div className="cmp-kpi-card">
          <div className="cmp-kpi-label">Affected Units</div>
          <div className="cmp-kpi-val">{affectedUnitsTotal}</div>
          <div className="cmp-kpi-sub">Units reported across cases</div>
        </div>
        <div className="cmp-kpi-card">
          <div className="cmp-kpi-label">Resolution Rate</div>
          <div className="cmp-kpi-val is-ok">{resolutionRate}%</div>
          <div className="cmp-kpi-sub">Resolved or closed cases</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="support-filters-bar">
        <SlidingTabList
          activeKey={statusFilter}
          className="ncr-filter-row"
          ariaLabel="Filter complaints by status"
        >
          {STATUS_TABS.map((st) => {
            const active = statusFilter === st;
            const count =
              st === 'All'
                ? complaints.length
                : complaints.filter((c) => c.status === st).length;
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
        </SlidingTabList>

        <div className="support-channel-pills">
          {['All', ...RECORD_TYPES].map((rt) => (
            <button
              key={rt}
              type="button"
              className={`support-chip-btn ${typeFilter === rt ? 'is-active' : ''}`}
              onClick={() => setTypeFilter(rt)}
            >
              {rt === 'All' ? 'All Types' : rt}
            </button>
          ))}
        </div>
      </div>

      {/* Clean Cards Grid */}
      {loading && complaints.length === 0 ? (
        <TasksSkeletonGrid count={6} label="Loading complaints" />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span>
            {search.trim() || statusFilter !== 'All' || typeFilter !== 'All'
              ? 'No field failure or complaint records match your current filter.'
              : 'No complaints or field failures registered yet. Click "Register Complaint" to log the first record.'}
          </span>
        </div>
      ) : (
        <div ref={cardsGridRef} className="kb-cards-grid section-transition">
          {filtered.map((item) => {
            const progressStep = LIFECYCLE_PROGRESS[item.status] || 1;
            const isClosedOrResolved = item.status === 'Resolved' || item.status === 'Closed';
            const ownerName =
              item.assignedToName || item.registeredByName || item.registeredByEmail || 'QA Team';
            const cardHeadline =
              item.issueTitle || `${item.deviceModel} — ${item.customerName}`;

            return (
              <article
                key={item._id}
                data-flip-id={item._id}
                className="kb-card qms-expand-card"
              >
                <div className="kb-card-top">
                  <div className="kb-card-tags">
                    <span className="cmp-type-pill">{item.recordType}</span>
                    <span className={`dash-prio-pill ${getSeverityTone(item.severity)}`}>
                      {item.severity}
                    </span>
                    <span className={`kb-status-pill ${getStatusTone(item.status)}`}>
                      <span className={`kb-col-dot ${getDotTone(item.status)}`} />
                      <span>{item.status}</span>
                    </span>
                  </div>
                  <span className="kb-code-pill">{item.complaintNumber}</span>
                </div>

                <h3 className="kb-card-title" title={cardHeadline}>
                  {cardHeadline}
                </h3>

                <div className="cmp-card-snippet">{item.failureDescription}</div>

                <div className="kb-details-box">
                  <div className="kb-details-grid">
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">Customer / Site</span>
                      <span className="kb-detail-value">
                        {item.customerName}
                        {item.siteLocation ? ` (${item.siteLocation})` : ''}
                      </span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">Product &amp; Qty</span>
                      <span className="kb-detail-value">
                        {item.deviceModel} ({item.affectedQty})
                      </span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">Reported By</span>
                      <span className="kb-detail-value">
                        {item.reportedPersonName || item.issueReportedBy || 'Customer'}
                      </span>
                    </div>
                    <div className="kb-detail-item">
                      <span className="kb-detail-label">Condition / Occur.</span>
                      <span className="kb-detail-value">
                        {item.workingCondition || item.failureOccurrence || item.defectCategory}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="kb-card-bottom">
                  <div className="kb-progress-block">
                    <div className="kb-progress-header">
                      <span>
                        Resolution <strong>{progressStep}/4</strong>
                      </span>
                      <span>{fmtDate(item.failureDate || item.createdAt)}</span>
                    </div>
                    <div className="kb-progress-segments">
                      {[1, 2, 3, 4].map((seg) => (
                        <span
                          key={seg}
                          className={`kb-progress-bar ${
                            seg <= progressStep
                              ? `is-filled ${
                                  isClosedOrResolved
                                    ? 'stage-complete'
                                    : progressStep >= 2
                                      ? 'stage-progress'
                                      : 'stage-review'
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
                      {isAdmin && onDeleteComplaint && (
                        <button
                          type="button"
                          className="kb-advance-btn is-reject"
                          title={`Delete complaint ${item.complaintNumber}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteComplaint(item._id, item.complaintNumber);
                          }}
                        >
                          <Trash2 size={12} strokeWidth={1.9} aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="kb-advance-btn is-view-iir"
                        onClick={() => onOpenComplaint?.(item)}
                      >
                        <span>Open Case</span>
                        <ArrowUpRight size={12} strokeWidth={2} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
