import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  RefreshCw,
  Save,
  Search,
  Settings,
  Shield,
  Unplug,
  Wrench,
} from 'lucide-react';
import { qmsApi } from '../api/client.js';
import { confirmAction } from '../utils/confirmBus.js';
import { notifyToast, reportAlert } from '../utils/toastBus.js';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { SlidingTabList } from './ui/SlidingTabList.jsx';

const TABS = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'connectors', label: 'Connectors', icon: Link2 },
  { id: 'tools', label: 'Tool Management', icon: Wrench },
  { id: 'permissions', label: 'Permissions', icon: Shield },
  { id: 'logs', label: 'Activity Logs', icon: KeyRound },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const LOG_STATUS_PILL = {
  success: 'kb-count-complete',
  denied: 'kb-count-review',
  error: 'kb-count-todo',
  timeout: 'kb-count-todo',
};

function fmtDateTime(val) {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString();
}

export default function AiIntegrationsPanel({ currentUser }) {
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [overview, setOverview] = useState(null);
  const [connectorsData, setConnectorsData] = useState(null);
  const [rolePolicies, setRolePolicies] = useState({});
  const [settingsForm, setSettingsForm] = useState(null);

  // Audit logs
  const [logs, setLogs] = useState([]);
  const [logsPagination, setLogsPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [logSearch, setLogSearch] = useState('');
  const [logToolFilter, setLogToolFilter] = useState('');
  const [logStatusFilter, setLogStatusFilter] = useState('');

  // Connection test
  const [testResult, setTestResult] = useState(null);

  const isAdmin = currentUser?.role === 'Administration';

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await qmsApi.getMcpOverview();
      const data = res?.data || {};
      setOverview(data);
      if (data.settings) {
        setSettingsForm(data.settings);
        setRolePolicies(data.settings.rolePolicies || {});
      }
    } catch (err) {
      setError(err.message || 'Failed to load AI Integrations overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadConnectors = useCallback(async () => {
    try {
      const res = await qmsApi.listMcpConnectors();
      setConnectorsData(res?.data || null);
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to load connectors.', 'Connectors');
    }
  }, []);

  const loadLogs = useCallback(
    async (page = 1) => {
      try {
        const res = await qmsApi.listMcpAuditLogs({
          page,
          limit: 15,
          q: logSearch,
          toolName: logToolFilter,
          status: logStatusFilter,
        });
        setLogs(Array.isArray(res?.data) ? res.data : []);
        if (res?.pagination) setLogsPagination(res.pagination);
      } catch (err) {
        reportAlert(setError, err.message || 'Failed to load MCP activity logs.', 'Activity Logs');
      }
    },
    [logSearch, logToolFilter, logStatusFilter]
  );

  useEffect(() => {
    if (isAdmin) loadOverview();
  }, [isAdmin, loadOverview]);

  useEffect(() => {
    if (!isAdmin) return;
    if (activeTab === 'connectors') loadConnectors();
    if (activeTab === 'logs') loadLogs(1);
  }, [activeTab, isAdmin, loadConnectors, loadLogs]);

  if (!isAdmin) {
    return (
      <section className="panel" aria-label="Unauthorized">
        <div className="empty-state">
          <span>Access denied: AI &amp; MCP Integrations is restricted to Administration.</span>
        </div>
      </section>
    );
  }

  async function handleCopyUrl(value, label = 'URL') {
    try {
      await navigator.clipboard.writeText(value);
      notifyToast({ type: 'success', title: 'Copied', message: `${label} copied to clipboard.` });
    } catch {
      notifyToast({ type: 'info', title: 'Copy Manually', message: value });
    }
  }

  async function handleTestConnectorMetadata() {
    if (!overview?.protectedResourceMetadataUrl || !overview?.oauthMetadataUrl) return;
    setBusy(true);
    setTestResult(null);
    try {
      const [prmRes, asmRes] = await Promise.all([
        fetch(overview.protectedResourceMetadataUrl),
        fetch(overview.oauthMetadataUrl),
      ]);
      const ok = prmRes.ok && asmRes.ok;
      setTestResult({
        ok,
        message: ok
          ? 'OAuth 2.1 discovery metadata (.well-known) and MCP resource endpoint are reachable.'
          : `Discovery probe returned HTTP ${prmRes.status} / ${asmRes.status}.`,
      });
    } catch (err) {
      setTestResult({ ok: false, message: err.message || 'Discovery probe failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeConnection(conn) {
    if (busy || !conn) return;
    const confirmed = await confirmAction({
      title: 'Revoke ChatGPT Connection',
      message: `Revoke MCP access for ${conn.userEmail} (${conn.connectionId})? Any active ChatGPT session using this token will immediately lose access.`,
      confirmLabel: 'Revoke Access',
      tone: 'danger',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await qmsApi.revokeMcpConnector(conn.connectionId, 'Revoked via AI Integrations panel');
      notifyToast({
        type: 'success',
        title: 'Connection Revoked',
        message: `Revoked ${conn.connectionId} for ${conn.userEmail}.`,
      });
      await Promise.all([loadConnectors(), loadOverview()]);
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to revoke connection.', 'Revoke');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleTool(tool) {
    if (busy) return;
    const nextEnabled = !tool.enabled;
    const confirmed = await confirmAction({
      title: `${nextEnabled ? 'Enable' : 'Disable'} MCP Tool`,
      message: `${nextEnabled ? 'Enable' : 'Disable'} "${tool.name}" for ChatGPT MCP sessions?`,
      confirmLabel: nextEnabled ? 'Enable Tool' : 'Disable Tool',
      tone: nextEnabled ? 'primary' : 'warn',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await qmsApi.toggleMcpTool(tool.name, nextEnabled);
      notifyToast({
        type: 'success',
        title: `Tool ${nextEnabled ? 'Enabled' : 'Disabled'}`,
        message: `${tool.name} is now ${nextEnabled ? 'active' : 'disabled'}.`,
      });
      await loadOverview();
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to update tool state.', 'Tool Management');
    } finally {
      setBusy(false);
    }
  }

  function updateRolePolicyField(role, field, value) {
    setRolePolicies((prev) => ({
      ...prev,
      [role]: {
        ...(prev[role] || {}),
        [field]: value,
      },
    }));
  }

  async function handleSavePermissions() {
    const confirmed = await confirmAction({
      title: 'Save MCP Role Permissions',
      message: 'Apply updated role-level MCP tool category permissions?',
      confirmLabel: 'Save Permissions',
      tone: 'primary',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const res = await qmsApi.updateMcpRolePermissions(rolePolicies);
      if (res?.data) setRolePolicies(res.data);
      notifyToast({
        type: 'success',
        title: 'Permissions Saved',
        message: 'Updated MCP role access policies.',
      });
      await loadOverview();
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to save MCP permissions.', 'Permissions');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettings(e) {
    e?.preventDefault?.();
    if (!settingsForm || busy) return;
    const confirmed = await confirmAction({
      title: 'Save MCP Settings',
      message: 'Update MCP server availability, rate limits, timeouts, and audit retention?',
      confirmLabel: 'Save Settings',
      tone: 'primary',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await qmsApi.updateMcpSettings({
        enabled: Boolean(settingsForm.enabled),
        rateLimitPerMinute: Number(settingsForm.rateLimitPerMinute || 60),
        toolTimeoutMs: Number(settingsForm.toolTimeoutMs || 15000),
        maxResultSize: Number(settingsForm.maxResultSize || 50),
        auditRetentionDays: Number(settingsForm.auditRetentionDays || 90),
      });
      notifyToast({
        type: 'success',
        title: 'Settings Saved',
        message: 'MCP integration settings updated.',
      });
      await loadOverview();
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to save MCP settings.', 'Settings');
    } finally {
      setBusy(false);
    }
  }

  const metrics = overview?.metrics || {};
  const tools = overview?.tools || [];
  const recentActivity = overview?.recentActivity || [];
  const connections = connectorsData?.connections || [];

  return (
    <section className="panel ac-root" aria-label="AI Integrations">
      <div className="ac-header">
        <div>
          <div className="ac-title-row">
            <h2>AI Integrations (ChatGPT MCP)</h2>
            <span className={`ac-status-badge ${overview?.mcpEnabled ? 'is-active' : 'is-warn'}`}>
              <span className="ac-status-dot" aria-hidden="true" />
              {overview?.mcpEnabled ? 'MCP Active' : 'Disabled'}
            </span>
            <span
              className={`ac-status-badge ${
                (metrics.activeConnections || 0) > 0 ? 'is-active' : ''
              }`}
            >
              <span className="ac-status-dot" aria-hidden="true" />
              {metrics.activeConnections ?? 0} Active Connection
              {(metrics.activeConnections || 0) === 1 ? '' : 's'}
            </span>
          </div>
          <p className="ac-subtitle">
            OAuth 2.1 + PKCE protected Model Context Protocol server for querying QMS records,
            generating reports, and triggering permitted Google Drive archival.
          </p>
        </div>

        <div className="ac-header-actions">
          {loading && <SyncStatusBadge label="Syncing MCP..." />}
          {overview?.mcpEndpointUrl && (
            <button
              type="button"
              className="btn btn-ghost tm-btn-icon"
              onClick={() => handleCopyUrl(overview.mcpEndpointUrl, 'MCP Endpoint URL')}
            >
              <Copy size={14} aria-hidden="true" />
              <span>Copy /mcp URL</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost tm-btn-icon"
            disabled={loading}
            onClick={loadOverview}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <SlidingTabList
        activeKey={activeTab}
        className="ac-tabs"
        ariaLabel="AI Integration Sections"
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              className={`ac-tab ${activeTab === t.id ? 'is-active' : ''}`}
              onClick={() => setActiveTab(t.id)}
            >
              <Icon size={14} strokeWidth={1.85} aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </SlidingTabList>

      {error && (
        <div className="auth-error" role="alert">
          {error}
        </div>
      )}

      {loading && !overview ? (
        <TasksSkeletonGrid count={4} label="Loading AI Integrations" />
      ) : (
        <>
          {/* 1. OVERVIEW TAB */}
          {activeTab === 'overview' && (
            <>
              <div className="ac-kpi-row">
                <div className="ac-kpi-card">
                  <div className="ac-kpi-top">
                    <span>MCP Server</span>
                    <Bot size={15} aria-hidden="true" />
                  </div>
                  <strong className="ac-kpi-value">
                    {overview?.serverAvailable ? 'Online' : 'Offline'}
                  </strong>
                  <span className="ac-kpi-meta">
                    {overview?.mcpEnabled ? 'Accepting OAuth Bearer tokens' : 'Disabled by admin'}
                  </span>
                </div>

                <div className="ac-kpi-card">
                  <div className="ac-kpi-top">
                    <span>Connected Accounts</span>
                    <Link2 size={15} aria-hidden="true" />
                  </div>
                  <strong className="ac-kpi-value">
                    {metrics.activeConnections ?? 0} / {metrics.totalConnections ?? 0}
                  </strong>
                  <span className="ac-kpi-meta">Active / Total OAuth grants</span>
                </div>

                <div className="ac-kpi-card">
                  <div className="ac-kpi-top">
                    <span>Available Tools</span>
                    <Wrench size={15} aria-hidden="true" />
                  </div>
                  <strong className="ac-kpi-value">
                    {metrics.availableTools ?? 0} / {metrics.totalTools ?? 0}
                  </strong>
                  <span className="ac-kpi-meta">RBAC-enforced QMS tools</span>
                </div>

                <div className="ac-kpi-card">
                  <div className="ac-kpi-top">
                    <span>Requests (OK / Failed)</span>
                    <CheckCircle2 size={15} aria-hidden="true" />
                  </div>
                  <strong className="ac-kpi-value">
                    {metrics.successfulRequests ?? 0} / {metrics.failedRequests ?? 0}
                  </strong>
                  <span className="ac-kpi-meta">Audited MCP tool invocations</span>
                </div>
              </div>

              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>Recent MCP Tool Activity</h3>
                    <p className="ac-card-desc">Latest tool invocations from connected AI clients</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ height: 30, padding: '0 10px', fontSize: '0.78rem' }}
                    onClick={() => setActiveTab('logs')}
                  >
                    View All Logs
                  </button>
                </div>

                {recentActivity.length === 0 ? (
                  <div className="ac-empty">
                    No MCP tool calls recorded yet. Connect ChatGPT in the <strong>Connectors</strong> tab.
                  </div>
                ) : (
                  <div className="ac-table-wrap">
                    <table className="ac-table">
                      <thead>
                        <tr>
                          <th>Tool</th>
                          <th>User</th>
                          <th>Role</th>
                          <th>Status</th>
                          <th>Duration</th>
                          <th>Timestamp</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recentActivity.map((log) => (
                          <tr key={log._id || log.requestId}>
                            <td><span className="ac-code">{log.toolName}</span></td>
                            <td>{log.userEmail || '—'}</td>
                            <td>{log.userRole || '—'}</td>
                            <td>
                              <span className={`kb-status-pill ${LOG_STATUS_PILL[log.status] || 'kb-count-todo'}`}>
                                {log.status}
                              </span>
                            </td>
                            <td>{log.durationMs ? `${log.durationMs} ms` : '0 ms'}</td>
                            <td>{fmtDateTime(log.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {/* 2. CONNECTORS TAB */}
          {activeTab === 'connectors' && (
            <div className="ac-settings-sections">
              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>ChatGPT Custom MCP Connector Configuration</h3>
                    <p className="ac-card-desc">
                      Use these OAuth 2.1 + PKCE endpoints when adding Qualiflow as a custom connector in ChatGPT.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary tm-btn-icon"
                    disabled={busy}
                    onClick={handleTestConnectorMetadata}
                  >
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>Test OAuth Discovery</span>
                  </button>
                </div>
                <div className="ac-card-body">
                  {testResult && (
                    <div
                      className={testResult.ok ? 'notice-info' : 'auth-error'}
                      style={{ marginBottom: 12 }}
                    >
                      {testResult.message}
                    </div>
                  )}

                  <div className="ac-kv-list">
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">MCP Server Endpoint URL</span>
                      <span className="ac-kv-value" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <code className="ac-code">{connectorsData?.mcpEndpointUrl || overview?.mcpEndpointUrl}</code>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ height: 28, padding: '0 8px' }}
                          onClick={() =>
                            handleCopyUrl(
                              connectorsData?.mcpEndpointUrl || overview?.mcpEndpointUrl,
                              'MCP Endpoint URL'
                            )
                          }
                        >
                          <Copy size={12} />
                        </button>
                      </span>
                    </div>
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">Protected Resource Metadata</span>
                      <span className="ac-kv-value">
                        <code className="ac-code">
                          {connectorsData?.protectedResourceMetadataUrl || overview?.protectedResourceMetadataUrl}
                        </code>
                      </span>
                    </div>
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">OAuth Authorization Server</span>
                      <span className="ac-kv-value">
                        <code className="ac-code">
                          {connectorsData?.authorizationServerMetadataUrl || overview?.oauthMetadataUrl}
                        </code>
                      </span>
                    </div>
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">Dynamic Client Registration</span>
                      <span className="ac-kv-value">
                        <code className="ac-code">{connectorsData?.oauthRegistrationUrl || '—'}</code>
                      </span>
                    </div>
                  </div>

                  <hr className="ac-divider" />
                  <p className="ac-card-desc" style={{ lineHeight: 1.6 }}>
                    <strong>Setup in ChatGPT:</strong> Open <em>Settings → Connectors → Create</em>, paste the{' '}
                    <strong>MCP Server Endpoint URL</strong> above, select <strong>OAuth</strong> authentication, and
                    complete sign-in with your Qualiflow account credentials when prompted.
                  </p>
                </div>
              </div>

              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>Connected User Sessions</h3>
                    <p className="ac-card-desc">Active and revoked ChatGPT OAuth connections</p>
                  </div>
                </div>
                {connections.length === 0 ? (
                  <div className="ac-empty">No ChatGPT OAuth connections have been authorized yet.</div>
                ) : (
                  <div className="ac-table-wrap">
                    <table className="ac-table">
                      <thead>
                        <tr>
                          <th>Connection ID</th>
                          <th>User</th>
                          <th>Role</th>
                          <th>Scopes</th>
                          <th>Status</th>
                          <th>Last Used</th>
                          <th style={{ textAlign: 'right' }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {connections.map((c) => (
                          <tr key={c._id || c.connectionId}>
                            <td><span className="ac-code">{c.connectionId}</span></td>
                            <td>{c.userEmail}</td>
                            <td>{c.userRole}</td>
                            <td>{(c.scopes || []).join(', ')}</td>
                            <td>
                              <span
                                className={`kb-status-pill ${
                                  c.status === 'active' ? 'kb-count-complete' : 'kb-count-todo'
                                }`}
                              >
                                {c.status}
                              </span>
                            </td>
                            <td>{fmtDateTime(c.lastUsedAt || c.createdAt)}</td>
                            <td style={{ textAlign: 'right' }}>
                              {c.status === 'active' && (
                                <button
                                  type="button"
                                  className="btn btn-ghost tm-btn-icon"
                                  style={{ height: 28, padding: '0 10px', color: '#dc2626' }}
                                  disabled={busy}
                                  onClick={() => handleRevokeConnection(c)}
                                >
                                  <Unplug size={12} aria-hidden="true" />
                                  <span>Revoke</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 3. TOOL MANAGEMENT TAB */}
          {activeTab === 'tools' && (
            <div className="ac-card">
              <div className="ac-card-head">
                <div>
                  <h3>Registered MCP Tools</h3>
                  <p className="ac-card-desc">
                    Enable or disable individual tools and inspect usage statistics.
                  </p>
                </div>
              </div>
              <div className="ac-table-wrap">
                <table className="ac-table">
                  <thead>
                    <tr>
                      <th>Tool</th>
                      <th>Category</th>
                      <th>Type</th>
                      <th>Required Scope</th>
                      <th>Calls (OK / Err)</th>
                      <th style={{ width: 90 }}>Enabled</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tools.map((t) => (
                      <tr key={t.name}>
                        <td>
                          <div><span className="ac-code">{t.name}</span></div>
                          <div className="ac-card-desc">{t.description}</div>
                        </td>
                        <td style={{ textTransform: 'capitalize' }}>{t.category}</td>
                        <td>
                          <span className={`kb-status-pill ${t.readOnly ? 'kb-count-complete' : 'kb-count-review'}`}>
                            {t.readOnly ? 'Read-Only' : 'Action'}
                          </span>
                        </td>
                        <td><span className="ac-code">{t.requiredScope}</span></td>
                        <td>
                          {t.totalCalls ?? 0} ({t.successCalls ?? 0} / {t.failedCalls ?? 0})
                        </td>
                        <td>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={Boolean(t.enabled)}
                            aria-label={`Toggle ${t.name}`}
                            className={`ac-switch ${t.enabled ? 'is-on' : ''}`}
                            disabled={busy}
                            onClick={() => handleToggleTool(t)}
                          >
                            <span className="ac-switch-thumb" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 4. PERMISSIONS TAB */}
          {activeTab === 'permissions' && (
            <div className="ac-card">
              <div className="ac-card-head">
                <div>
                  <h3>Role-Based MCP Access Policies</h3>
                  <p className="ac-card-desc">
                    Enforced alongside Qualiflow RBAC (`getPermissionsForRole`). Automation tools remain
                    restricted to Administration and QC Manager.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary tm-btn-icon"
                  disabled={busy}
                  onClick={handleSavePermissions}
                >
                  <Save size={14} aria-hidden="true" />
                  <span>Save Permissions</span>
                </button>
              </div>
              <div className="ac-table-wrap">
                <table className="ac-table">
                  <thead>
                    <tr>
                      <th>Role</th>
                      <th>MCP Access</th>
                      <th>Read QMS Tools</th>
                      <th>Report Generation</th>
                      <th>Drive Automation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(rolePolicies).map(([role, policy]) => {
                      const isAutoCapable = ['Administration', 'QC Manager'].includes(role);
                      return (
                        <tr key={role}>
                          <td><strong>{role}</strong></td>
                          <td>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={Boolean(policy?.enabled)}
                              disabled={role === 'Administration'}
                              className={`ac-switch ${policy?.enabled ? 'is-on' : ''}`}
                              onClick={() => updateRolePolicyField(role, 'enabled', !policy?.enabled)}
                            >
                              <span className="ac-switch-thumb" />
                            </button>
                          </td>
                          <td>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={Boolean(policy?.allowRead)}
                              disabled={!policy?.enabled}
                              className={`ac-switch ${policy?.allowRead ? 'is-on' : ''}`}
                              onClick={() => updateRolePolicyField(role, 'allowRead', !policy?.allowRead)}
                            >
                              <span className="ac-switch-thumb" />
                            </button>
                          </td>
                          <td>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={Boolean(policy?.allowReports)}
                              disabled={!policy?.enabled}
                              className={`ac-switch ${policy?.allowReports ? 'is-on' : ''}`}
                              onClick={() =>
                                updateRolePolicyField(role, 'allowReports', !policy?.allowReports)
                              }
                            >
                              <span className="ac-switch-thumb" />
                            </button>
                          </td>
                          <td>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={Boolean(policy?.allowAutomation)}
                              disabled={!policy?.enabled || !isAutoCapable}
                              className={`ac-switch ${policy?.allowAutomation ? 'is-on' : ''}`}
                              onClick={() =>
                                updateRolePolicyField(role, 'allowAutomation', !policy?.allowAutomation)
                              }
                            >
                              <span className="ac-switch-thumb" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 5. ACTIVITY LOGS TAB */}
          {activeTab === 'logs' && (
            <div className="ac-card">
              <div className="ac-card-head">
                <div>
                  <h3>MCP Activity &amp; Audit Logs</h3>
                  <p className="ac-card-desc">Every tool invocation with redacted parameters and status</p>
                </div>
                <div className="ac-filter-bar">
                  <div className="kb-search-box" style={{ minWidth: 200 }}>
                    <span className="kb-search-icon" aria-hidden="true">
                      <Search size={14} />
                    </span>
                    <input
                      type="search"
                      placeholder="Search user, tool, error..."
                      value={logSearch}
                      onChange={(e) => setLogSearch(e.target.value)}
                    />
                  </div>
                  <select
                    className="ac-select"
                    aria-label="Filter by tool"
                    value={logToolFilter}
                    onChange={(e) => setLogToolFilter(e.target.value)}
                  >
                    <option value="">All Tools</option>
                    {tools.map((t) => (
                      <option key={t.name} value={t.name}>{t.name}</option>
                    ))}
                  </select>
                  <select
                    className="ac-select"
                    aria-label="Filter by status"
                    value={logStatusFilter}
                    onChange={(e) => setLogStatusFilter(e.target.value)}
                  >
                    <option value="">All Statuses</option>
                    <option value="success">success</option>
                    <option value="denied">denied</option>
                    <option value="error">error</option>
                    <option value="timeout">timeout</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-ghost tm-btn-icon"
                    onClick={() => loadLogs(1)}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>Apply</span>
                  </button>
                </div>
              </div>

              {logs.length === 0 ? (
                <div className="ac-empty">No MCP audit logs match your filters.</div>
              ) : (
                <div className="ac-table-wrap">
                  <table className="ac-table">
                    <thead>
                      <tr>
                        <th>Timestamp</th>
                        <th>User</th>
                        <th>Role</th>
                        <th>Tool</th>
                        <th>Status</th>
                        <th>Duration</th>
                        <th>Error / Summary</th>
                      </tr>
                    </thead>
                    <tbody>
                      {logs.map((l) => (
                        <tr key={l._id || l.requestId}>
                          <td>{fmtDateTime(l.createdAt)}</td>
                          <td>{l.userEmail || '—'}</td>
                          <td>{l.userRole || '—'}</td>
                          <td><span className="ac-code">{l.toolName}</span></td>
                          <td>
                            <span className={`kb-status-pill ${LOG_STATUS_PILL[l.status] || 'kb-count-todo'}`}>
                              {l.status}
                            </span>
                          </td>
                          <td>{l.durationMs ?? 0} ms</td>
                          <td>{l.errorMessage || l.resultSummary || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {logsPagination.totalPages > 1 && (
                <div className="ac-pagination">
                  <span>
                    Page {logsPagination.page} of {logsPagination.totalPages}
                  </span>
                  <div style={{ display: 'inline-flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={logsPagination.page <= 1}
                      onClick={() => loadLogs(logsPagination.page - 1)}
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={logsPagination.page >= logsPagination.totalPages}
                      onClick={() => loadLogs(logsPagination.page + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 6. SETTINGS TAB */}
          {activeTab === 'settings' && settingsForm && (
            <form className="ac-card" onSubmit={handleSaveSettings} noValidate>
              <div className="ac-card-head">
                <div>
                  <h3>MCP Server &amp; Security Settings</h3>
                  <p className="ac-card-desc">Configure runtime limits and audit retention</p>
                </div>
              </div>
              <div className="ac-card-body">
                <div className="ac-toggle-row" style={{ marginBottom: 14 }}>
                  <div>
                    <div className="ac-toggle-title">Enable ChatGPT MCP Integration</div>
                    <div className="ac-toggle-hint">
                      Allow authenticated OAuth 2.1 clients to connect to <code>/mcp</code>.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(settingsForm.enabled)}
                    className={`ac-switch ${settingsForm.enabled ? 'is-on' : ''}`}
                    onClick={() =>
                      setSettingsForm((prev) => ({ ...prev, enabled: !prev.enabled }))
                    }
                  >
                    <span className="ac-switch-thumb" />
                  </button>
                </div>

                <div className="ac-form-grid" style={{ marginBottom: 16 }}>
                  <div className="ac-field">
                    <label htmlFor="mcp-rate">Rate Limit (requests / minute)</label>
                    <input
                      id="mcp-rate"
                      className="ac-input"
                      type="number"
                      min="5"
                      max="600"
                      value={settingsForm.rateLimitPerMinute ?? 60}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          rateLimitPerMinute: Number(e.target.value),
                        }))
                      }
                    />
                  </div>
                  <div className="ac-field">
                    <label htmlFor="mcp-timeout">Tool Timeout (ms)</label>
                    <input
                      id="mcp-timeout"
                      className="ac-input"
                      type="number"
                      min="1000"
                      max="60000"
                      value={settingsForm.toolTimeoutMs ?? 15000}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          toolTimeoutMs: Number(e.target.value),
                        }))
                      }
                    />
                  </div>
                  <div className="ac-field">
                    <label htmlFor="mcp-max-rows">Max Result Size (rows per query)</label>
                    <input
                      id="mcp-max-rows"
                      className="ac-input"
                      type="number"
                      min="5"
                      max="200"
                      value={settingsForm.maxResultSize ?? 50}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          maxResultSize: Number(e.target.value),
                        }))
                      }
                    />
                  </div>
                  <div className="ac-field">
                    <label htmlFor="mcp-retention">Audit Log Retention (days)</label>
                    <input
                      id="mcp-retention"
                      className="ac-input"
                      type="number"
                      min="7"
                      max="365"
                      value={settingsForm.auditRetentionDays ?? 90}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          auditRetentionDays: Number(e.target.value),
                        }))
                      }
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="submit" className="btn btn-primary tm-btn-icon" disabled={busy}>
                    <Save size={14} aria-hidden="true" />
                    <span>{busy ? 'Saving...' : 'Save MCP Settings'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
