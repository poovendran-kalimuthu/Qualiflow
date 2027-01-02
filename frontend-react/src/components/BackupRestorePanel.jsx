import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cloud,
  DatabaseBackup,
  Download,
  ExternalLink,
  FileArchive,
  FolderOpen,
  HardDrive,
  History,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  ServerCrash,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { getEventsStreamUrl, getStoredToken, qmsApi } from '../api/client.js';
import { SlidingTabList } from './ui/SlidingTabList.jsx';
import { confirmAction } from '../utils/confirmBus.js';
import { notifyToast, reportAlert } from '../utils/toastBus.js';
import Modal from './Modal.jsx';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';

const TABS = [
  { id: 'overview', label: 'Backups & Overview', icon: DatabaseBackup },
  { id: 'restores', label: 'Restoration History', icon: History },
  { id: 'audit', label: 'Security Audit Log', icon: ShieldCheck },
  { id: 'dr', label: 'Schedule & Recovery Setup', icon: Cloud },
];

const RESTORE_STAGE_LIST = [
  { stage: 1, label: 'Preparing restoration' },
  { stage: 2, label: 'Creating current database backup' },
  { stage: 3, label: 'Uploading recovery backup' },
  { stage: 4, label: 'Downloading selected backup' },
  { stage: 5, label: 'Validating archive' },
  { stage: 6, label: 'Enabling maintenance mode' },
  { stage: 7, label: 'Restoring database' },
  { stage: 8, label: 'Verifying database' },
  { stage: 9, label: 'Restoring application availability' },
  { stage: 10, label: 'Completed' },
];

const BACKUP_STATUS_CLASS = {
  verified: 'kb-count-complete',
  completed: 'kb-count-complete',
  running: 'kb-count-progress',
  failed: 'kb-count-todo',
};

const RESTORE_STATUS_CLASS = {
  completed: 'kb-count-complete',
  rolled_back: 'kb-count-review',
  failed: 'kb-count-todo',
};

function fmtDateTime(val) {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function fmtBytes(bytes = 0) {
  const n = Number(bytes || 0);
  if (!n) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fmtDuration(ms = 0) {
  const n = Number(ms || 0);
  if (!n) return '—';
  if (n < 1000) return `${n} ms`;
  const secs = n / 1000;
  if (secs < 60) return `${secs.toFixed(1)}s`;
  const mins = Math.floor(secs / 60);
  const rem = Math.round(secs % 60);
  return `${mins}m ${rem}s`;
}

function fmtRelativeNext(targetIso) {
  if (!targetIso) return '';
  const diffMs = new Date(targetIso).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Due soon';
  const totalMins = Math.round(diffMs / 60000);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `in ${hrs}h ${mins}m`;
}

export default function BackupRestorePanel({ currentUser, onDatabaseRestored }) {
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [overview, setOverview] = useState(null);
  const [backups, setBackups] = useState([]);
  const [backupsPagination, setBackupsPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [backupSearch, setBackupSearch] = useState('');
  const [backupTypeFilter, setBackupTypeFilter] = useState('');
  const [backupStatusFilter, setBackupStatusFilter] = useState('');

  const [restores, setRestores] = useState([]);
  const [restoresPagination, setRestoresPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [selectedRestoreDetail, setSelectedRestoreDetail] = useState(null);

  const [auditLogs, setAuditLogs] = useState([]);
  const [auditPagination, setAuditPagination] = useState({ page: 1, totalPages: 1, total: 0 });

  // Active operations
  const [liveBackup, setLiveBackup] = useState(null);
  const [liveRestore, setLiveRestore] = useState(null);
  const [downloadingId, setDownloadingId] = useState('');

  // Restore confirmation modal state
  const [restoreTarget, setRestoreTarget] = useState(null);
  const [restoreMode, setRestoreMode] = useState('staging');
  const [restoreAck, setRestoreAck] = useState(false);
  const [restorePhrase, setRestorePhrase] = useState('');
  const [submittingRestore, setSubmittingRestore] = useState(false);

  const pollTimerRef = useRef(null);
  const isAdmin = currentUser?.role === 'Administration';

  const loadOverview = useCallback(async () => {
    setError('');
    try {
      const [ovRes, actRestoreRes] = await Promise.all([
        qmsApi.getBackupOverview(),
        qmsApi.getActiveRestoreStatus().catch(() => ({ data: null })),
      ]);
      const data = ovRes?.data || null;
      setOverview(data);
      if (data?.activeBackup) {
        setLiveBackup(data.activeBackup);
      }
      if (actRestoreRes?.data) {
        setLiveRestore(actRestoreRes.data);
      }
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to load Backup overview.', 'Backup & Restore');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadBackups = useCallback(
    async (page = 1) => {
      try {
        const res = await qmsApi.listBackups({
          page,
          limit: 12,
          q: backupSearch,
          backupType: backupTypeFilter,
          status: backupStatusFilter,
        });
        setBackups(Array.isArray(res?.data) ? res.data : []);
        if (res?.pagination) setBackupsPagination(res.pagination);
      } catch (err) {
        reportAlert(setError, err.message || 'Failed to load backup history.', 'Backups');
      }
    },
    [backupSearch, backupTypeFilter, backupStatusFilter]
  );

  const loadRestoreHistory = useCallback(async (page = 1) => {
    try {
      const res = await qmsApi.listRestoreHistory({ page, limit: 12 });
      setRestores(Array.isArray(res?.data) ? res.data : []);
      if (res?.pagination) setRestoresPagination(res.pagination);
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to load restoration history.', 'Restore History');
    }
  }, []);

  const loadAuditLogs = useCallback(async (page = 1) => {
    try {
      const res = await qmsApi.listBackupAuditLogs({ page, limit: 20 });
      setAuditLogs(Array.isArray(res?.data) ? res.data : []);
      if (res?.pagination) setAuditPagination(res.pagination);
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to load backup audit logs.', 'Audit Log');
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      loadOverview(),
      loadBackups(backupsPagination.page || 1),
      loadRestoreHistory(restoresPagination.page || 1),
    ]);
  }, [loadOverview, loadBackups, loadRestoreHistory, backupsPagination.page, restoresPagination.page]);

  useEffect(() => {
    if (!isAdmin) return;
    loadOverview();
    loadBackups(1);
    loadRestoreHistory(1);
  }, [isAdmin, loadOverview, loadBackups, loadRestoreHistory]);

  useEffect(() => {
    if (!isAdmin) return;
    if (activeTab === 'restores') loadRestoreHistory(1);
    if (activeTab === 'audit') loadAuditLogs(1);
  }, [activeTab, isAdmin, loadRestoreHistory, loadAuditLogs]);

  // Handle Google Drive OAuth redirect notice (?drive=connected)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const driveParam = params.get('drive');
    if (driveParam === 'connected') {
      notifyToast({
        type: 'success',
        title: 'Google Drive Connected',
        message: 'Google Drive integration verified for database backups.',
      });
      loadOverview();
      params.delete('drive');
      const qs = params.toString();
      window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
    } else if (driveParam === 'error') {
      notifyToast({
        type: 'error',
        title: 'Google Drive Connection Failed',
        message: params.get('reason') || 'Authorization failed.',
      });
      params.delete('drive');
      params.delete('reason');
      const qs = params.toString();
      window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
    }
  }, [loadOverview]);

  // Realtime SSE stream for live backup & 10-stage restore status
  useEffect(() => {
    if (!isAdmin || typeof EventSource === 'undefined') return undefined;
    const token = getStoredToken();
    if (!token) return undefined;

    const es = new EventSource(getEventsStreamUrl());

    const handleSse = (event) => {
      try {
        const payload = JSON.parse(event.data || '{}');
        if (payload?.scope === 'backup' && payload?.data) {
          setLiveBackup(payload.data);
          if (['backup_completed', 'backup_failed'].includes(payload.action)) {
            setBusy(false);
            if (payload.action === 'backup_completed') {
              notifyToast({
                type: 'success',
                title: 'Database Backup Verified',
                message: `${payload.data.filename} (${fmtBytes(payload.data.sizeBytes)}) uploaded & verified on Google Drive.`,
              });
            } else {
              notifyToast({
                type: 'error',
                title: 'Database Backup Failed',
                message: payload.data.error || payload.data.phase || 'Backup failed.',
              });
            }
            loadOverview();
            loadBackups(1);
          }
        }

        if (payload?.scope === 'restore' && payload?.data) {
          setLiveRestore(payload.data);
          if (['restore_completed', 'restore_failed', 'restore_rolled_back'].includes(payload.action)) {
            setBusy(false);
            if (payload.action === 'restore_completed') {
              notifyToast({
                type: 'success',
                title: 'Database Restoration Completed',
                message: `Restored ${payload.data.selectedBackupFilename} into ${payload.data.targetDatabase}.`,
              });
              if (payload.data.targetMode === 'production') {
                onDatabaseRestored?.();
              }
            } else if (payload.action === 'restore_rolled_back') {
              notifyToast({
                type: 'error',
                title: 'Restore Failed — Rolled Back Safely',
                message: `Automatic recovery from ${payload.data.preRestoreBackupRef?.filename || 'pre-restore backup'} succeeded.`,
              });
            } else {
              notifyToast({
                type: 'error',
                title: 'Database Restoration Failed',
                message: payload.data.errorDetails || 'See recovery details below.',
              });
            }
            loadOverview();
            loadBackups(1);
            loadRestoreHistory(1);
            loadAuditLogs(1);
          }
        }
      } catch {
        // Ignore malformed SSE frame
      }
    };

    es.addEventListener('qms-update', handleSse);
    return () => {
      es.removeEventListener('qms-update', handleSse);
      es.close();
    };
  }, [isAdmin, loadOverview, loadBackups, loadRestoreHistory, loadAuditLogs, onDatabaseRestored]);

  // Polling fallback when a restore is actively executing (guarantees 10-stage real-time UI updates)
  const activeRestoreId = liveRestore?.restoreId;
  const activeRestoreStatus = liveRestore?.restorationStatus;
  const isRestoreInFlight = Boolean(
    activeRestoreId &&
      !['completed', 'failed', 'rolled_back'].includes(activeRestoreStatus || '')
  );

  useEffect(() => {
    if (!isRestoreInFlight || !activeRestoreId) {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return undefined;
    }

    pollTimerRef.current = setInterval(async () => {
      try {
        const res = await qmsApi.getRestoreStatusById(activeRestoreId);
        const doc = res?.data;
        if (!doc) return;
        setLiveRestore(doc);
        if (['completed', 'failed', 'rolled_back'].includes(doc.restorationStatus)) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
          loadOverview();
          loadBackups(1);
          loadRestoreHistory(1);
          if (doc.restorationStatus === 'completed' && doc.targetMode === 'production') {
            onDatabaseRestored?.();
          }
        }
      } catch {
        // Continue polling quietly while backend reconnects/reloads
      }
    }, 1500);

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [isRestoreInFlight, activeRestoreId, loadOverview, loadBackups, loadRestoreHistory, onDatabaseRestored]);

  // Also poll briefly if a backup is actively running in background
  const isBackupInFlight = liveBackup?.status === 'running';
  useEffect(() => {
    if (!isBackupInFlight) return undefined;
    const t = setInterval(async () => {
      try {
        const res = await qmsApi.getActiveBackup();
        if (res?.data) {
          setLiveBackup(res.data);
        } else {
          const ov = await qmsApi.getBackupOverview();
          if (ov?.data) setOverview(ov.data);
          if (!ov?.data?.activeBackup) {
            setLiveBackup(null);
            loadBackups(1);
          }
        }
      } catch {
        // Ignore transient poll error
      }
    }, 2000);
    return () => clearInterval(t);
  }, [isBackupInFlight, loadBackups]);

  if (!isAdmin) {
    return (
      <section className="panel" aria-label="Unauthorized">
        <div className="empty-state">
          <span>Access denied: Database Backup &amp; Restore is restricted strictly to Administrators.</span>
        </div>
      </section>
    );
  }

  const metrics = overview?.metrics || {};
  const drive = overview?.drive || {};
  const tools = overview?.toolsStatus || {};
  const maintenance = overview?.maintenanceMode || {};
  const lockOp = overview?.activeOperation || {};
  const operationLocked = Boolean(lockOp?.operationType) || isRestoreInFlight || isBackupInFlight;

  const isRestorePhraseExact = restorePhrase.trim() === 'RESTORE';

  async function handleBackupNow() {
    if (busy || operationLocked) return;
    const confirmed = await confirmAction({
      title: 'Run Manual MongoDB Backup Now',
      message:
        'Create a compressed full database backup (.gz) using mongodump (all collections, documents, and indexes) and upload it to Google Drive now?',
      confirmLabel: 'Backup Now',
      tone: 'primary',
    });
    if (!confirmed) return;
    setBusy(true);
    setError('');
    try {
      await qmsApi.triggerManualBackup({ async: true, force: true });
      setLiveBackup({
        status: 'running',
        phase: 'Initiating mongodump archive creation...',
        filename: 'QMS_Backup_pending.gz',
      });
      notifyToast({
        type: 'info',
        title: 'Backup Started',
        message: 'Generating compressed database dump and verifying Google Drive upload...',
      });
    } catch (err) {
      reportAlert(setError, err.message || 'Manual backup failed.', 'Backup Now');
      setBusy(false);
    } finally {
      setTimeout(() => setBusy(false), 1200);
    }
  }

  async function handleSyncDrive() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await qmsApi.syncDriveBackups();
      const d = res?.data || {};
      notifyToast({
        type: 'success',
        title: 'Google Drive Synced',
        message: `Scanned ${d.scanned ?? 0} archive(s): imported ${d.imported ?? 0}, updated ${d.updated ?? 0}.`,
      });
      await refreshAll();
    } catch (err) {
      reportAlert(setError, err.message || 'Drive sync failed.', 'Sync Drive Backups');
    } finally {
      setBusy(false);
    }
  }

  async function handleConnectDrive() {
    try {
      const res = await qmsApi.getBackupDriveAuthUrl();
      if (res?.data?.url) {
        window.location.href = res.data.url;
      }
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to get Google Drive OAuth URL.', 'Drive Auth');
    }
  }

  async function handleDownload(backup) {
    if (!backup) return;
    setDownloadingId(backup.backupId);
    try {
      const savedName = await qmsApi.downloadBackupArchive(backup.backupId, backup.filename);
      notifyToast({
        type: 'success',
        title: 'Backup Downloaded',
        message: `Saved ${savedName}.`,
      });
    } catch (err) {
      reportAlert(setError, err.message || 'Download failed.', 'Download Backup');
    } finally {
      setDownloadingId('');
    }
  }

  async function handleOpenDrive(backup) {
    if (!backup?.driveWebViewLink) return;
    window.open(backup.driveWebViewLink, '_blank', 'noopener,noreferrer');
    qmsApi.recordBackupDriveOpenAudit(backup.backupId).catch(() => {});
  }

  function openRestoreModal(backup) {
    setRestoreTarget(backup);
    setRestoreMode('staging');
    setRestoreAck(false);
    setRestorePhrase('');
  }

  async function handleConfirmRestore(e) {
    e.preventDefault();
    if (!restoreTarget || !restoreAck || !isRestorePhraseExact || submittingRestore) return;

    setSubmittingRestore(true);
    setError('');
    try {
      const res = await qmsApi.initiateDatabaseRestore({
        backupId: restoreTarget.backupId,
        confirmPhrase: restorePhrase.trim(),
        targetMode: restoreMode,
        async: true,
      });
      const snapshot = res?.data?.snapshot || {
        restoreId: res?.data?.restoreId,
        selectedBackupFilename: restoreTarget.filename,
        targetMode: restoreMode,
        restorationStatus: 'preparing',
        currentStage: 1,
        progressPercent: 5,
        stageLogs: RESTORE_STAGE_LIST.map((s) => ({
          ...s,
          state: s.stage === 1 ? 'in_progress' : 'pending',
        })),
      };
      setLiveRestore(snapshot);
      setRestoreTarget(null);
      notifyToast({
        type: 'info',
        title:
          restoreMode === 'staging'
            ? 'Staging Test Restoration Started'
            : 'Production Restoration Started',
        message: `Tracking real-time 10-stage execution (${snapshot.restoreId})...`,
      });
    } catch (err) {
      reportAlert(setError, err.message || 'Could not initiate restoration.', 'Database Restore');
    } finally {
      setSubmittingRestore(false);
    }
  }

  async function handleRollbackRestore(rh) {
    if (!rh?.preRestoreBackupRef?.backupId && !rh?.preRestoreBackupRef?.driveFileId) {
      notifyToast({
        type: 'error',
        title: 'No Recovery Reference',
        message: 'This restore record has no linked pre-restore backup.',
      });
      return;
    }
    const ok = await confirmAction({
      title: 'Execute Disaster Recovery Rollback',
      message: `Roll back production database to the pre-restore snapshot (${rh.preRestoreBackupRef.filename}) captured before ${rh.restoreId}?`,
      confirmLabel: 'Rollback Production DB',
      tone: 'danger',
    });
    if (!ok) return;

    setBusy(true);
    try {
      await qmsApi.rollbackDatabaseRestore(rh.restoreId, 'RESTORE');
      notifyToast({
        type: 'success',
        title: 'Disaster Recovery Completed',
        message: `Restored production from pre-restore snapshot ${rh.preRestoreBackupRef.filename}.`,
      });
      await refreshAll();
      onDatabaseRestored?.();
    } catch (err) {
      reportAlert(setError, err.message || 'Rollback failed.', 'Rollback');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisableMaintenance() {
    const ok = await confirmAction({
      title: 'Exit Maintenance Mode',
      message:
        'Re-enable normal application writes across ikin QMS? Ensure database integrity is healthy before exiting maintenance mode.',
      confirmLabel: 'Re-Enable Writes',
      tone: 'warn',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await qmsApi.disableMaintenanceMode();
      notifyToast({
        type: 'success',
        title: 'Maintenance Mode Disabled',
        message: 'Normal application access restored.',
      });
      await loadOverview();
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to disable maintenance mode.', 'Maintenance Mode');
    } finally {
      setBusy(false);
    }
  }

  async function handleClearStaleLock() {
    if (busy) return;
    const confirmed = await confirmAction({
      title: 'Clear Stale Operation Lock',
      message: `Release operation lock (${lockOp?.operationId || 'active'})? Only clear this if the previous backup/restore was interrupted by a server restart.`,
      confirmLabel: 'Clear Lock',
      tone: 'warn',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await qmsApi.clearStaleBackupLock();
      setLiveBackup(null);
      notifyToast({
        type: 'success',
        title: 'Lock Cleared',
        message: 'Backup & restore operations are now unlocked.',
      });
      await refreshAll();
    } catch (err) {
      reportAlert(setError, err.message || 'Could not clear operation lock.', 'Operation Lock');
    } finally {
      setBusy(false);
    }
  }

  const driveConnected = drive.status === 'connected';
  const lastBackup = metrics.lastSuccessfulBackup;

  const filteredToolsReady = Boolean(tools.available);

  const stageSummaryList = useMemo(() => {
    if (!liveRestore?.stageLogs?.length) {
      return RESTORE_STAGE_LIST.map((s) => ({ ...s, state: 'pending', message: '' }));
    }
    return liveRestore.stageLogs;
  }, [liveRestore]);

  return (
    <section className="ac-root" aria-label="Database Backup & Complete Restore">
      {/* Header */}
      <header className="ac-header">
        <div>
          <div className="ac-title-row">
            <h2>Database Backup &amp; Restore</h2>
            <span className={`ac-status-badge ${driveConnected ? 'is-active' : 'is-error'}`}>
              <span className="ac-status-dot" aria-hidden="true" />
              Drive {driveConnected ? 'Connected' : drive.status || 'Disconnected'}
            </span>
            <span className={`ac-status-badge ${filteredToolsReady ? 'is-active' : 'is-warn'}`}>
              <span className="ac-status-dot" aria-hidden="true" />
              {filteredToolsReady ? 'mongodump / mongorestore Ready' : 'Mongo Tools Missing'}
            </span>
            {maintenance?.enabled && (
              <span className="ac-status-badge is-warn">
                <Lock size={12} aria-hidden="true" />
                Maintenance Mode Active
              </span>
            )}
            {loading && <SyncStatusBadge label="Syncing backup telemetry..." />}
          </div>
          <p className="ac-subtitle">
            Automated daily MongoDB Atlas backups at <strong>11:55 PM IST</strong> via GitHub Actions
            &amp; guarded 10-stage database restoration.
          </p>
        </div>

        <div className="ac-header-actions">
          {maintenance?.enabled && !isRestoreInFlight && (
            <button
              type="button"
              className="btn btn-ghost tm-btn-icon"
              style={{ borderColor: '#f59e0b', color: '#b45309' }}
              disabled={busy}
              onClick={handleDisableMaintenance}
            >
              <ShieldAlert size={14} aria-hidden="true" />
              <span>Exit Maintenance</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost tm-btn-icon"
            disabled={busy || !driveConnected}
            onClick={handleSyncDrive}
            title="Discover and sync existing backup archives from Google Drive"
          >
            <Cloud size={14} aria-hidden="true" />
            <span>Sync Drive</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost tm-btn-icon"
            disabled={loading || busy}
            onClick={refreshAll}
          >
            <RefreshCw size={14} className={busy ? 'qms-spin' : ''} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            className="btn btn-primary tm-btn-icon"
            disabled={busy || operationLocked}
            onClick={handleBackupNow}
          >
            <DatabaseBackup size={14} aria-hidden="true" />
            <span>{isBackupInFlight ? 'Backing Up...' : 'Backup Now'}</span>
          </button>
        </div>
      </header>

      {/* Tabs */}
      <SlidingTabList
        activeKey={activeTab}
        className="ac-tabs"
        ariaLabel="Backup Management sections"
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`ac-tab ${active ? 'is-active' : ''}`}
              onClick={() => setActiveTab(t.id)}
            >
              <Icon size={14} aria-hidden="true" />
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

      {overview && !driveConnected && (
        <div className="flush-user-danger-banner" role="alert" style={{ marginBottom: 0 }}>
          <div className="flush-protected-left">
            <span className="flush-modal-shield" aria-hidden="true">
              <ShieldAlert size={18} />
            </span>
            <div>
              <div className="flush-banner-title">
                Google Drive Connection Requires Attention ({drive.status || 'disconnected'})
              </div>
              <div className="flush-banner-sub">
                {drive.lastError ||
                  'Connect or reconnect Google Drive OAuth credentials before running backups or restores.'}
              </div>
            </div>
          </div>
          {drive.configured && (
            <button
              type="button"
              className="btn btn-primary tm-btn-icon"
              disabled={busy}
              onClick={handleConnectDrive}
            >
              <Cloud size={14} aria-hidden="true" />
              <span>Reconnect Google Drive</span>
            </button>
          )}
        </div>
      )}

      {lockOp?.operationType && !isBackupInFlight && !isRestoreInFlight && (
        <div className="notice-info" role="status" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <span>
            <strong>Operation Lock Active:</strong> <code>{lockOp.operationType}</code> (
            <code>{lockOp.operationId}</code>) started by {lockOp.initiatedBy || 'system'} at{' '}
            {fmtDateTime(lockOp.startedAt)}.
          </span>
          <button
            type="button"
            className="btn btn-ghost tm-btn-icon"
            disabled={busy}
            onClick={handleClearStaleLock}
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>Clear Stale Lock</span>
          </button>
        </div>
      )}

      {/* Live Backup Banner */}
      {liveBackup && liveBackup.status === 'running' && (
        <div className="bk-live-banner" role="status">
          <div className="bk-live-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <RefreshCw size={16} className="qms-spin" aria-hidden="true" />
              <div>
                <strong>Creating &amp; Verifying Database Backup</strong>
                <div className="bk-live-sub">
                  {liveBackup.filename} · {liveBackup.phase}
                </div>
              </div>
            </div>
            <span className="kb-status-pill kb-count-progress">Running</span>
          </div>
        </div>
      )}

      {/* Real-Time 10-Stage Restoration Tracker */}
      {liveRestore && (
        <div
          className={`bk-restore-tracker ${
            liveRestore.restorationStatus === 'completed'
              ? 'is-success'
              : liveRestore.restorationStatus === 'rolled_back' ||
                  liveRestore.restorationStatus === 'failed'
                ? 'is-danger'
                : 'is-active'
          }`}
          role="region"
          aria-label="Live Database Restoration Progress"
        >
          <div className="bk-tracker-header">
            <div>
              <div className="bk-tracker-title-row">
                {liveRestore.restorationStatus === 'completed' ? (
                  <CheckCircle2 size={18} style={{ color: '#16a34a' }} />
                ) : liveRestore.restorationStatus === 'failed' ||
                  liveRestore.restorationStatus === 'rolled_back' ? (
                  <ServerCrash size={18} style={{ color: '#dc2626' }} />
                ) : (
                  <RefreshCw size={17} className="qms-spin" style={{ color: '#2563eb' }} />
                )}
                <h3>
                  Restore {liveRestore.restoreId} ·{' '}
                  <span style={{ textTransform: 'uppercase' }}>{liveRestore.targetMode}</span> (
                  {liveRestore.targetDatabase})
                </h3>
                <span
                  className={`kb-status-pill ${
                    RESTORE_STATUS_CLASS[liveRestore.restorationStatus] || 'kb-count-progress'
                  }`}
                >
                  {liveRestore.restorationStatus}
                </span>
              </div>
              <p className="bk-tracker-sub">
                Backup: <code>{liveRestore.selectedBackupFilename}</code> · Stage{' '}
                {liveRestore.currentStage || 1}/10: <strong>{liveRestore.currentStageLabel}</strong>
                {liveRestore.executionDurationMs
                  ? ` · Duration: ${fmtDuration(liveRestore.executionDurationMs)}`
                  : ''}
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <strong className="bk-percent-pill">{liveRestore.progressPercent ?? 0}%</strong>
              {!isRestoreInFlight && (
                <button
                  type="button"
                  className="modal-close-icon-btn"
                  aria-label="Dismiss restoration summary"
                  onClick={() => setLiveRestore(null)}
                >
                  <X size={15} />
                </button>
              )}
            </div>
          </div>

          <div className="bk-progress-track" aria-hidden="true">
            <div
              className="bk-progress-fill"
              style={{ width: `${Math.min(100, Math.max(4, liveRestore.progressPercent || 5))}%` }}
            />
          </div>

          <div className="bk-stages-grid">
            {stageSummaryList.map((st) => (
              <div key={st.stage} className={`bk-stage-item is-${st.state}`}>
                <span className="bk-stage-num">
                  {st.state === 'completed' ? (
                    <CheckCircle2 size={14} />
                  ) : st.state === 'failed' ? (
                    <XCircle size={14} />
                  ) : st.state === 'in_progress' ? (
                    <RefreshCw size={13} className="qms-spin" />
                  ) : (
                    st.stage
                  )}
                </span>
                <div className="bk-stage-text">
                  <div className="bk-stage-label">{st.label}</div>
                  {st.message && <div className="bk-stage-msg">{st.message}</div>}
                </div>
              </div>
            ))}
          </div>

          {liveRestore.errorDetails && (
            <div className="auth-error" style={{ marginTop: 12 }}>
              <strong>Restoration Error:</strong> {liveRestore.errorDetails}
              {liveRestore.rollbackAttempted && (
                <div style={{ marginTop: 6 }}>
                  <strong>Automatic Rollback Status:</strong>{' '}
                  {liveRestore.rollbackStatus === 'succeeded'
                    ? 'Succeeded — Production database restored cleanly to pre-restore snapshot.'
                    : `Failed (${liveRestore.rollbackError || 'inspect recovery backup urgently'}).`}
                </div>
              )}
            </div>
          )}

          {liveRestore.preRestoreBackupRef?.filename && (
            <div className="bk-recovery-ref-bar">
              <span>
                <strong>Pre-Restore Recovery Snapshot:</strong>{' '}
                <code>{liveRestore.preRestoreBackupRef.filename}</code> (
                {fmtBytes(liveRestore.preRestoreBackupRef.sizeBytes)})
              </span>
              {liveRestore.preRestoreBackupRef.driveWebViewLink && (
                <a
                  href={liveRestore.preRestoreBackupRef.driveWebViewLink}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-link-inline"
                >
                  Open Recovery File in Drive
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {loading && !overview ? (
        <TasksSkeletonGrid count={4} label="Loading Database Backup Telemetry" />
      ) : (
        <>
          {/* TAB 1: OVERVIEW & BACKUPS */}
          {activeTab === 'overview' && (
            <>
              <div className="bk-kpi-grid">
                <div className="ac-kpi-card">
                  <div className="ac-kpi-top">
                    <span>Last Successful Backup</span>
                    <CheckCircle2 size={15} aria-hidden="true" />
                  </div>
                  <strong className="ac-kpi-value" style={{ fontSize: '1.08rem' }}>
                    {lastBackup ? fmtDateTime(lastBackup.timestamp) : 'No backups yet'}
                  </strong>
                  <span className="ac-kpi-meta">
                    {lastBackup ? lastBackup.filename : 'Click Backup Now to take first snapshot'}
                  </span>
                </div>

                <div className="ac-kpi-card">
                  <div className="ac-kpi-top">
                    <span>Next Scheduled Backup</span>
                    <Clock size={15} aria-hidden="true" />
                  </div>
                  <strong className="ac-kpi-value" style={{ fontSize: '1.08rem' }}>
                    {metrics.nextScheduledBackup
                      ? fmtDateTime(metrics.nextScheduledBackup)
                      : '11:55 PM IST'}
                  </strong>
                  <span className="ac-kpi-meta">
                    Daily 11:55 PM IST ({fmtRelativeNext(metrics.nextScheduledBackup)}) · Independent GitHub Actions
                  </span>
                </div>

                <div className="ac-kpi-card">
                  <div className="ac-kpi-top">
                    <span>Successful / Failed Backups</span>
                    <HardDrive size={15} aria-hidden="true" />
                  </div>
                  <strong className="ac-kpi-value">
                    {metrics.totalSuccessfulBackups ?? 0}
                    <span
                      style={{
                        fontSize: '0.95rem',
                        fontWeight: 600,
                        marginLeft: 8,
                        color: (metrics.failedBackups || 0) > 0 ? '#dc2626' : '#64748b',
                      }}
                    >
                      / {metrics.failedBackups ?? 0} failed
                    </span>
                  </strong>
                  <span className="ac-kpi-meta">
                    {(metrics.failedBackups || 0) === 0
                      ? 'All backup runs healthy & verified'
                      : 'Check failed rows in execution history'}
                  </span>
                </div>

                <div className="ac-kpi-card">
                  <div className="ac-kpi-top">
                    <span>Latest Backup Size</span>
                    <FileArchive size={15} aria-hidden="true" />
                  </div>
                  <strong className="ac-kpi-value">
                    {fmtBytes(metrics.latestBackupSizeBytes ?? 0)}
                  </strong>
                  <span className="ac-kpi-meta">
                    {lastBackup
                      ? `${lastBackup.collectionsCount ?? 0} collections · ${lastBackup.documentsCount ?? 0} docs · ${lastBackup.indexesCount ?? 0} indexes`
                      : 'Compressed .gz archive'}
                  </span>
                </div>
              </div>

              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>Backup Execution History</h3>
                    <p className="ac-card-desc">
                      MongoDB Atlas compressed archives (.gz) stored cleanly in Google Drive
                    </p>
                  </div>
                  <div className="ac-filter-bar">
                    <div className="kb-search-box" style={{ minWidth: 200 }}>
                      <span className="kb-search-icon" aria-hidden="true">
                        <Search size={14} />
                      </span>
                      <input
                        type="search"
                        placeholder="Search filename, ID..."
                        value={backupSearch}
                        onChange={(e) => setBackupSearch(e.target.value)}
                      />
                    </div>
                    <select
                      className="ac-select"
                      aria-label="Filter backup type"
                      value={backupTypeFilter}
                      onChange={(e) => setBackupTypeFilter(e.target.value)}
                    >
                      <option value="">All Types</option>
                      <option value="scheduled">Scheduled (11:55 PM)</option>
                      <option value="manual">Manual</option>
                      <option value="pre_restore">Pre-Restore Safety</option>
                    </select>
                    <select
                      className="ac-select"
                      aria-label="Filter backup status"
                      value={backupStatusFilter}
                      onChange={(e) => setBackupStatusFilter(e.target.value)}
                    >
                      <option value="">All Statuses</option>
                      <option value="verified">Verified</option>
                      <option value="completed">Completed</option>
                      <option value="running">Running</option>
                      <option value="failed">Failed</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-ghost tm-btn-icon"
                      onClick={() => loadBackups(1)}
                    >
                      <RefreshCw size={14} aria-hidden="true" />
                      <span>Apply</span>
                    </button>
                  </div>
                </div>

                {backups.length === 0 ? (
                  <div className="ac-empty">
                    No backup records found yet. Click <strong>Backup Now</strong> or{' '}
                    <strong>Sync Drive</strong> to import existing backups.
                  </div>
                ) : (
                  <div className="ac-table-wrap">
                    <table className="ac-table">
                      <thead>
                        <tr>
                          <th>Backup Filename</th>
                          <th>Type</th>
                          <th>Captured (IST)</th>
                          <th>Size</th>
                          <th>Contents</th>
                          <th>Status</th>
                          <th>Initiated By</th>
                          <th style={{ textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {backups.map((b) => {
                          const canRestore =
                            ['verified', 'completed'].includes(b.status) &&
                            Boolean(b.driveFileId);
                          return (
                            <tr key={b._id || b.backupId}>
                              <td>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                  <strong>{b.filename}</strong>
                                  <span className="ac-code" style={{ width: 'fit-content' }}>
                                    {b.backupId}
                                  </span>
                                </div>
                              </td>
                              <td style={{ textTransform: 'capitalize' }}>
                                {String(b.backupType || 'manual').replace('_', '-')}
                              </td>
                              <td>{fmtDateTime(b.timestamp || b.createdAt)}</td>
                              <td>{fmtBytes(b.sizeBytes)}</td>
                              <td>
                                {b.collectionsCount ?? 0} cols · {b.documentsCount ?? 0} docs
                              </td>
                              <td>
                                <span
                                  className={`kb-status-pill ${
                                    BACKUP_STATUS_CLASS[b.status] || 'kb-count-todo'
                                  }`}
                                >
                                  {b.status}
                                </span>
                                {b.errorDetails && (
                                  <div style={{ fontSize: '0.74rem', color: '#dc2626', marginTop: 3 }}>
                                    {b.errorDetails.slice(0, 80)}
                                  </div>
                                )}
                              </td>
                              <td>{b.initiatedBy || '—'}</td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                  {b.driveFileId && (
                                    <button
                                      type="button"
                                      className="btn btn-ghost tm-btn-icon"
                                      style={{ height: 28, padding: '0 9px', fontSize: '0.76rem' }}
                                      disabled={downloadingId === b.backupId}
                                      onClick={() => handleDownload(b)}
                                      title="Download compressed .gz backup archive"
                                    >
                                      <Download size={13} aria-hidden="true" />
                                      <span>
                                        {downloadingId === b.backupId ? 'Saving...' : 'Download'}
                                      </span>
                                    </button>
                                  )}
                                  {b.driveWebViewLink && (
                                    <button
                                      type="button"
                                      className="btn btn-ghost tm-btn-icon"
                                      style={{ height: 28, padding: '0 9px', fontSize: '0.76rem' }}
                                      onClick={() => handleOpenDrive(b)}
                                      title="Open archive in Google Drive"
                                    >
                                      <ExternalLink size={13} aria-hidden="true" />
                                      <span>Drive</span>
                                    </button>
                                  )}
                                  {canRestore && (
                                    <button
                                      type="button"
                                      className="btn btn-primary tm-btn-icon"
                                      style={{ height: 28, padding: '0 10px', fontSize: '0.76rem' }}
                                      disabled={operationLocked}
                                      onClick={() => openRestoreModal(b)}
                                      title="Restore this backup to Staging or Production database"
                                    >
                                      <RotateCcw size={13} aria-hidden="true" />
                                      <span>Restore</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {backupsPagination.totalPages > 1 && (
                  <div className="ac-pagination">
                    <span>
                      Page {backupsPagination.page} of {backupsPagination.totalPages} ({backupsPagination.total} backups)
                    </span>
                    <div style={{ display: 'inline-flex', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={backupsPagination.page <= 1}
                        onClick={() => loadBackups(backupsPagination.page - 1)}
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={backupsPagination.page >= backupsPagination.totalPages}
                        onClick={() => loadBackups(backupsPagination.page + 1)}
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 2: RESTORATION HISTORY */}
          {activeTab === 'restores' && (
            <div className="ac-card">
              <div className="ac-card-head">
                <div>
                  <h3>Database Restoration History</h3>
                  <p className="ac-card-desc">
                    Complete audit trail of staging tests, production replacements, pre-restore snapshots &amp; rollbacks
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost tm-btn-icon"
                  onClick={() => loadRestoreHistory(1)}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>Refresh</span>
                </button>
              </div>

              {restores.length === 0 ? (
                <div className="ac-empty">No restoration runs have been executed yet.</div>
              ) : (
                <div className="ac-table-wrap">
                  <table className="ac-table">
                    <thead>
                      <tr>
                        <th>Restore ID</th>
                        <th>Administrator</th>
                        <th>Selected Backup</th>
                        <th>Target DB</th>
                        <th>Started / Completed</th>
                        <th>Pre-Restore Ref</th>
                        <th>Status</th>
                        <th>Duration</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {restores.map((rh) => (
                        <tr key={rh._id || rh.restoreId}>
                          <td>
                            <span className="ac-code">{rh.restoreId}</span>
                          </td>
                          <td>
                            <div>{rh.administratorEmail || rh.administratorId}</div>
                          </td>
                          <td>
                            <strong>{rh.selectedBackupFilename}</strong>
                            <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                              Backup: {fmtDateTime(rh.backupDate)}
                            </div>
                          </td>
                          <td>
                            <span className="ac-code">
                              {rh.targetMode}: {rh.targetDatabase}
                            </span>
                          </td>
                          <td>
                            <div>{fmtDateTime(rh.restoreStartTime)}</div>
                            <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                              End: {fmtDateTime(rh.restoreCompletionTime)}
                            </div>
                          </td>
                          <td>
                            {rh.preRestoreBackupRef?.filename ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ fontSize: '0.78rem' }}>
                                  {rh.preRestoreBackupRef.filename}
                                </span>
                                {rh.preRestoreBackupRef.driveWebViewLink && (
                                  <a
                                    href={rh.preRestoreBackupRef.driveWebViewLink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="btn-link-inline"
                                  >
                                    Drive Recovery File
                                  </a>
                                )}
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td>
                            <span
                              className={`kb-status-pill ${
                                RESTORE_STATUS_CLASS[rh.restorationStatus] || 'kb-count-progress'
                              }`}
                            >
                              {rh.restorationStatus}
                            </span>
                            {rh.errorDetails && (
                              <div style={{ fontSize: '0.74rem', color: '#dc2626', marginTop: 3 }}>
                                {rh.errorDetails.slice(0, 75)}
                              </div>
                            )}
                          </td>
                          <td>{fmtDuration(rh.executionDurationMs)}</td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ height: 28, padding: '0 9px', fontSize: '0.76rem' }}
                                onClick={() => setSelectedRestoreDetail(rh)}
                              >
                                Details
                              </button>
                              {rh.targetMode === 'production' &&
                                rh.preRestoreBackupRef?.driveFileId && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost tm-btn-icon"
                                    style={{ height: 28, padding: '0 9px', fontSize: '0.76rem', color: '#b45309' }}
                                    disabled={busy || operationLocked}
                                    onClick={() => handleRollbackRestore(rh)}
                                  >
                                    <RotateCcw size={12} aria-hidden="true" />
                                    <span>Rollback</span>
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

              {restoresPagination.totalPages > 1 && (
                <div className="ac-pagination">
                  <span>
                    Page {restoresPagination.page} of {restoresPagination.totalPages}
                  </span>
                  <div style={{ display: 'inline-flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={restoresPagination.page <= 1}
                      onClick={() => loadRestoreHistory(restoresPagination.page - 1)}
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={restoresPagination.page >= restoresPagination.totalPages}
                      onClick={() => loadRestoreHistory(restoresPagination.page + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: AUDIT LOG */}
          {activeTab === 'audit' && (
            <div className="ac-card">
              <div className="ac-card-head">
                <div>
                  <h3>Backup &amp; Restore Security Audit Log</h3>
                  <p className="ac-card-desc">
                    Immutable log of every backup trigger, archive download, restore attempt, lock conflict &amp; denied access
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost tm-btn-icon"
                  onClick={() => loadAuditLogs(1)}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>Refresh</span>
                </button>
              </div>

              {auditLogs.length === 0 ? (
                <div className="ac-empty">No audit log events recorded yet.</div>
              ) : (
                <div className="ac-table-wrap">
                  <table className="ac-table">
                    <thead>
                      <tr>
                        <th>Timestamp</th>
                        <th>Action</th>
                        <th>Actor</th>
                        <th>Target</th>
                        <th>Result</th>
                        <th>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditLogs.map((log) => (
                        <tr key={log._id || log.auditId}>
                          <td>{fmtDateTime(log.createdAt)}</td>
                          <td>
                            <span className="ac-code">{log.action}</span>
                          </td>
                          <td>
                            <div>{log.actorEmail || 'system'}</div>
                            <div style={{ fontSize: '0.73rem', color: '#64748b' }}>
                              {log.actorRole || ''} {log.ipAddress ? `· ${log.ipAddress}` : ''}
                            </div>
                          </td>
                          <td>
                            <span className="ac-code">{log.targetId || log.targetType}</span>
                          </td>
                          <td>
                            <span
                              className={`kb-status-pill ${
                                log.status === 'success'
                                  ? 'kb-count-complete'
                                  : log.status === 'blocked'
                                    ? 'kb-count-review'
                                    : 'kb-count-todo'
                              }`}
                            >
                              {log.status}
                            </span>
                          </td>
                          <td style={{ maxWidth: 320, fontSize: '0.76rem', color: '#475569' }}>
                            {log.details?.error ||
                              log.details?.reason ||
                              log.details?.filename ||
                              JSON.stringify(log.details || {}).slice(0, 110)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {auditPagination.totalPages > 1 && (
                <div className="ac-pagination">
                  <span>
                    Page {auditPagination.page} of {auditPagination.totalPages}
                  </span>
                  <div style={{ display: 'inline-flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={auditPagination.page <= 1}
                      onClick={() => loadAuditLogs(auditPagination.page - 1)}
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={auditPagination.page >= auditPagination.totalPages}
                      onClick={() => loadAuditLogs(auditPagination.page + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: SCHEDULE & RECOVERY ARCHITECTURE */}
          {activeTab === 'dr' && (
            <div className="ac-drive-grid">
              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>Google Drive Backup Storage</h3>
                    <p className="ac-card-desc">
                      Reuses encrypted QMS Google Drive OAuth authentication
                    </p>
                  </div>
                  <span className={`ac-status-badge ${driveConnected ? 'is-active' : 'is-error'}`}>
                    <span className="ac-status-dot" aria-hidden="true" />
                    {drive.status || 'disconnected'}
                  </span>
                </div>
                <div className="ac-card-body">
                  <div className="ac-kv-list">
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">Linked Account</span>
                      <span className="ac-kv-value">
                        {drive.accountEmail || 'Connected via env refresh token / OAuth'}
                      </span>
                    </div>
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">Scheduled Backups Folder</span>
                      <span className="ac-kv-value">{drive.backupRootFolder}</span>
                    </div>
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">Pre-Restore Folder</span>
                      <span className="ac-kv-value">{drive.preRestoreRootFolder}</span>
                    </div>
                  </div>

                  <div className="ac-path-preview" style={{ marginTop: 12 }}>
                    <FolderOpen size={14} aria-hidden="true" />
                    <span>QMS Database Backups / 2026 / December / 31-12-2026 / QMS_Backup_31-12-2026_23-55.gz</span>
                  </div>

                  {drive.lastError && (
                    <div className="auth-error" role="alert" style={{ marginTop: 12 }}>
                      {drive.lastError}
                    </div>
                  )}

                  <div style={{ marginTop: 14 }}>
                    <button
                      type="button"
                      className="btn btn-primary tm-btn-icon"
                      disabled={!drive.configured || busy}
                      onClick={handleConnectDrive}
                    >
                      <Cloud size={14} aria-hidden="true" />
                      <span>{driveConnected ? 'Reconnect Google Drive' : 'Connect Google Drive'}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="ac-card">
                <div className="ac-card-head">
                  <div>
                    <h3>Scheduler &amp; Database Tools Readiness</h3>
                    <p className="ac-card-desc">
                      Independent GitHub Actions execution + MongoDB Database Tools diagnostics
                    </p>
                  </div>
                </div>
                <div className="ac-card-body">
                  <div className="ac-kv-list">
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">Automated Cron</span>
                      <span className="ac-kv-value">
                        Daily 11:55 PM IST (<code>25 18 * * *</code> UTC)
                      </span>
                    </div>
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">Production Database</span>
                      <span className="ac-kv-value">
                        <code>{overview?.databaseName || 'qualiflow'}</code>
                      </span>
                    </div>
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">Staging Test Target</span>
                      <span className="ac-kv-value">
                        <code>{overview?.staging?.databaseName || 'qualiflow_staging'}</code>
                      </span>
                    </div>
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">mongodump</span>
                      <span className="ac-kv-value">
                        {tools.mongodump?.found ? tools.mongodump.version : 'Not found on backend'}
                      </span>
                    </div>
                    <div className="ac-kv-row">
                      <span className="ac-kv-label">mongorestore</span>
                      <span className="ac-kv-value">
                        {tools.mongorestore?.found ? tools.mongorestore.version : 'Not found on backend'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* GUARDED RESTORE CONFIRMATION MODAL */}
      <Modal
        open={Boolean(restoreTarget)}
        label="Confirm Complete Database Restoration"
        cardClassName="modal-card-wide"
        onClose={() => {
          if (!submittingRestore) setRestoreTarget(null);
        }}
      >
        {restoreTarget && (
          <form onSubmit={handleConfirmRestore} noValidate>
            <div className="modal-header">
              <div className="modal-title-with-icon">
                <span className="flush-modal-shield">
                  <ShieldAlert size={20} />
                </span>
                <div>
                  <h3>Confirm Database Restoration</h3>
                  <p className="panel-subtitle" style={{ marginTop: 2 }}>
                    Select target database and type <code>RESTORE</code> to proceed safely.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="modal-close-icon-btn"
                disabled={submittingRestore}
                aria-label="Close restore confirmation"
                onClick={() => setRestoreTarget(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="flush-verify-box">
              <div className="flush-verify-row">
                <span>Selected Backup Filename</span>
                <strong>{restoreTarget.filename}</strong>
              </div>
              <div className="flush-verify-row">
                <span>Backup Date (IST)</span>
                <strong>{fmtDateTime(restoreTarget.timestamp || restoreTarget.createdAt)}</strong>
              </div>
              <div className="flush-verify-row">
                <span>Archive Size</span>
                <strong>{fmtBytes(restoreTarget.sizeBytes)}</strong>
              </div>
              <div className="flush-verify-row">
                <span>Contents / Checksum</span>
                <strong>
                  {restoreTarget.collectionsCount ?? 0} collections · {restoreTarget.documentsCount ?? 0} docs
                  {restoreTarget.sha256 ? ` · SHA256 ${restoreTarget.sha256.slice(0, 12)}…` : ''}
                </strong>
              </div>
            </div>

            <div style={{ margin: '14px 0' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  marginBottom: 8,
                  color: '#0f172a',
                }}
              >
                Restoration Target Environment
              </label>
              <div className="bk-target-grid" role="radiogroup" aria-label="Target database mode">
                <label className={`bk-target-card ${restoreMode === 'staging' ? 'is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="restoreTargetMode"
                    value="staging"
                    checked={restoreMode === 'staging'}
                    onChange={() => setRestoreMode('staging')}
                  />
                  <div>
                    <strong>Staging Database (Recommended First)</strong>
                    <span>
                      Restores into <code>{overview?.staging?.databaseName || 'qualiflow_staging'}</code> for safe verification without affecting live QMS users.
                    </span>
                  </div>
                </label>
                <label
                  className={`bk-target-card is-danger ${
                    restoreMode === 'production' ? 'is-selected' : ''
                  }`}
                >
                  <input
                    type="radio"
                    name="restoreTargetMode"
                    value="production"
                    checked={restoreMode === 'production'}
                    onChange={() => setRestoreMode('production')}
                  />
                  <div>
                    <strong>Production Database (Complete Replacement)</strong>
                    <span>
                      Replaces <code>{overview?.databaseName || 'qualiflow'}</code> completely using{' '}
                      <code>mongorestore --drop</code>, removes obsolete collections, creates &amp; uploads a pre-restore safety backup first, and pauses writes during cutover.
                    </span>
                  </div>
                </label>
              </div>
            </div>

            <label className="flush-user-confirm-check" style={{ marginBottom: 14 }}>
              <input
                type="checkbox"
                checked={restoreAck}
                onChange={(e) => setRestoreAck(e.target.checked)}
                disabled={submittingRestore}
              />
              <span>
                {restoreMode === 'production'
                  ? 'I understand this will REPLACE the entire production QMS database with the selected backup and drop any newer/obsolete collections after creating a pre-restore recovery snapshot.'
                  : `I confirm restoring this archive into isolated staging database (${overview?.staging?.databaseName || 'qualiflow_staging'}) to verify completeness before touching production.`}
              </span>
            </label>

            <div className="flush-verify-form">
              <div className="flush-verify-field">
                <label htmlFor="restoreConfirmPhraseInput">
                  Type <code>RESTORE</code> to confirm *
                </label>
                <input
                  id="restoreConfirmPhraseInput"
                  type="text"
                  autoComplete="off"
                  placeholder="RESTORE"
                  value={restorePhrase}
                  onChange={(e) => setRestorePhrase(e.target.value)}
                  disabled={submittingRestore}
                />
              </div>
            </div>

            <div className="modal-actions modal-actions-full" style={{ marginTop: 18 }}>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={submittingRestore}
                onClick={() => setRestoreTarget(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`btn ${restoreMode === 'production' ? 'btn-danger-solid' : 'btn-primary'}`}
                disabled={!restoreAck || !isRestorePhraseExact || submittingRestore}
              >
                <RotateCcw size={15} aria-hidden="true" />
                <span>
                  {submittingRestore
                    ? 'Initiating...'
                    : restoreMode === 'production'
                      ? 'Confirm & Replace Production DB'
                      : 'Restore to Staging DB'}
                </span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* RESTORE DETAILS MODAL */}
      {selectedRestoreDetail &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Restoration Details"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSelectedRestoreDetail(null);
            }}
          >
            <div className="modal-card modal-card-wide">
              <div className="modal-header">
                <div>
                  <h3>Restore {selectedRestoreDetail.restoreId}</h3>
                  <p className="ac-subtitle">
                    {selectedRestoreDetail.selectedBackupFilename} →{' '}
                    <code>{selectedRestoreDetail.targetDatabase}</code> ({selectedRestoreDetail.targetMode})
                  </p>
                </div>
                <button
                  type="button"
                  className="modal-close-icon-btn"
                  aria-label="Close details"
                  onClick={() => setSelectedRestoreDetail(null)}
                >
                  <X size={16} />
                </button>
              </div>

              {selectedRestoreDetail.errorDetails && (
                <div className="auth-error" style={{ marginBottom: 12 }}>
                  <strong>Error:</strong> {selectedRestoreDetail.errorDetails}
                </div>
              )}

              {selectedRestoreDetail.integrityCheck?.details && (
                <div className="notice-info" style={{ marginBottom: 12 }}>
                  <CheckCircle2 size={15} style={{ marginRight: 6 }} />
                  <span>{selectedRestoreDetail.integrityCheck.details}</span>
                </div>
              )}

              {selectedRestoreDetail.droppedObsoleteCollections?.length > 0 && (
                <p style={{ fontSize: '0.82rem', color: '#475569', marginBottom: 10 }}>
                  <strong>Dropped Obsolete Collections:</strong>{' '}
                  {selectedRestoreDetail.droppedObsoleteCollections.join(', ')}
                </p>
              )}

              <div className="ac-table-wrap" style={{ maxHeight: '42vh', overflowY: 'auto' }}>
                <table className="ac-table">
                  <thead>
                    <tr>
                      <th>Stage</th>
                      <th>Step</th>
                      <th>State</th>
                      <th>Message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedRestoreDetail.stageLogs || []).map((s) => (
                      <tr key={s.stage}>
                        <td>{s.stage}</td>
                        <td><strong>{s.label}</strong></td>
                        <td>{s.state}</td>
                        <td>{s.message || '—'}</td>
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
