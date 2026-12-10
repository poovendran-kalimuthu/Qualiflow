import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  LogIn,
  LogOut,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { qmsApi } from '../api/client.js';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';

const EVENT_LABELS = {
  LOGIN: { label: 'Login', tone: 'is-pass', icon: LogIn },
  LOGOUT: { label: 'Logout', tone: 'is-neutral', icon: LogOut },
  CONCURRENT_LOGIN_ALERT: { label: 'Concurrent Login Alert', tone: 'is-warn', icon: AlertTriangle },
  LOGIN_FAILED: { label: 'Login Failed', tone: 'is-fail', icon: ShieldAlert },
  PASSWORD_CHANGED: { label: 'Password Changed', tone: 'is-neutral', icon: CheckCircle2 },
};

function formatDateTime(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function AuditLogsPanel({ liveLogs = [], liveActiveSessions = null }) {
  const [logs, setLogs] = useState([]);
  const [activeSessions, setActiveSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [eventFilter, setEventFilter] = useState('');

  const loadAuditLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await qmsApi.listAuditLogs({
        ...(eventFilter ? { eventType: eventFilter } : {}),
        limit: 200,
      });
      setLogs(Array.isArray(res?.data) ? res.data : []);
      if (Array.isArray(res?.activeSessions)) {
        setActiveSessions(res.activeSessions);
      }
    } catch (err) {
      setError(err.message || 'Failed to load user audit logs.');
    } finally {
      setLoading(false);
    }
  }, [eventFilter]);

  useEffect(() => {
    loadAuditLogs();
  }, [loadAuditLogs]);

  const mergedLogs = useMemo(() => {
    const byId = new Map();
    for (const item of [...liveLogs, ...logs]) {
      const id = item?._id || `${item?.email}-${item?.createdAt}-${item?.eventType}`;
      if (!byId.has(id)) byId.set(id, item);
    }
    return Array.from(byId.values()).filter((row) => {
      if (eventFilter && row.eventType !== eventFilter) return false;
      const term = search.trim().toLowerCase();
      if (!term) return true;
      return (
        (row.name || '').toLowerCase().includes(term) ||
        (row.email || '').toLowerCase().includes(term) ||
        (row.role || '').toLowerCase().includes(term) ||
        (row.ipAddress || '').toLowerCase().includes(term) ||
        (row.device || '').toLowerCase().includes(term) ||
        (row.details || '').toLowerCase().includes(term) ||
        (row.eventType || '').toLowerCase().includes(term)
      );
    });
  }, [liveLogs, logs, eventFilter, search]);

  const displayedSessions = useMemo(
    () => (Array.isArray(liveActiveSessions) ? liveActiveSessions : activeSessions),
    [liveActiveSessions, activeSessions]
  );

  return (
    <section className="panel" aria-label="User Audit Logs">
      <div className="panel-header ncr-header-bar">
        <div>
          <div className="iir-band-title">
            <h2>User Audit Logs &amp; Live Sessions</h2>
            <span className="iir-count-tag">{mergedLogs.length}</span>
            <span className="iir-balance-pill is-valid">
              <Users size={12} strokeWidth={2} aria-hidden="true" />
              <span style={{ marginLeft: 4 }}>{displayedSessions.length} online</span>
            </span>
          </div>
          <p className="panel-subtitle">
            Real-time Socket.IO &amp; JWT login/logout tracking, IP &amp; device telemetry, and
            concurrent session alerts.
          </p>
        </div>

        <div className="kb-header-right">
          {loading && <SyncStatusBadge label="Syncing audit logs..." />}
          <div className="kb-search-box">
            <span className="kb-search-icon" aria-hidden="true">
              <Search size={15} strokeWidth={1.75} />
            </span>
            <input
              type="search"
              autoComplete="off"
              aria-label="Search audit logs"
              placeholder="Search user, IP, device, event..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-ghost tm-btn-icon"
            disabled={loading}
            onClick={loadAuditLogs}
          >
            <RefreshCw size={14} strokeWidth={1.85} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Live Online Sessions (Socket.IO) */}
      <div
        style={{
          marginBottom: 16,
          padding: '12px 16px',
          border: '1px solid var(--border)',
          borderRadius: 10,
          background: '#ffffff',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={15} strokeWidth={2} style={{ color: '#16a34a' }} aria-hidden="true" />
            <strong style={{ fontSize: '0.88rem' }}>Live Active Sessions (Socket.IO)</strong>
          </div>
          <span className="panel-subtitle" style={{ margin: 0, fontSize: '0.78rem' }}>
            {displayedSessions.length} connected client{displayedSessions.length === 1 ? '' : 's'}
          </span>
        </div>

        {displayedSessions.length === 0 ? (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            No active Socket.IO sessions detected right now.
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {displayedSessions.map((sess, idx) => (
              <div
                key={`${sess.socketId || sess.email}-${idx}`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: '1px solid #e2e8f0',
                  background: '#f8fafc',
                  fontSize: '0.78rem',
                  minWidth: 220,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      background: '#16a34a',
                      flexShrink: 0,
                    }}
                  />
                  <strong>{sess.name || sess.email}</strong>
                  <span className="kb-code-pill" style={{ fontSize: '0.7rem' }}>
                    {sess.role}
                  </span>
                </div>
                <span style={{ color: 'var(--text-secondary)' }}>{sess.email}</span>
                <span style={{ color: 'var(--text-muted)' }}>
                  {sess.device || 'Browser'} · {sess.ipAddress || '—'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="ncr-filter-tabs" role="tablist" style={{ marginBottom: 14 }}>
        {[
          { id: '', label: 'All Events' },
          { id: 'LOGIN', label: 'Logins' },
          { id: 'LOGOUT', label: 'Logouts' },
          { id: 'CONCURRENT_LOGIN_ALERT', label: 'Concurrent Alerts' },
          { id: 'LOGIN_FAILED', label: 'Failed Logins' },
        ].map((tab) => (
          <button
            key={tab.id || 'all'}
            type="button"
            role="tab"
            aria-selected={eventFilter === tab.id}
            className={`ncr-filter-tab ${eventFilter === tab.id ? 'is-active' : ''}`}
            onClick={() => setEventFilter(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="auth-error" role="alert" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}

      {loading && logs.length === 0 ? (
        <TasksSkeletonGrid count={4} label="Loading audit logs" />
      ) : mergedLogs.length === 0 ? (
        <div className="empty-state">
          <span>No user audit log entries match the selected filter.</span>
        </div>
      ) : (
        <div className="dir-table-wrap">
          <table className="dir-report-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>User</th>
                <th>Role</th>
                <th>Event</th>
                <th>Auth</th>
                <th>Device / Browser</th>
                <th>IP Address</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {mergedLogs.map((row, idx) => {
                const meta = EVENT_LABELS[row.eventType] || {
                  label: row.eventType,
                  tone: 'is-neutral',
                  icon: Activity,
                };
                const Icon = meta.icon;
                return (
                  <tr key={row._id || `${row.email}-${row.createdAt}-${idx}`}>
                    <td style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                      {formatDateTime(row.createdAt)}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{row.name || '—'}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {row.email}
                      </div>
                    </td>
                    <td>{row.role || '—'}</td>
                    <td>
                      <span
                        className={`kb-status-pill ${
                          row.status === 'Failed'
                            ? 'kb-count-todo'
                            : row.status === 'Warning'
                              ? 'kb-count-review'
                              : row.eventType === 'LOGIN'
                                ? 'kb-count-complete'
                                : 'kb-count-progress'
                        }`}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      >
                        <Icon size={12} strokeWidth={2} aria-hidden="true" />
                        <span>{meta.label}</span>
                      </span>
                    </td>
                    <td style={{ textTransform: 'uppercase', fontSize: '0.74rem', fontWeight: 700 }}>
                      {row.authMethod || 'JWT'}
                    </td>
                    <td>{row.device || '—'}</td>
                    <td style={{ fontVariantNumeric: 'tabular-nums' }}>{row.ipAddress || '—'}</td>
                    <td style={{ maxWidth: 320 }}>{row.details || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
