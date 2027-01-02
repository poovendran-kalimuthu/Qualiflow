import { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Megaphone,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { SlidingTabList } from './ui/SlidingTabList.jsx';

const CATEGORIES = [
  'Quality Alert',
  'General Notice',
  'SOP / Policy Update',
  'Maintenance / Downtime',
  'Safety / Compliance',
];

const PRIORITIES = ['Info', 'Important', 'Critical'];

const TARGET_ROLE_OPTIONS = [
  'All',
  'QC Manager',
  'QC Engineer',
  'QC Engineer Vendor Line',
  'QC Inspector',
  'Tester',
  'Customer Support Manager (CSM)',
  'Current Product Support Manager (CPSM)',
  'Administration',
];

const STATUS_TABS = ['All', 'Pending Ack', 'Acknowledged', 'Archived'];

function fmtDateTime(val) {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val).slice(0, 16);
  return dt.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function normalizeEmail(email = '') {
  return String(email || '').trim().toLowerCase();
}

function getPriorityClass(priority = 'Important') {
  if (priority === 'Critical') return 'is-critical';
  if (priority === 'Important') return 'is-important';
  return 'is-info';
}

/**
 * Announcements Module (/announcements):
 * Displays all active, acknowledged, and archived broadcasts, receipt tracking,
 * and allows QC Manager / Administration to publish new mandatory announcements.
 */
export default function AnnouncementsPanel({
  user,
  announcements = [],
  loading = false,
  onCreateAnnouncement,
  onUpdateAnnouncement,
  onAcknowledgeAnnouncement,
  onToggleStatus,
  onDeleteAnnouncement,
}) {
  const [filterTab, setFilterTab] = useState('All');
  const [search, setSearch] = useState('');
  const [showComposer, setShowComposer] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [expandedAckIds, setExpandedAckIds] = useState({});

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [priority, setPriority] = useState('Important');
  const [targetRoles, setTargetRoles] = useState(['All']);
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const userEmail = normalizeEmail(user?.email);
  const canManage = ['Administration', 'QC Manager'].includes(user?.role);

  function hasUserAck(item) {
    return (
      Array.isArray(item?.acknowledgements) &&
      item.acknowledgements.some((a) => normalizeEmail(a.userEmail) === userEmail)
    );
  }

  function toggleTargetRole(roleName) {
    if (roleName === 'All') {
      setTargetRoles(['All']);
      return;
    }
    setTargetRoles((prev) => {
      const withoutAll = prev.filter((r) => r !== 'All');
      const exists = withoutAll.includes(roleName);
      const next = exists
        ? withoutAll.filter((r) => r !== roleName)
        : [...withoutAll, roleName];
      return next.length === 0 ? ['All'] : next;
    });
  }

  const pendingAckCount = useMemo(
    () => announcements.filter((a) => a.active && !hasUserAck(a)).length,
    [announcements, userEmail]
  );

  const acknowledgedCount = useMemo(
    () => announcements.filter((a) => hasUserAck(a)).length,
    [announcements, userEmail]
  );

  const archivedCount = useMemo(
    () => announcements.filter((a) => !a.active).length,
    [announcements]
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return announcements.filter((item) => {
      const acked = hasUserAck(item);
      if (filterTab === 'Pending Ack' && (!item.active || acked)) return false;
      if (filterTab === 'Acknowledged' && !acked) return false;
      if (filterTab === 'Archived' && item.active) return false;
      if (!term) return true;
      return (
        (item.announcementNumber || '').toLowerCase().includes(term) ||
        (item.title || '').toLowerCase().includes(term) ||
        (item.message || '').toLowerCase().includes(term) ||
        (item.category || '').toLowerCase().includes(term) ||
        (item.createdByName || '').toLowerCase().includes(term)
      );
    });
  }, [announcements, filterTab, search, userEmail]);

  function resetComposer() {
    setEditingId('');
    setTitle('');
    setCategory(CATEGORIES[0]);
    setPriority('Important');
    setTargetRoles(['All']);
    setMessage('');
    setFormError('');
  }

  function startEditAnnouncement(item) {
    setEditingId(item._id || '');
    setTitle(item.title || '');
    setCategory(CATEGORIES.includes(item.category) ? item.category : CATEGORIES[0]);
    setPriority(PRIORITIES.includes(item.priority) ? item.priority : 'Important');
    setTargetRoles(
      Array.isArray(item.targetRoles) && item.targetRoles.length > 0 ? item.targetRoles : ['All']
    );
    setMessage(item.message || '');
    setFormError('');
    setShowComposer(true);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function handlePublish(e) {
    e.preventDefault();
    setFormError('');
    if (!title.trim() || !message.trim()) {
      setFormError('Title and Announcement message are required.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        title: title.trim(),
        category,
        priority,
        targetRoles,
        message: message.trim(),
      };
      if (editingId && onUpdateAnnouncement) {
        await onUpdateAnnouncement(editingId, payload);
      } else {
        await onCreateAnnouncement(payload);
      }
      resetComposer();
      setShowComposer(false);
    } catch (err) {
      setFormError(err.message || 'Unable to save announcement.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className="panel announcements-shell section-transition"
      aria-label="Announcements & Broadcasts"
    >
      {/* Header */}
      <div className="panel-header ncr-header-bar">
        <div>
          <div className="iir-band-title">
            <Megaphone
              size={20}
              strokeWidth={1.9}
              style={{ color: '#4f46e5' }}
              aria-hidden="true"
            />
            <h2>Announcements &amp; Broadcasts</h2>
            <span className="iir-count-tag">{announcements.length}</span>
            {pendingAckCount > 0 && (
              <span className="iir-balance-pill is-warn">
                {pendingAckCount} pending acknowledgement
              </span>
            )}
          </div>
          <p className="panel-subtitle">
            Official quality alerts, SOP notices, and operational announcements. Acknowledged notices
            remain archived here for reference.
          </p>
        </div>

        <div className="kb-header-right">
          {loading && <SyncStatusBadge label="Syncing announcements..." />}

          <div className="kb-search-box">
            <span className="kb-search-icon" aria-hidden="true">
              <Search size={15} strokeWidth={1.75} />
            </span>
            <input
              type="search"
              autoComplete="off"
              aria-label="Search announcements"
              placeholder="Search ANN #, title, message..."
              value={search}
              disabled={loading}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {canManage && (
            <button
              type="button"
              className="btn btn-primary cmp-register-btn"
              onClick={() => setShowComposer((prev) => !prev)}
            >
              <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
              <span>{showComposer ? 'Close Composer' : 'New Announcement'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Publish Composer for QC Manager / Administration */}
      {canManage && showComposer && (
        <form className="ann-composer-card section-transition" onSubmit={handlePublish}>
          <div className="ann-composer-head">
            <div>
              <h3>{editingId ? 'Edit Announcement' : 'Publish Mandatory Announcement'}</h3>
              <p className="panel-subtitle" style={{ margin: '2px 0 0' }}>
                Broadcasts appear as a blocking modal across targeted sessions until acknowledged.
              </p>
            </div>
            <button
              type="button"
              className="modal-close-icon-btn"
              aria-label="Close composer"
              onClick={() => setShowComposer(false)}
            >
              <X size={16} />
            </button>
          </div>

          {formError && (
            <div className="alert" role="alert">
              {formError}
            </div>
          )}

          <div className="cmp-reg-grid-3">
            <div className="tm-field cmp-span-2-3">
              <label htmlFor="ann-title">Announcement Title *</label>
              <input
                id="ann-title"
                type="text"
                placeholder="e.g. Updated Final QC Checksheet Rev 3.2 Effective Immediately"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="tm-field">
              <label htmlFor="ann-cat">Category</label>
              <select
                id="ann-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="tm-field">
              <label>Priority *</label>
              <div className="cmp-pill-row" role="group" aria-label="Priority">
                {PRIORITIES.map((pr) => (
                  <button
                    key={pr}
                    type="button"
                    className={`cmp-pill-btn ${priority === pr ? 'active' : ''}`}
                    onClick={() => setPriority(pr)}
                  >
                    {pr}
                  </button>
                ))}
              </div>
            </div>

            <div className="tm-field cmp-span-2-3">
              <label>Target Audience *</label>
              <div className="cmp-pill-row" role="group" aria-label="Target Roles">
                {TARGET_ROLE_OPTIONS.map((roleOpt) => (
                  <button
                    key={roleOpt}
                    type="button"
                    className={`cmp-pill-btn ${targetRoles.includes(roleOpt) ? 'active' : ''}`}
                    onClick={() => toggleTargetRole(roleOpt)}
                  >
                    {roleOpt === 'All' ? 'All Roles' : roleOpt}
                  </button>
                ))}
              </div>
            </div>

            <div className="tm-field cmp-span-all">
              <label htmlFor="ann-message">Announcement Message *</label>
              <textarea
                id="ann-message"
                rows={4}
                placeholder="Write clear instructions, quality alerts, or procedural updates..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="ann-composer-footer">
            <button
              type="button"
              className="btn btn-outline"
              disabled={submitting}
              onClick={() => {
                resetComposer();
                setShowComposer(false);
              }}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary cmp-submit-page-btn" disabled={submitting}>
              <Megaphone size={15} strokeWidth={2} aria-hidden="true" />
              <span>
                {submitting
                  ? editingId
                    ? 'Saving...'
                    : 'Publishing...'
                  : editingId
                    ? 'Save Changes'
                    : 'Broadcast Announcement'}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* Filter Tabs */}
      <SlidingTabList
        activeKey={filterTab}
        className="ncr-filter-row"
        ariaLabel="Filter announcements"
      >
        {STATUS_TABS.map((tab) => {
          const active = filterTab === tab;
          const count =
            tab === 'All'
              ? announcements.length
              : tab === 'Pending Ack'
                ? pendingAckCount
                : tab === 'Acknowledged'
                  ? acknowledgedCount
                  : archivedCount;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={active}
              className={`ncr-filter-tab ${active ? 'is-active' : ''}`}
              onClick={() => setFilterTab(tab)}
            >
              <span>{tab}</span>
              <span className="ncr-filter-count">{count}</span>
            </button>
          );
        })}
      </SlidingTabList>

      {/* Announcements List */}
      {loading && announcements.length === 0 ? (
        <TasksSkeletonGrid count={4} label="Loading announcements" />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span>
            {search.trim() || filterTab !== 'All'
              ? 'No announcements match the current filter.'
              : 'No announcements have been published yet.'}
          </span>
        </div>
      ) : (
        <div className="ann-list-stack section-transition">
          {filtered.map((item) => {
            const ackEntry = (item.acknowledgements || []).find(
              (a) => normalizeEmail(a.userEmail) === userEmail
            );
            const totalAcks = Array.isArray(item.acknowledgements)
              ? item.acknowledgements.length
              : 0;
            const isExpanded = Boolean(expandedAckIds[item._id]);
            const targetLabel =
              Array.isArray(item.targetRoles) && item.targetRoles.length > 0
                ? item.targetRoles.join(', ')
                : 'All';

            return (
              <article
                key={item._id}
                className={`ann-feed-card ${!item.active ? 'is-archived' : ''}`}
              >
                <div className="ann-feed-top">
                  <div className="ann-feed-badges">
                    <span className="kb-code-pill">{item.announcementNumber}</span>
                    <span className={`ann-prio-pill ${getPriorityClass(item.priority)}`}>
                      {item.priority || 'Important'}
                    </span>
                    <span className="ann-cat-pill">{item.category || 'General Notice'}</span>
                    <span className="ann-target-pill">
                      {targetLabel === 'All' ? 'All QMS Roles' : targetLabel}
                    </span>
                    {!item.active && (
                      <span className="ann-archived-pill">Archived</span>
                    )}
                  </div>

                  <div className="ann-feed-ack-status">
                    {ackEntry ? (
                      <span className="ann-acked-pill">
                        <CheckCircle2 size={13} strokeWidth={2.2} aria-hidden="true" />
                        <span>Acknowledged · {fmtDateTime(ackEntry.acknowledgedAt)}</span>
                      </span>
                    ) : item.active ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-xs"
                        onClick={() => onAcknowledgeAnnouncement?.(item._id)}
                      >
                        <CheckCircle2 size={13} />
                        <span>Acknowledge</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                <h3 className="ann-feed-title">{item.title}</h3>
                <div className="ann-feed-meta">
                  Broadcast by <strong>{item.createdByName || item.createdByEmail}</strong> (
                  {item.createdByRole || 'Management'}) · {fmtDateTime(item.createdAt)}
                </div>

                <div className="ann-feed-message">{item.message}</div>

                <div className="ann-feed-footer">
                  <button
                    type="button"
                    className="ann-receipt-toggle"
                    onClick={() =>
                      setExpandedAckIds((prev) => ({ ...prev, [item._id]: !prev[item._id] }))
                    }
                  >
                    <Users size={13} strokeWidth={2} aria-hidden="true" />
                    <span>
                      {totalAcks} {totalAcks === 1 ? 'person' : 'people'} acknowledged
                    </span>
                    {totalAcks > 0 &&
                      (isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />)}
                  </button>

                  {canManage && (
                    <div className="ann-manage-actions">
                      <button
                        type="button"
                        className="kb-advance-btn"
                        onClick={() => startEditAnnouncement(item)}
                      >
                        <Pencil size={12} />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        className="kb-advance-btn"
                        onClick={() => onToggleStatus?.(item)}
                      >
                        {item.active ? (
                          <>
                            <Archive size={12} />
                            <span>Archive</span>
                          </>
                        ) : (
                          <>
                            <RotateCcw size={12} />
                            <span>Reactivate</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        className="kb-advance-btn is-danger"
                        onClick={() => onDeleteAnnouncement?.(item)}
                      >
                        <Trash2 size={12} />
                        <span>Delete</span>
                      </button>
                    </div>
                  )}
                </div>

                {isExpanded && totalAcks > 0 && (
                  <div className="ann-receipt-drawer">
                    <div className="ann-receipt-grid">
                      {item.acknowledgements.map((ack, idx) => (
                        <div key={`${ack.userEmail}-${idx}`} className="ann-receipt-row">
                          <div>
                            <strong>{ack.userName || ack.userEmail}</strong>
                            <span className="ann-receipt-role">
                              {ack.userRole ? ` · ${ack.userRole}` : ''}
                            </span>
                          </div>
                          <span className="ann-receipt-time">
                            {fmtDateTime(ack.acknowledgedAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
