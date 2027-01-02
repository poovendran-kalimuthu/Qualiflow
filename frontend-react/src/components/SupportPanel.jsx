import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  LifeBuoy,
  MessageSquare,
  Plus,
  Search,
  Send,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { SlidingTabList } from './ui/SlidingTabList.jsx';

const SUPPORT_CATEGORIES = [
  'Task / Inspection Workflow',
  'RBAC / Access Request',
  'PDF / Report Issue',
  'Account / Password',
  'Bug / UI Feedback',
  'Other',
];

const SUPPORT_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const STATUS_TABS = ['All', 'Open', 'In Progress', 'Resolved', 'Closed'];

function getInitials(name = 'Q') {
  return String(name || 'Q')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function fmtStamp(val) {
  if (!val) return '';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val).slice(0, 16);
  return dt.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusClass(status = 'Open') {
  if (status === 'Resolved' || status === 'Closed') return 'is-complete';
  if (status === 'In Progress') return 'is-progress';
  return 'is-warn';
}

function priorityClass(priority = 'Medium') {
  const p = String(priority).toLowerCase();
  if (p === 'urgent' || p === 'high') return 'is-high';
  if (p === 'low') return 'is-low';
  return 'is-medium';
}

/**
 * Team & Administration Support Center supporting ticket submission,
 * channel routing (`Administration` vs `Team`), live replies, and resolution controls.
 */
export default function SupportPanel({
  user,
  tickets = [],
  loading = false,
  onCreateTicket,
  onReplyTicket,
  onUpdateStatus,
}) {
  const [statusFilter, setStatusFilter] = useState('All');
  const [channelFilter, setChannelFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(SUPPORT_CATEGORIES[0]);
  const [priority, setPriority] = useState('Medium');
  const [audience, setAudience] = useState(
    user?.role === 'Administration' ? 'Team' : 'Administration'
  );
  const [linkedRef, setLinkedRef] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const userEmail = String(user?.email || '').trim().toLowerCase();
  const isAdmin = user?.role === 'Administration';
  const isManager = user?.role === 'QC Manager';

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return tickets.filter((item) => {
      if (statusFilter !== 'All' && item.status !== statusFilter) return false;
      if (channelFilter === 'Administration' && item.audience !== 'Administration') return false;
      if (channelFilter === 'Team' && item.audience !== 'Team') return false;
      if (
        channelFilter === 'Mine' &&
        String(item.createdByEmail || '').toLowerCase() !== userEmail
      ) {
        return false;
      }
      if (!term) return true;
      return (
        (item.ticketNumber || '').toLowerCase().includes(term) ||
        (item.subject || '').toLowerCase().includes(term) ||
        (item.description || '').toLowerCase().includes(term) ||
        (item.category || '').toLowerCase().includes(term) ||
        (item.linkedRef || '').toLowerCase().includes(term) ||
        (item.createdByName || '').toLowerCase().includes(term)
      );
    });
  }, [tickets, statusFilter, channelFilter, search, userEmail]);

  useEffect(() => {
    if (filtered.length === 0) {
      setSelectedId('');
      return;
    }
    if (!selectedId || !filtered.some((t) => t._id === selectedId)) {
      setSelectedId(filtered[0]._id);
    }
  }, [filtered, selectedId]);

  const activeTicket = useMemo(
    () => filtered.find((t) => t._id === selectedId) || filtered[0] || null,
    [filtered, selectedId]
  );

  const openCount = useMemo(
    () => tickets.filter((t) => t.status === 'Open' || t.status === 'In Progress').length,
    [tickets]
  );
  const adminOpenCount = useMemo(
    () =>
      tickets.filter(
        (t) =>
          t.audience === 'Administration' &&
          (t.status === 'Open' || t.status === 'In Progress')
      ).length,
    [tickets]
  );
  const teamOpenCount = useMemo(
    () =>
      tickets.filter(
        (t) => t.audience === 'Team' && (t.status === 'Open' || t.status === 'In Progress')
      ).length,
    [tickets]
  );

  async function handleCreateSubmit(e) {
    e.preventDefault();
    setFormError('');
    if (!subject.trim() || !description.trim()) {
      setFormError('Please enter both a subject and detailed description.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await onCreateTicket({
        subject: subject.trim(),
        description: description.trim(),
        category,
        priority,
        audience,
        linkedRef: linkedRef.trim(),
      });
      setSubject('');
      setDescription('');
      setLinkedRef('');
      setPriority('Medium');
      setShowCreateForm(false);
      if (res?.data?._id) {
        setSelectedId(res.data._id);
      }
    } catch (err) {
      setFormError(err.message || 'Unable to create support ticket.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendReply(e) {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    setReplyBusy(true);
    try {
      await onReplyTicket(activeTicket._id, { message: replyText.trim() });
      setReplyText('');
    } finally {
      setReplyBusy(false);
    }
  }

  async function handleChangeStatus(nextStatus) {
    if (!activeTicket) return;
    setStatusBusy(true);
    try {
      await onUpdateStatus(activeTicket._id, { status: nextStatus });
    } finally {
      setStatusBusy(false);
    }
  }

  const canManageSelected = Boolean(
    activeTicket && (isAdmin || (isManager && activeTicket.audience === 'Team'))
  );
  const isCreatorSelected = Boolean(
    activeTicket && String(activeTicket.createdByEmail || '').toLowerCase() === userEmail
  );

  return (
    <section className="panel support-shell section-transition" aria-label="Support Center">
      {/* Header */}
      <div className="panel-header ncr-header-bar">
        <div>
          <div className="iir-band-title">
            <LifeBuoy size={20} strokeWidth={1.9} style={{ color: '#4f46e5' }} aria-hidden="true" />
            <h2>Support Center</h2>
            <span className="iir-count-tag">{tickets.length}</span>
            {openCount > 0 && (
              <span className="iir-balance-pill is-warn">{openCount} active</span>
            )}
          </div>
          <p className="panel-subtitle">
            {isAdmin
              ? 'Manage Team & Administration support tickets, respond inline, and track resolutions.'
              : 'Raise questions or access requests directly to Administration or the QC Team and track updates.'}
          </p>
        </div>

        <div className="kb-header-right">
          {loading && <SyncStatusBadge label="Syncing tickets..." />}

          <div className="kb-search-box">
            <span className="kb-search-icon" aria-hidden="true">
              <Search size={15} strokeWidth={1.75} />
            </span>
            <input
              type="search"
              autoComplete="off"
              aria-label="Search support tickets"
              placeholder="Search ticket #, subject, ref..."
              value={search}
              disabled={loading}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <button
            type="button"
            className="btn btn-primary support-new-btn"
            onClick={() => setShowCreateForm((prev) => !prev)}
          >
            {showCreateForm ? <X size={15} /> : <Plus size={15} />}
            <span>{showCreateForm ? 'Close Form' : 'New Ticket'}</span>
          </button>
        </div>
      </div>

      {/* Dual Desk Cards: Administration & Team */}
      <div className="support-desk-grid">
        <button
          type="button"
          className={`support-desk-card ${channelFilter === 'Administration' ? 'is-selected' : ''}`}
          onClick={() =>
            setChannelFilter((prev) => (prev === 'Administration' ? 'All' : 'Administration'))
          }
        >
          <div className="support-desk-icon is-admin">
            <Shield size={18} strokeWidth={1.85} aria-hidden="true" />
          </div>
          <div className="support-desk-body">
            <div className="support-desk-title">Administration Desk</div>
            <div className="support-desk-sub">
              RBAC role changes, password resets, task force-delete &amp; system data issues
            </div>
          </div>
          <span className="support-desk-count">{adminOpenCount} open</span>
        </button>

        <button
          type="button"
          className={`support-desk-card ${channelFilter === 'Team' ? 'is-selected' : ''}`}
          onClick={() => setChannelFilter((prev) => (prev === 'Team' ? 'All' : 'Team'))}
        >
          <div className="support-desk-icon is-team">
            <Users size={18} strokeWidth={1.85} aria-hidden="true" />
          </div>
          <div className="support-desk-body">
            <div className="support-desk-title">Team Support Desk</div>
            <div className="support-desk-sub">
              Inspection parameters, NCR / CAPA clarifications, GRN / Order queries &amp; QA ops
            </div>
          </div>
          <span className="support-desk-count">{teamOpenCount} open</span>
        </button>
      </div>

      {/* Collapsible New Ticket Composer */}
      {showCreateForm && (
        <form className="support-compose-card" onSubmit={handleCreateSubmit}>
          <div className="support-compose-head">
            <h3>Submit New Support Ticket</h3>
            <span className="panel-subtitle">
              Submitting as <strong>{user?.name}</strong> ({user?.role})
            </span>
          </div>

          {formError && (
            <div className="auth-error" role="alert" style={{ marginBottom: '12px' }}>
              {formError}
            </div>
          )}

          <div className="support-compose-grid">
            <div className="support-field">
              <label>Route To Desk</label>
              <div className="support-audience-pills" role="radiogroup" aria-label="Target support desk">
                <button
                  type="button"
                  className={`support-aud-btn ${audience === 'Administration' ? 'is-active' : ''}`}
                  onClick={() => setAudience('Administration')}
                >
                  <Shield size={14} />
                  <span>Administration</span>
                </button>
                <button
                  type="button"
                  className={`support-aud-btn ${audience === 'Team' ? 'is-active' : ''}`}
                  onClick={() => setAudience('Team')}
                >
                  <Users size={14} />
                  <span>Team (QC Ops)</span>
                </button>
              </div>
            </div>

            <div className="support-field">
              <label htmlFor="support-category">Category</label>
              <select
                id="support-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {SUPPORT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="support-field">
              <label htmlFor="support-priority">Priority</label>
              <select
                id="support-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                {SUPPORT_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div className="support-field">
              <label htmlFor="support-linked-ref">Linked Ref (Optional)</label>
              <input
                id="support-linked-ref"
                type="text"
                placeholder="e.g. TSK-47278 or NCR/26-27/0002"
                value={linkedRef}
                onChange={(e) => setLinkedRef(e.target.value)}
              />
            </div>

            <div className="support-field support-span-full">
              <label htmlFor="support-subject">Subject *</label>
              <input
                id="support-subject"
                type="text"
                placeholder="Brief summary of the help or action needed..."
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
              />
            </div>

            <div className="support-field support-span-full">
              <label htmlFor="support-description">Details *</label>
              <textarea
                id="support-description"
                rows={3}
                placeholder="Describe what happened, expected behaviour, or exact access/help needed..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="support-compose-actions">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setShowCreateForm(false)}
              disabled={submitting}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Ticket'}
            </button>
          </div>
        </form>
      )}

      {/* Status + Scope Filters */}
      <div className="support-filters-bar">
        <SlidingTabList
          activeKey={statusFilter}
          className="ncr-filter-row"
          ariaLabel="Filter tickets by status"
        >
          {STATUS_TABS.map((st) => {
            const active = statusFilter === st;
            const count =
              st === 'All'
                ? tickets.length
                : tickets.filter((t) => t.status === st).length;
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
          {[
            { id: 'All', label: 'All Visible' },
            { id: 'Administration', label: 'Administration' },
            { id: 'Team', label: 'Team' },
            { id: 'Mine', label: 'My Tickets' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`support-chip-btn ${channelFilter === opt.id ? 'is-active' : ''}`}
              onClick={() => setChannelFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Ticket List & Thread Workspace */}
      {loading && tickets.length === 0 ? (
        <TasksSkeletonGrid count={4} label="Loading support tickets" />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span>
            {search.trim() || statusFilter !== 'All' || channelFilter !== 'All'
              ? 'No support tickets match your current filter.'
              : 'No support tickets yet. Click "New Ticket" to reach Team or Administration.'}
          </span>
        </div>
      ) : (
        <div className="support-workspace-grid">
          {/* Left Ticket Queue */}
          <div className="support-list-col" role="list" aria-label="Support tickets">
            {filtered.map((item) => {
              const selected = activeTicket?._id === item._id;
              return (
                <button
                  key={item._id}
                  type="button"
                  role="listitem"
                  className={`support-ticket-card ${selected ? 'is-selected' : ''}`}
                  onClick={() => setSelectedId(item._id)}
                >
                  <div className="support-ticket-top">
                    <span className="tm-iir-badge">{item.ticketNumber}</span>
                    <div className="support-ticket-badges">
                      <span className={`support-aud-tag is-${item.audience === 'Administration' ? 'admin' : 'team'}`}>
                        {item.audience}
                      </span>
                      <span className={`dash-act-stage ${statusClass(item.status)}`}>
                        {item.status}
                      </span>
                    </div>
                  </div>
                  <div className="support-ticket-title">{item.subject}</div>
                  <div className="support-ticket-meta">
                    <span className={`dash-prio-pill ${priorityClass(item.priority)}`}>
                      {item.priority}
                    </span>
                    <span>{item.createdByName || item.createdByEmail}</span>
                    <span>·</span>
                    <span>{item.replies?.length || 0} replies</span>
                    <span style={{ marginLeft: 'auto' }}>{fmtStamp(item.updatedAt || item.createdAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Ticket Detail & Thread */}
          {activeTicket && (
            <div className="support-detail-col">
              <div className="support-detail-head">
                <div>
                  <div className="support-ticket-badges" style={{ marginBottom: '6px' }}>
                    <span className="tm-iir-badge">{activeTicket.ticketNumber}</span>
                    <span
                      className={`support-aud-tag is-${
                        activeTicket.audience === 'Administration' ? 'admin' : 'team'
                      }`}
                    >
                      To: {activeTicket.audience}
                    </span>
                    <span className={`dash-prio-pill ${priorityClass(activeTicket.priority)}`}>
                      {activeTicket.priority}
                    </span>
                    {activeTicket.linkedRef && (
                      <span className="tm-split-badge">Ref: {activeTicket.linkedRef}</span>
                    )}
                  </div>
                  <h3 className="support-detail-title">{activeTicket.subject}</h3>
                  <div className="support-detail-sub">
                    Raised by <strong>{activeTicket.createdByName}</strong> (
                    {activeTicket.createdByRole}) · {activeTicket.category} ·{' '}
                    {fmtStamp(activeTicket.createdAt)}
                  </div>
                </div>

                <span className={`dash-act-stage ${statusClass(activeTicket.status)}`}>
                  {activeTicket.status}
                </span>
              </div>

              <div className="support-desc-box">{activeTicket.description}</div>

              {/* Status Actions */}
              {(canManageSelected || isCreatorSelected) && (
                <div className="support-status-actions">
                  {canManageSelected && activeTicket.status === 'Open' && (
                    <button
                      type="button"
                      className="kb-advance-btn"
                      disabled={statusBusy}
                      onClick={() => handleChangeStatus('In Progress')}
                    >
                      <Clock size={13} />
                      <span>Start Progress</span>
                    </button>
                  )}
                  {canManageSelected &&
                    activeTicket.status !== 'Resolved' &&
                    activeTicket.status !== 'Closed' && (
                      <button
                        type="button"
                        className="kb-advance-btn is-view-iir"
                        disabled={statusBusy}
                        onClick={() => handleChangeStatus('Resolved')}
                      >
                        <CheckCircle2 size={13} />
                        <span>Mark Resolved</span>
                      </button>
                    )}
                  {(canManageSelected || isCreatorSelected) &&
                    activeTicket.status !== 'Closed' && (
                      <button
                        type="button"
                        className="kb-advance-btn"
                        disabled={statusBusy}
                        onClick={() => handleChangeStatus('Closed')}
                      >
                        <span>Close Ticket</span>
                      </button>
                    )}
                  {(canManageSelected || isCreatorSelected) &&
                    (activeTicket.status === 'Resolved' || activeTicket.status === 'Closed') && (
                      <button
                        type="button"
                        className="kb-advance-btn"
                        disabled={statusBusy}
                        onClick={() => handleChangeStatus('Open')}
                      >
                        <span>Reopen</span>
                      </button>
                    )}
                </div>
              )}

              {/* Replies Thread */}
              <div className="support-thread-wrap">
                <div className="support-thread-head">
                  <MessageSquare size={14} strokeWidth={1.9} />
                  <span>Conversation ({activeTicket.replies?.length || 0})</span>
                </div>

                {!activeTicket.replies || activeTicket.replies.length === 0 ? (
                  <div className="support-thread-empty">
                    No replies yet. Send a message below to coordinate with{' '}
                    {activeTicket.audience}.
                  </div>
                ) : (
                  <div className="support-thread-list">
                    {activeTicket.replies.map((rep, idx) => {
                      const isSelf =
                        String(rep.authorEmail || '').toLowerCase() === userEmail;
                      return (
                        <div
                          key={rep._id || idx}
                          className={`support-reply-item ${isSelf ? 'is-self' : ''} ${
                            rep.isResolutionNote ? 'is-resolution' : ''
                          }`.trim()}
                        >
                          <div className="support-reply-top">
                            <span className="support-reply-avatar">
                              {getInitials(rep.authorName)}
                            </span>
                            <strong>{rep.authorName}</strong>
                            <span className="support-reply-role">{rep.authorRole}</span>
                            {rep.isResolutionNote && (
                              <span className="support-res-pill">Resolution</span>
                            )}
                            <span className="support-reply-time">
                              {fmtStamp(rep.createdAt)}
                            </span>
                          </div>
                          <div className="support-reply-body">{rep.message}</div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <form className="support-reply-form" onSubmit={handleSendReply}>
                  <input
                    type="text"
                    placeholder={`Reply to ${activeTicket.ticketNumber}...`}
                    aria-label="Support reply message"
                    value={replyText}
                    disabled={replyBusy}
                    onChange={(e) => setReplyText(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary support-send-btn"
                    disabled={replyBusy || !replyText.trim()}
                  >
                    <Send size={14} />
                    <span>{replyBusy ? 'Sending...' : 'Reply'}</span>
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
