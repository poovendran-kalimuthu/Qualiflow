import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Cloud,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  History,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  Square,
  Unplug,
  X,
} from 'lucide-react';
import { getEventsStreamUrl, getStoredToken, qmsApi } from '../api/client.js';
import { confirmAction } from '../utils/confirmBus.js';
import { notifyToast, reportAlert } from '../utils/toastBus.js';
import { SlidingTabList } from './ui/SlidingTabList.jsx';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';

const TABS = [
  { id: 'overview', label: 'Overview', icon: Clock },
  { id: 'reports', label: 'Scheduled Reports', icon: FileSpreadsheet },
  { id: 'drive', label: 'Google Drive Integration', icon: Cloud },
  { id: 'history', label: 'Execution History', icon: History },
  { id: 'settings', label: 'Automation Settings', icon: Settings },
];

const STATUS_CLASS = {
  Completed: 'kb-count-complete',
  'Partially Completed': 'kb-count-review',
  Failed: 'kb-count-todo',
  'Generating Reports': 'kb-count-progress',
  Uploading: 'kb-count-progress',
  Retrying: 'kb-count-review',
  Pending: 'kb-count-todo',
  Scheduled: 'kb-count-todo',
  Cancelled: 'kb-count-todo',
};

function fmtDateTime(val) {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString();
}

function fmtBytes(bytes = 0) {
  const n = Number(bytes || 0);
  if (!n) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AutomationCenterPanel({ currentUser }) {
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [overview, setOverview] = useState(null);
  const [settingsForm, setSettingsForm] = useState(null);
  const [recipientsText, setRecipientsText] = useState('');

  const [historicalDate, setHistoricalDate] = useState(() => {
    const d = new Date(Date.now() - 86400000);
    return d.toISOString().slice(0, 10);
  });

  // Execution History
  const [executions, setExecutions] = useState([]);
  const [execPagination, setExecPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [execSearch, setExecSearch] = useState('');
  const [execDateFilter, setExecDateFilter] = useState('');
  const [execStatusFilter, setExecStatusFilter] = useState('');
  const [selectedExecution, setSelectedExecution] = useState(null);

  // Generated Reports
  const [generatedReports, setGeneratedReports] = useState([]);

  // Drive Folders
  const [driveFolders, setDriveFolders] = useState([]);
  const [loadingFolders, setLoadingFolders] = useState(false);

  // Realtime working view
  const [liveRun, setLiveRun] = useState(null);
  const [cancellingId, setCancellingId] = useState('');

  const isAuthorizedAdmin = ['Administration', 'QC Manager'].includes(currentUser?.role);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await qmsApi.getAutomationOverview();
      const data = res?.data || {};
      setOverview(data);
      if (data.activeExecution) {
        setLiveRun(data.activeExecution);
      }
      if (data.settings) {
        setSettingsForm(data.settings);
        setRecipientsText((data.settings.emailRecipients || []).join(', '));
      }
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to load Automation Center.', 'Automation Center');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadExecutions = useCallback(
    async (page = 1) => {
      try {
        const res = await qmsApi.listAutomationExecutions({
          page,
          limit: 12,
          q: execSearch,
          reportDate: execDateFilter,
          status: execStatusFilter,
        });
        setExecutions(Array.isArray(res?.data) ? res.data : []);
        if (res?.pagination) setExecPagination(res.pagination);
      } catch (err) {
        reportAlert(setError, err.message || 'Failed to load execution history.', 'History');
      }
    },
    [execSearch, execDateFilter, execStatusFilter]
  );

  const loadGeneratedReports = useCallback(async () => {
    try {
      const res = await qmsApi.listAutomationReports();
      setGeneratedReports(Array.isArray(res?.data) ? res.data : []);
    } catch {
      setGeneratedReports([]);
    }
  }, []);

  useEffect(() => {
    if (isAuthorizedAdmin) {
      loadOverview();
    }
  }, [isAuthorizedAdmin, loadOverview]);

  useEffect(() => {
    if (!isAuthorizedAdmin) return;
    if (activeTab === 'history') loadExecutions(1);
    if (activeTab === 'reports') loadGeneratedReports();
  }, [activeTab, isAuthorizedAdmin, loadExecutions, loadGeneratedReports]);

  // Realtime SSE listener for live automation status delivery & progress
  useEffect(() => {
    if (!isAuthorizedAdmin) return undefined;
    const token = getStoredToken();
    if (!token || typeof EventSource === 'undefined') return undefined;

    const es = new EventSource(getEventsStreamUrl(token));
    let clearTimer = null;

    const handleUpdate = (event) => {
      try {
        const payload = JSON.parse(event.data || '{}');
        if (payload?.scope !== 'automation') return;
        const snapshot = payload?.data;
        if (snapshot) {
          setLiveRun(snapshot);
        }
        if (['execution_finished', 'execution_failed', 'execution_cancelled'].includes(payload?.action)) {
          setBusy(false);
          setCancellingId('');
          if (snapshot?.status === 'Completed') {
            notifyToast({
              type: 'success',
              title: `Automation Completed (${snapshot.reportDate})`,
              message: `Uploaded ${snapshot.uploadedCount ?? 0} of ${snapshot.generatedCount ?? 0} reports to Google Drive.`,
            });
          } else if (snapshot?.status === 'Cancelled') {
            notifyToast({
              type: 'info',
              title: `Execution Cancelled (${snapshot.reportDate})`,
              message: 'Automation run was stopped cleanly.',
            });
          } else if (snapshot?.status === 'Partially Completed' || snapshot?.status === 'Failed') {
            notifyToast({
              type: 'error',
              title: `Automation ${snapshot.status}`,
              message: snapshot.phase || 'Check Execution History for details.',
            });
          }
          loadOverview();
          if (activeTab === 'history') loadExecutions(execPagination.page || 1);
          if (activeTab === 'reports') loadGeneratedReports();
          if (clearTimer) clearTimeout(clearTimer);
          clearTimer = setTimeout(() => {
            setLiveRun((prev) => (prev?.executionId === snapshot?.executionId ? null : prev));
          }, 8000);
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    es.addEventListener('qms-update', handleUpdate);
    return () => {
      if (clearTimer) clearTimeout(clearTimer);
      es.removeEventListener('qms-update', handleUpdate);
      es.close();
    };
  }, [
    isAuthorizedAdmin,
    activeTab,
    execPagination.page,
    loadOverview,
    loadExecutions,
    loadGeneratedReports,
  ]);

  if (!isAuthorizedAdmin) {
    return (
      <section className="panel" aria-label="Unauthorized">
        <div className="empty-state">
          <span>Access denied: Automation Center is restricted to Administrators and QC Managers.</span>
        </div>
      </section>
    );
  }

  async function handleRunNow() {
    if (busy) return;
    const confirmed = await confirmAction({
      title: 'Run Daily Automation Now',
      message: 'Generate all enabled reports for yesterday and upload them to Google Drive now?',
      confirmLabel: 'Run Now',
      tone: 'primary',
    });
    if (!confirmed) return;
    setBusy(true);
    setError('');
    try {
      await qmsApi.runAutomationNow({ async: true });
      notifyToast({
        type: 'info',
        title: 'Automation Started',
        message: 'Live progress is streaming below. You can cancel anytime.',
      });
    } catch (err) {
      reportAlert(setError, err.message || 'Automation run failed.', 'Automation Run');
      setBusy(false);
    }
  }

  async function handleRunForDate() {
    if (busy || !historicalDate) return;
    const confirmed = await confirmAction({
      title: 'Generate Historical Reports',
      message: `Generate and upload reports for ${historicalDate} to Google Drive? Existing files for this date will be safely replaced.`,
      confirmLabel: 'Generate & Upload',
      tone: 'primary',
    });
    if (!confirmed) return;
    setBusy(true);
    setError('');
    try {
      await qmsApi.runAutomationForDate(historicalDate, { async: true });
      notifyToast({
        type: 'info',
        title: `Generating Reports (${historicalDate})`,
        message: 'Live status updates are streaming below.',
      });
    } catch (err) {
      reportAlert(setError, err.message || 'Historical report generation failed.', 'Historical Run');
      setBusy(false);
    }
  }

  async function handleRetryExecution(exec) {
    if (busy || !exec) return;
    const confirmed = await confirmAction({
      title: 'Retry Execution',
      message: `Retry report generation and Drive upload for ${exec.reportDate}?`,
      confirmLabel: 'Retry',
      tone: 'warn',
    });
    if (!confirmed) return;
    setBusy(true);
    setError('');
    try {
      await qmsApi.retryAutomationExecution(exec._id || exec.executionId, { async: true });
      notifyToast({
        type: 'info',
        title: 'Retry Started',
        message: `Re-running automation for ${exec.reportDate}.`,
      });
    } catch (err) {
      reportAlert(setError, err.message || 'Retry failed.', 'Retry');
      setBusy(false);
    }
  }

  async function handleCancelExecution(execOrId) {
    const id = typeof execOrId === 'string' ? execOrId : execOrId?.executionId || execOrId?._id;
    if (!id || cancellingId === id) return;
    const confirmed = await confirmAction({
      title: 'Cancel Running Execution',
      message: `Stop execution ${id}? Any remaining report generations and Google Drive uploads will be aborted.`,
      confirmLabel: 'Cancel Execution',
      tone: 'danger',
    });
    if (!confirmed) return;
    setCancellingId(id);
    try {
      const res = await qmsApi.cancelAutomationExecution(id);
      notifyToast({
        type: 'info',
        title: 'Cancellation Requested',
        message:
          res?.data?.status === 'Cancelled'
            ? `Execution ${id} cancelled.`
            : `Stopping ${id} after current file...`,
      });
      await loadOverview();
      if (activeTab === 'history') await loadExecutions(execPagination.page || 1);
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to cancel execution.', 'Cancel Execution');
    } finally {
      setCancellingId('');
    }
  }

  async function handleConnectDrive() {
    setBusy(true);
    setError('');
    try {
      const res = await qmsApi.getDriveAuthUrl();
      const url = res?.data?.url;
      if (!url) throw new Error('No OAuth URL returned.');
      window.location.href = url;
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to initiate Google Drive OAuth.', 'Google Drive');
      setBusy(false);
    }
  }

  async function handleDisconnectDrive() {
    const confirmed = await confirmAction({
      title: 'Disconnect Google Drive',
      message: 'Disconnect Google Drive from Qualiflow? Automated uploads will pause until reconnected.',
      confirmLabel: 'Disconnect',
      tone: 'danger',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await qmsApi.disconnectDrive();
      notifyToast({
        type: 'info',
        title: 'Google Drive Disconnected',
        message: 'OAuth tokens cleared securely.',
      });
      await loadOverview();
    } catch (err) {
      reportAlert(setError, err.message, 'Google Drive');
    } finally {
      setBusy(false);
    }
  }

  async function handleTestDrive() {
    setBusy(true);
    setError('');
    try {
      await qmsApi.testDriveConnection();
      notifyToast({
        type: 'success',
        title: 'Google Drive Connected',
        message: 'Connection & token refresh verified successfully.',
      });
      await loadOverview();
    } catch (err) {
      reportAlert(setError, err.message || 'Google Drive connection test failed.', 'Google Drive');
      await loadOverview();
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadFolders() {
    setLoadingFolders(true);
    try {
      const res = await qmsApi.listDriveFolders('root');
      setDriveFolders(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to list Drive folders.', 'Google Drive');
    } finally {
      setLoadingFolders(false);
    }
  }

  async function handleSelectFolder(folder) {
    setBusy(true);
    try {
      await qmsApi.selectDriveRootFolder({
        folderId: folder.id,
        folderName: folder.name,
      });
      notifyToast({
        type: 'success',
        title: 'Destination Folder Updated',
        message: `Reports will archive under "${folder.name}".`,
      });
      await loadOverview();
    } catch (err) {
      reportAlert(setError, err.message, 'Google Drive');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettings(e) {
    e?.preventDefault?.();
    if (!settingsForm || busy) return;
    const confirmed = await confirmAction({
      title: 'Save Automation Settings',
      message: 'Save updated schedule, report selections, retry policy, and notification settings?',
      confirmLabel: 'Save Settings',
      tone: 'primary',
    });
    if (!confirmed) return;
    setBusy(true);
    setError('');
    try {
      const emailRecipients = recipientsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await qmsApi.updateAutomationSettings({
        ...settingsForm,
        emailRecipients,
      });
      if (res?.data) setSettingsForm(res.data);
      notifyToast({
        type: 'success',
        title: 'Automation Settings Saved',
        message: 'Configuration updated in MongoDB.',
      });
      await loadOverview();
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to save settings.', 'Automation Settings');
    } finally {
      setBusy(false);
    }
  }

  function toggleReportEnabled(reportKey) {
    setSettingsForm((prev) => ({
      ...prev,
      selectedReports: (prev?.selectedReports || []).map((r) =>
        r.reportKey === reportKey ? { ...r, enabled: !r.enabled } : r
      ),
    }));
  }

  function toggleReportFormat(reportKey, fmt) {
    setSettingsForm((prev) => ({
      ...prev,
      selectedReports: (prev?.selectedReports || []).map((r) => {
        if (r.reportKey !== reportKey) return r;
        const has = (r.formats || []).includes(fmt);
        const nextFormats = has
          ? (r.formats || []).filter((f) => f !== fmt)
          : [...(r.formats || []), fmt];
        return { ...r, formats: nextFormats.length > 0 ? nextFormats : [fmt] };
      }),
    }));
  }

  const metrics = overview?.metrics || {};
  const drive = overview?.drive || {};
  const recentActivity = overview?.recentActivity || [];
  const firstFailedExec = recentActivity.find((r) =>
    ['Failed', 'Partially Completed'].includes(r.status)
  );
  const driveStatusTone =
    drive.status === 'connected' ? 'is-active' : drive.status === 'expired' ? 'is-error' : 'is-warn';

  return (
    <section className="panel ac-root" aria-label="Automation Center">
      <div className="ac-header">
        <div>
          <div className="ac-title-row">
            <h2>Automation Center</h2>
            <span className={`ac-status-badge ${metrics.automationEnabled ? 'is-active' : ''}`}>
              <span className="ac-status-dot" aria-hidden="true" />
              {metrics.automationEnabled ? 'Active' : 'Paused'}
            </span>
            <span className={`ac-status-badge ${driveStatusTone}`}>
              <span className="ac-status-dot" aria-hidden="true" />
              Drive: {drive.status || 'disconnected'}
            </span>
          </div>
          <p className="ac-subtitle">
            Daily QMS PDF &amp; Excel generation at {settingsForm?.executionTime || '00:05'}{' '}
            {settingsForm?.timezone || 'Asia/Kolkata'} with date-structured Google Drive archival.
          </p>
        </div>

        <div className="ac-header-actions">
          {loading && <SyncStatusBadge label="Syncing..." />}
          {drive.rootFolderId && (
            <a
              className="btn btn-ghost tm-btn-icon"
              href={`https://drive.google.com/drive/folders/${drive.rootFolderId}`}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>Open Drive</span>
            </a>
          )}
          <button
            type="button"
            className="btn btn-primary tm-btn-icon"
            disabled={busy || loading || Boolean(liveRun && !['Completed', 'Partially Completed', 'Failed', 'Cancelled'].includes(liveRun.status))}
            onClick={handleRunNow}
          >
            <Play size={14} strokeWidth={2} aria-hidden="true" />
            <span>{busy ? 'Running...' : 'Run Now'}</span>
          </button>
        </div>
      </div>

      {liveRun && (
        <div className="ac-live-card" role="status" aria-live="polite">
          <div className="ac-live-head">
            <div className="ac-live-meta">
              <span className="ac-code">{liveRun.executionId}</span>
              <strong>{liveRun.phase || liveRun.status}</strong>
              <span
                className={`ac-status-badge ${
                  liveRun.status === 'Completed'
                    ? 'is-active'
                    : liveRun.status === 'Failed'
                      ? 'is-error'
                      : liveRun.status === 'Cancelled'
                        ? ''
                        : 'is-warn'
                }`}
              >
                <span className="ac-status-dot" aria-hidden="true" />
                {liveRun.status}
              </span>
            </div>

            <div className="ac-header-actions">
              {!['Completed', 'Partially Completed', 'Failed', 'Cancelled'].includes(liveRun.status) ? (
                <button
                  type="button"
                  className="btn btn-ghost tm-btn-icon"
                  style={{ color: '#dc2626', borderColor: '#fecaca', height: 32 }}
                  disabled={cancellingId === liveRun.executionId || liveRun.cancelRequested}
                  onClick={() => handleCancelExecution(liveRun.executionId)}
                >
                  <Square size={13} aria-hidden="true" />
                  <span>{liveRun.cancelRequested ? 'Cancelling...' : 'Cancel Run'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ height: 30, padding: '0 10px', fontSize: '0.78rem' }}
                  onClick={() => setLiveRun(null)}
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>

          <div className="ac-progress-track">
            <div
              className={`ac-progress-fill ${
                liveRun.status === 'Completed'
                  ? 'is-done'
                  : liveRun.status === 'Failed'
                    ? 'is-error'
                    : liveRun.status === 'Cancelled'
                      ? 'is-cancelled'
                      : ''
              }`}
              style={{ width: `${Math.max(4, Math.min(100, Number(liveRun.percent || 5)))}%` }}
            />
          </div>

          <div className="ac-live-stats">
            <span>
              Report Date: <strong>{liveRun.reportDate}</strong>
              {liveRun.currentFile ? ` · Current: ${liveRun.currentFile}` : ''}
            </span>
            <span>
              Generated: <strong>{liveRun.generatedCount ?? 0}</strong> · Uploaded:{' '}
              <strong>{liveRun.uploadedCount ?? 0}</strong> · Failed:{' '}
              <strong>{liveRun.failedCount ?? 0}</strong> ({liveRun.percent ?? 0}%)
            </span>
          </div>

          {Array.isArray(liveRun.recentFiles) && liveRun.recentFiles.length > 0 && (
            <div className="ac-live-files">
              {liveRun.recentFiles.map((f, idx) => (
                <span
                  key={`${f.fileName}-${idx}`}
                  className={`ac-live-file-chip ${f.status === 'failed' ? 'is-failed' : ''}`}
                >
                  <span>{f.fileName}</span>
                  {f.driveFileUrl && (
                    <a href={f.driveFileUrl} target="_blank" rel="noreferrer" className="btn-link-inline">
                      Drive
                    </a>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <SlidingTabList
        activeKey={activeTab}
        className="ac-tabs"
        ariaLabel="Automation Sections"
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
        <TasksSkeletonGrid count={4} label="Loading Automation Center" />
      ) : (
        <>
          {/* 1. OVERVIEW TAB */}
          {activeTab === 'overview' && (
            <>
              <div className="ac-kpi-row">
                <div className="ac-kpi-card">
                  <div className="ac-kpi-top">
                    <span>Reports Generated</span>
                    <FileSpreadsheet size={15} aria-hidden="true" />
                  </div>
                  <strong className="ac-kpi-value">{metrics.totalReportsGenerated ?? 0}</strong>
                  <span className="ac-kpi-meta">
                    {(settingsForm?.selectedReports || []).filter((r) => r.enabled).length} report types active
                  </span>
                </div>

                <div className="ac-kpi-card">
                  <div className="ac-kpi-top">
                    <span>Successful Uploads</span>
                    <Cloud size={15} aria-hidden="true" />
                  </div>
                  <strong className="ac-kpi-value">{metrics.totalSuccessfulUploads ?? 0}</strong>
                  <span className="ac-kpi-meta">
                    {drive.accountEmail || 'No Drive account linked'}
                  </span>
                </div>

                <div className="ac-kpi-card">
                  <div className="ac-kpi-top">
                    <span>Success Rate</span>
                    <CheckCircle2 size={15} aria-hidden="true" />
                  </div>
                  <strong className="ac-kpi-value">{metrics.successRate ?? 100}%</strong>
                  <span className="ac-kpi-meta">
                    Last run: {fmtDateTime(metrics.lastSuccessfulExecution)}
                  </span>
                </div>

                <div className="ac-kpi-card">
                  <div className="ac-kpi-top">
                    <span>Failed / Pending</span>
                    <ShieldAlert size={15} aria-hidden="true" />
                  </div>
                  <strong className="ac-kpi-value">
                    {metrics.failedExecutions ?? 0} / {metrics.pendingJobs ?? 0}
                  </strong>
                  <span className="ac-kpi-meta">
                    {(metrics.failedExecutions || 0) > 0 ? 'Retry available below' : 'All jobs healthy'}
                  </span>
                </div>
              </div>

              <div className="ac-overview-grid">
                <div className="ac-card">
                  <div className="ac-card-head">
                    <div>
                      <h3>Schedule &amp; Target</h3>
                      <p className="ac-card-desc">Next run &amp; manual historical backfill</p>
                    </div>
                  </div>
                  <div className="ac-card-body">
                    <div className="ac-kv-list">
                      <div className="ac-kv-row">
                        <span className="ac-kv-label">Next Scheduled Run</span>
                        <span className="ac-kv-value">{fmtDateTime(metrics.nextScheduledExecution)}</span>
                      </div>
                      <div className="ac-kv-row">
                        <span className="ac-kv-label">Frequency</span>
                        <span className="ac-kv-value" style={{ textTransform: 'capitalize' }}>
                          {settingsForm?.frequency || 'daily'} · {settingsForm?.executionTime || '00:05'}
                        </span>
                      </div>
                      <div className="ac-kv-row">
                        <span className="ac-kv-label">Destination Root</span>
                        <span className="ac-kv-value">
                          {drive.rootFolderName || 'Qualiflow - Daily Reports'}
                        </span>
                      </div>
                    </div>

                    <hr className="ac-divider" />

                    <div className="ac-field" style={{ marginBottom: 10 }}>
                      <label htmlFor="ac-hist-date">Generate for Historical Date</label>
                      <div className="ac-inline-run">
                        <input
                          id="ac-hist-date"
                          type="date"
                          className="ac-input"
                          value={historicalDate}
                          onChange={(e) => setHistoricalDate(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn btn-ghost tm-btn-icon"
                          disabled={busy}
                          onClick={handleRunForDate}
                        >
                          <Calendar size={14} aria-hidden="true" />
                          <span>Generate</span>
                        </button>
                        {firstFailedExec && (
                          <button
                            type="button"
                            className="btn btn-ghost tm-btn-icon"
                            disabled={busy}
                            onClick={() => handleRetryExecution(firstFailedExec)}
                          >
                            <RotateCcw size={14} aria-hidden="true" />
                            <span>Retry Failed</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="ac-card">
                  <div className="ac-card-head">
                    <div>
                      <h3>Recent Executions</h3>
                      <p className="ac-card-desc">Latest scheduled and manual runs</p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ height: 30, padding: '0 10px', fontSize: '0.78rem' }}
                      onClick={() => setActiveTab('history')}
                    >
                      View All
                    </button>
                  </div>

                  {recentActivity.length === 0 ? (
                    <div className="ac-empty">
                      No executions recorded yet. Use <strong>Run Now</strong> or pick a historical date.
                    </div>
                  ) : (
                    <div className="ac-table-wrap">
                      <table className="ac-table">
                        <thead>
                          <tr>
                            <th>Execution ID</th>
                            <th>Report Date</th>
                            <th>Status</th>
                            <th>Uploaded</th>
                            <th>Started</th>
                            <th style={{ textAlign: 'right' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recentActivity.map((ex) => (
                            <tr key={ex._id || ex.executionId}>
                              <td><span className="ac-code">{ex.executionId}</span></td>
                              <td>{ex.reportDate}</td>
                              <td>
                                <span className={`kb-status-pill ${STATUS_CLASS[ex.status] || 'kb-count-todo'}`}>
                                  {ex.status}
                                </span>
                              </td>
                              <td>
                                {ex.uploadedCount ?? 0} / {ex.generatedCount ?? 0}
                                {ex.failedCount > 0 ? ` (${ex.failedCount} err)` : ''}
                              </td>
                              <td>{fmtDateTime(ex.startedAt)}</td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', gap: 6 }}>
                                  {['Generating Reports', 'Uploading', 'Pending', 'Retrying'].includes(ex.status) && (
                                    <button
                                      type="button"
                                      className="btn btn-ghost"
                                      style={{ height: 28, padding: '0 10px', fontSize: '0.78rem', color: '#dc2626' }}
                                      disabled={cancellingId === ex.executionId}
                                      onClick={() => handleCancelExecution(ex)}
                                    >
                                      Cancel
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-ghost"
                                    style={{ height: 28, padding: '0 10px', fontSize: '0.78rem' }}
                                    onClick={() => setSelectedExecution(ex)}
                                  >
                                    Details
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* 2. SCHEDULED REPORTS TAB */}
          {activeTab === 'reports' && settingsForm && (
            <>
              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>Report Selection &amp; Export Formats</h3>
                    <p className="ac-card-desc">
                      Toggle which QMS reports are generated and archived to Google Drive.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary tm-btn-icon"
                    disabled={busy}
                    onClick={handleSaveSettings}
                  >
                    <Save size={14} aria-hidden="true" />
                    <span>Save Selection</span>
                  </button>
                </div>

                <div className="ac-table-wrap">
                  <table className="ac-table">
                    <thead>
                      <tr>
                        <th>Report Name</th>
                        <th style={{ width: 110 }}>Active</th>
                        <th style={{ width: 200 }}>Formats</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(settingsForm.selectedReports || []).map((rep) => {
                        const hasPdf = (rep.formats || []).includes('pdf');
                        const hasXlsx = (rep.formats || []).includes('xlsx');
                        return (
                          <tr key={rep.reportKey}>
                            <td>
                              <strong>{rep.reportName}</strong>
                            </td>
                            <td>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={Boolean(rep.enabled)}
                                aria-label={`Toggle ${rep.reportName}`}
                                className={`ac-switch ${rep.enabled ? 'is-on' : ''}`}
                                onClick={() => toggleReportEnabled(rep.reportKey)}
                              >
                                <span className="ac-switch-thumb" />
                              </button>
                            </td>
                            <td>
                              <div style={{ display: 'inline-flex', gap: 6 }}>
                                <button
                                  type="button"
                                  disabled={!rep.enabled}
                                  className={`ac-format-chip ${hasPdf ? 'is-on' : ''}`}
                                  onClick={() => toggleReportFormat(rep.reportKey, 'pdf')}
                                >
                                  PDF
                                </button>
                                <button
                                  type="button"
                                  disabled={!rep.enabled}
                                  className={`ac-format-chip ${hasXlsx ? 'is-on' : ''}`}
                                  onClick={() => toggleReportFormat(rep.reportKey, 'xlsx')}
                                >
                                  XLSX
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>Archived Reports</h3>
                    <p className="ac-card-desc">Recently generated PDF and Excel files</p>
                  </div>
                </div>
                {generatedReports.length === 0 ? (
                  <div className="ac-empty">No generated report records yet.</div>
                ) : (
                  <div className="ac-table-wrap">
                    <table className="ac-table">
                      <thead>
                        <tr>
                          <th>Report Date</th>
                          <th>File</th>
                          <th>Format</th>
                          <th>Records</th>
                          <th>Size</th>
                          <th>Status</th>
                          <th style={{ textAlign: 'right' }}>Drive</th>
                        </tr>
                      </thead>
                      <tbody>
                        {generatedReports.map((r) => (
                          <tr key={r._id}>
                            <td>{r.reportDate}</td>
                            <td><strong>{r.fileName}</strong></td>
                            <td><span className="ac-code">{String(r.format || '').toUpperCase()}</span></td>
                            <td>{r.recordCount ?? 0}</td>
                            <td>{fmtBytes(r.sizeBytes)}</td>
                            <td>
                              <span className={`kb-status-pill ${r.status === 'uploaded' ? 'kb-count-complete' : 'kb-count-todo'}`}>
                                {r.status}
                              </span>
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              {r.driveFileUrl ? (
                                <a href={r.driveFileUrl} target="_blank" rel="noreferrer" className="btn-link-inline">
                                  Open
                                </a>
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {/* 3. GOOGLE DRIVE INTEGRATION TAB */}
          {activeTab === 'drive' && (
            <div className="ac-drive-grid">
              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>Google Drive OAuth 2.0</h3>
                    <p className="ac-card-desc">Server-side encrypted token storage</p>
                  </div>
                  <span className={`ac-status-badge ${driveStatusTone}`}>
                    <span className="ac-status-dot" aria-hidden="true" />
                    {drive.status || 'disconnected'}
                  </span>
                </div>
                <div className="ac-card-body">
                  <div className="ac-kv-list">
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">Account</span>
                      <span className="ac-kv-value">
                        {drive.accountEmail
                          ? `${drive.accountName || drive.accountEmail} (${drive.accountEmail})`
                          : 'Not connected'}
                      </span>
                    </div>
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">Last Verified</span>
                      <span className="ac-kv-value">{fmtDateTime(drive.lastTestedAt)}</span>
                    </div>
                  </div>

                  {drive.lastError && (
                    <div className="auth-error" role="alert" style={{ marginTop: 12 }}>
                      {drive.lastError}
                    </div>
                  )}

                  {!drive.configured && (
                    <div className="notice-info" style={{ marginTop: 12 }}>
                      <ShieldAlert size={15} style={{ marginRight: 6 }} />
                      <span>
                        Set <code>GOOGLE_DRIVE_CLIENT_ID</code>, <code>GOOGLE_DRIVE_CLIENT_SECRET</code>, and{' '}
                        <code>GOOGLE_DRIVE_REDIRECT_URI</code> on the backend.
                      </span>
                    </div>
                  )}

                  <div className="ac-inline-run" style={{ marginTop: 14 }}>
                    <button
                      type="button"
                      className="btn btn-primary tm-btn-icon"
                      disabled={busy || !drive.configured}
                      onClick={handleConnectDrive}
                    >
                      <Cloud size={14} aria-hidden="true" />
                      <span>
                        {drive.status === 'connected' ? 'Reconnect' : 'Connect Google Drive'}
                      </span>
                    </button>
                    {drive.status !== 'disconnected' && (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost tm-btn-icon"
                          disabled={busy}
                          onClick={handleTestDrive}
                        >
                          <CheckCircle2 size={14} aria-hidden="true" />
                          <span>Test</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost tm-btn-icon"
                          style={{ color: '#dc2626' }}
                          disabled={busy}
                          onClick={handleDisconnectDrive}
                        >
                          <Unplug size={14} aria-hidden="true" />
                          <span>Disconnect</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>Destination Folder Hierarchy</h3>
                    <p className="ac-card-desc">Auto-organized by Year, Month, and Date</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost tm-btn-icon"
                    disabled={loadingFolders || drive.status !== 'connected'}
                    onClick={handleLoadFolders}
                  >
                    <FolderOpen size={14} aria-hidden="true" />
                    <span>{loadingFolders ? 'Loading...' : 'Browse Folders'}</span>
                  </button>
                </div>
                <div className="ac-card-body">
                  <div className="ac-path-preview" aria-label="Folder structure preview">
                    <FolderOpen size={14} aria-hidden="true" />
                    <span>{drive.rootFolderName || 'Qualiflow - Daily Reports'}</span>
                    <span>/</span>
                    <span>2026</span>
                    <span>/</span>
                    <span>December</span>
                    <span>/</span>
                    <span>10-12-2026</span>
                  </div>
                  <p className="ac-card-desc" style={{ marginTop: 8 }}>
                    {drive.rootFolderId
                      ? `Linked Folder ID: ${drive.rootFolderId}`
                      : 'Root folder will be created automatically on first upload.'}
                  </p>

                  {driveFolders.length > 0 && (
                    <div className="ac-folder-list">
                      {driveFolders.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          className={`ac-folder-btn ${drive.rootFolderId === f.id ? 'is-selected' : ''}`}
                          disabled={busy}
                          onClick={() => handleSelectFolder(f)}
                        >
                          <FolderOpen size={13} aria-hidden="true" />
                          <span>{f.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 4. EXECUTION HISTORY TAB */}
          {activeTab === 'history' && (
            <div className="ac-card">
              <div className="ac-card-head">
                <div>
                  <h3>Execution History</h3>
                  <p className="ac-card-desc">Audit trail of report runs and upload outcomes</p>
                </div>
                <div className="ac-filter-bar">
                  <div className="kb-search-box" style={{ minWidth: 210 }}>
                    <span className="kb-search-icon" aria-hidden="true">
                      <Search size={14} />
                    </span>
                    <input
                      type="search"
                      placeholder="Search ID, initiator..."
                      value={execSearch}
                      onChange={(e) => setExecSearch(e.target.value)}
                    />
                  </div>
                  <input
                    type="date"
                    className="ac-input"
                    aria-label="Filter by report date"
                    value={execDateFilter}
                    onChange={(e) => setExecDateFilter(e.target.value)}
                  />
                  <select
                    className="ac-select"
                    aria-label="Filter by status"
                    value={execStatusFilter}
                    onChange={(e) => setExecStatusFilter(e.target.value)}
                  >
                    <option value="">All Statuses</option>
                    {Object.keys(STATUS_CLASS).map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-ghost tm-btn-icon"
                    onClick={() => loadExecutions(1)}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>Apply</span>
                  </button>
                </div>
              </div>

              {executions.length === 0 ? (
                <div className="ac-empty">No execution logs match your filters.</div>
              ) : (
                <div className="ac-table-wrap">
                  <table className="ac-table">
                    <thead>
                      <tr>
                        <th>Execution ID</th>
                        <th>Report Date</th>
                        <th>Trigger</th>
                        <th>Status</th>
                        <th>Gen / Up / Err</th>
                        <th>Duration</th>
                        <th>Initiated By</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {executions.map((ex) => (
                        <tr key={ex._id || ex.executionId}>
                          <td><span className="ac-code">{ex.executionId}</span></td>
                          <td>{ex.reportDate}</td>
                          <td style={{ textTransform: 'capitalize' }}>{ex.triggerType}</td>
                          <td>
                            <span className={`kb-status-pill ${STATUS_CLASS[ex.status] || 'kb-count-todo'}`}>
                              {ex.status}
                            </span>
                          </td>
                          <td>
                            {ex.generatedCount ?? 0} / {ex.uploadedCount ?? 0} / {ex.failedCount ?? 0}
                          </td>
                          <td>{ex.durationMs ? `${(ex.durationMs / 1000).toFixed(1)}s` : '—'}</td>
                          <td>{ex.initiatedBy || '—'}</td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ height: 28, padding: '0 10px', fontSize: '0.78rem' }}
                                onClick={() => setSelectedExecution(ex)}
                              >
                                Details
                              </button>
                              {['Generating Reports', 'Uploading', 'Pending', 'Retrying'].includes(ex.status) && (
                                <button
                                  type="button"
                                  className="btn btn-ghost"
                                  style={{ height: 28, padding: '0 10px', fontSize: '0.78rem', color: '#dc2626' }}
                                  disabled={cancellingId === ex.executionId}
                                  onClick={() => handleCancelExecution(ex)}
                                >
                                  Cancel
                                </button>
                              )}
                              {['Failed', 'Partially Completed', 'Cancelled'].includes(ex.status) && (
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  style={{ height: 28, padding: '0 10px', fontSize: '0.78rem' }}
                                  disabled={busy}
                                  onClick={() => handleRetryExecution(ex)}
                                >
                                  Retry
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {execPagination.totalPages > 1 && (
                <div className="ac-pagination">
                  <span>
                    Page {execPagination.page} of {execPagination.totalPages}
                  </span>
                  <div style={{ display: 'inline-flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={execPagination.page <= 1}
                      onClick={() => loadExecutions(execPagination.page - 1)}
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={execPagination.page >= execPagination.totalPages}
                      onClick={() => loadExecutions(execPagination.page + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 5. AUTOMATION SETTINGS TAB */}
          {activeTab === 'settings' && settingsForm && (
            <form className="ac-settings-sections" onSubmit={handleSaveSettings} noValidate>
              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>Schedule &amp; Trigger</h3>
                    <p className="ac-card-desc">Configure execution cadence and active state</p>
                  </div>
                </div>
                <div className="ac-card-body">
                  <div className="ac-form-grid" style={{ marginBottom: 14 }}>
                    <div className="ac-field">
                      <label htmlFor="auto-name">Automation Name</label>
                      <input
                        id="auto-name"
                        className="ac-input"
                        type="text"
                        value={settingsForm.automationName || ''}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({ ...prev, automationName: e.target.value }))
                        }
                      />
                    </div>
                    <div className="ac-field">
                      <label htmlFor="auto-freq">Frequency</label>
                      <select
                        id="auto-freq"
                        className="ac-select"
                        value={settingsForm.frequency || 'daily'}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({ ...prev, frequency: e.target.value }))
                        }
                      >
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                      </select>
                    </div>
                    <div className="ac-field">
                      <label htmlFor="auto-time">Execution Time (HH:MM)</label>
                      <input
                        id="auto-time"
                        className="ac-input"
                        type="time"
                        value={settingsForm.executionTime || '00:05'}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({ ...prev, executionTime: e.target.value }))
                        }
                      />
                    </div>
                    <div className="ac-field">
                      <label htmlFor="auto-tz">Timezone</label>
                      <select
                        id="auto-tz"
                        className="ac-select"
                        value={settingsForm.timezone || 'Asia/Kolkata'}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({ ...prev, timezone: e.target.value }))
                        }
                      >
                        <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                        <option value="UTC">UTC</option>
                      </select>
                    </div>
                  </div>

                  <div className="ac-toggle-row">
                    <div>
                      <div className="ac-toggle-title">Enable Scheduled Automation</div>
                      <div className="ac-toggle-hint">
                        Runs automatically via GitHub Actions scheduler at the configured time.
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
                </div>
              </div>

              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>Storage &amp; Retry Policy</h3>
                    <p className="ac-card-desc">Destination folder naming and failure recovery</p>
                  </div>
                </div>
                <div className="ac-card-body">
                  <div className="ac-form-grid">
                    <div className="ac-field">
                      <label htmlFor="auto-root-folder">Drive Root Folder Name</label>
                      <input
                        id="auto-root-folder"
                        className="ac-input"
                        type="text"
                        value={settingsForm.driveRootFolderName || 'Qualiflow - Daily Reports'}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({
                            ...prev,
                            driveRootFolderName: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="ac-field">
                      <label htmlFor="auto-empty-handling">Empty Report Handling</label>
                      <select
                        id="auto-empty-handling"
                        className="ac-select"
                        value={settingsForm.emptyReportHandling || 'generate_empty'}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({
                            ...prev,
                            emptyReportHandling: e.target.value,
                          }))
                        }
                      >
                        <option value="generate_empty">Generate Empty Report</option>
                        <option value="skip_empty">Skip When 0 Records</option>
                      </select>
                    </div>
                    <div className="ac-field">
                      <label htmlFor="auto-retries">Max Retry Attempts</label>
                      <input
                        id="auto-retries"
                        className="ac-input"
                        type="number"
                        min="0"
                        max="10"
                        value={settingsForm.retryAttempts ?? 3}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({
                            ...prev,
                            retryAttempts: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                    <div className="ac-field">
                      <label htmlFor="auto-retry-interval">Retry Interval (Minutes)</label>
                      <input
                        id="auto-retry-interval"
                        className="ac-input"
                        type="number"
                        min="1"
                        max="1440"
                        value={settingsForm.retryIntervalMinutes ?? 15}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({
                            ...prev,
                            retryIntervalMinutes: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>Email Notifications</h3>
                    <p className="ac-card-desc">Alert recipients for run completion or failure</p>
                  </div>
                </div>
                <div className="ac-card-body">
                  <div className="ac-field" style={{ marginBottom: 12 }}>
                    <label htmlFor="auto-recipients">Recipients (comma-separated)</label>
                    <input
                      id="auto-recipients"
                      className="ac-input"
                      type="text"
                      placeholder="qc.head@company.com, admin@company.com"
                      value={recipientsText}
                      onChange={(e) => setRecipientsText(e.target.value)}
                    />
                  </div>

                  <div className="ac-toggle-row">
                    <div>
                      <div className="ac-toggle-title">Notify on Success</div>
                      <div className="ac-toggle-hint">Send summary email with Drive folder link.</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(settingsForm.notifyOnSuccess)}
                      className={`ac-switch ${settingsForm.notifyOnSuccess ? 'is-on' : ''}`}
                      onClick={() =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          notifyOnSuccess: !prev.notifyOnSuccess,
                        }))
                      }
                    >
                      <span className="ac-switch-thumb" />
                    </button>
                  </div>

                  <div className="ac-toggle-row">
                    <div>
                      <div className="ac-toggle-title">Notify on Failure / Partial Failure</div>
                      <div className="ac-toggle-hint">Send alert when Drive auth or uploads fail.</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(settingsForm.notifyOnFailure)}
                      className={`ac-switch ${settingsForm.notifyOnFailure ? 'is-on' : ''}`}
                      onClick={() =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          notifyOnFailure: !prev.notifyOnFailure,
                        }))
                      }
                    >
                      <span className="ac-switch-thumb" />
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-primary tm-btn-icon" disabled={busy}>
                  <Save size={14} aria-hidden="true" />
                  <span>{busy ? 'Saving...' : 'Save Automation Settings'}</span>
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {/* EXECUTION DETAILS MODAL */}
      {selectedExecution &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Execution Details"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedExecution(null);
            }}
          >
            <div className="modal-card modal-card-wide">
              <div className="modal-header">
                <div>
                  <h3>Execution {selectedExecution.executionId}</h3>
                  <p className="ac-subtitle">
                    Report Date: <strong>{selectedExecution.reportDate}</strong> · Status:{' '}
                    <strong>{selectedExecution.status}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  className="modal-close-icon-btn"
                  aria-label="Close details"
                  onClick={() => setSelectedExecution(null)}
                >
                  <X size={16} />
                </button>
              </div>

              {selectedExecution.driveFolderUrl && (
                <div style={{ marginBottom: 12 }}>
                  <a
                    href={selectedExecution.driveFolderUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-ghost tm-btn-icon"
                  >
                    <ExternalLink size={14} aria-hidden="true" />
                    <span>Open Date Folder in Google Drive</span>
                  </a>
                </div>
              )}

              {selectedExecution.errorDetails && (
                <div className="auth-error" style={{ marginBottom: 12 }}>
                  {selectedExecution.errorDetails}
                </div>
              )}

              <div className="ac-table-wrap" style={{ maxHeight: '45vh', overflowY: 'auto' }}>
                <table className="ac-table">
                  <thead>
                    <tr>
                      <th>File</th>
                      <th>Format</th>
                      <th>Size</th>
                      <th>Status</th>
                      <th>Link</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedExecution.fileLinks || []).map((f, i) => (
                      <tr key={i}>
                        <td>{f.fileName}</td>
                        <td><span className="ac-code">{String(f.format || '').toUpperCase()}</span></td>
                        <td>{fmtBytes(f.sizeBytes)}</td>
                        <td>{f.status}</td>
                        <td>
                          {f.driveFileUrl ? (
                            <a href={f.driveFileUrl} target="_blank" rel="noreferrer" className="btn-link-inline">
                              Open
                            </a>
                          ) : f.error ? (
                            <span style={{ color: '#dc2626', fontSize: '0.8rem' }}>{f.error}</span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}
