import { useState } from 'react';
import { Download, Menu, RefreshCw, X } from 'lucide-react';
import Sidebar from './Sidebar.jsx';

const BREADCRUMB_MAP = {
  dashboard: [{ label: 'Dashboard' }],
  tasks: [{ label: 'Task Manager' }],
  approvals: [{ label: 'QC Manager Approvals' }],
  traceability: [{ label: 'Traceability' }],
  reports: [{ label: 'Reports & Analytics' }],
  iirs: [{ label: 'Registers' }, { label: 'IIR Register' }],
  firs: [{ label: 'Registers' }, { label: 'FIR Register' }],
  virs: [{ label: 'Registers' }, { label: 'VIR Register' }],
  grns: [{ label: 'Registers' }, { label: 'GRN / Order Register' }],
  dispatches: [{ label: 'Registers' }, { label: 'Dispatch Register' }],
  ncrs: [{ label: 'Registers' }, { label: 'NCR Register' }],
  drns: [{ label: 'Registers' }, { label: 'DRN Register' }],
  dirs: [{ label: 'Registers' }, { label: 'DIR Register' }],
  masters: [{ label: 'Registers' }, { label: 'Masters & Formatting' }],
  complaints: [{ label: 'Field Complaints' }],
  'complaint-register': [
    { section: 'complaints', label: 'Field Complaints' },
    { label: 'Register Complaint' },
  ],
  users: [{ label: 'Administration' }, { label: 'User Management' }],
  rbac: [{ label: 'Administration' }, { label: 'Role Permissions' }],
  automation: [{ label: 'Administration' }, { label: 'Automation Center' }],
  'ai-integrations': [{ label: 'Administration' }, { label: 'AI Integrations' }],
  'db-backup': [{ label: 'Administration' }, { label: 'Backup & Restore' }],
  'db-flush': [{ label: 'Administration' }, { label: 'Database Flush' }],
  announcements: [{ label: 'Announcements' }],
  support: [{ label: 'Support Center' }],
  profile: [{ label: 'My Account' }],
};

/**
 * Unified application shell combining a full-height collapsible Sidebar,
 * dynamic breadcrumb navigation strip, status banners, and main workspace page.
 */
export default function WorkspaceShell({
  navbarProps = {},
  sidebarProps = {},
  banners = null,
  children,
}) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const {
    activeSection = 'dashboard',
    selectedTaskCategory = '',
    selectedTask = null,
    selectedNcr = null,
    selectedComplaint = null,
    health,
    loading = false,
    realtimeConnected = false,
    isOnline = true,
    pwa = null,
    onInstallApp,
    isComplaintsOnly = false,
    onSelectSection,
    onSelectTaskCategory,
    onRefresh,
  } = navbarProps;

  const homeSection = isComplaintsOnly ? 'complaints' : 'dashboard';
  const dbConnected = health?.database === 'connected';
  const effectiveConnected = isOnline && dbConnected;

  let trail = BREADCRUMB_MAP[activeSection] || [{ label: 'Workspace' }];
  if (activeSection === 'tasks' && selectedTaskCategory) {
    trail = [
      { section: 'tasks', label: 'Task Manager' },
      { label: selectedTaskCategory },
    ];
  } else if (activeSection === 'task-iir') {
    const cat = selectedTask?.category || selectedTaskCategory;
    const reportType =
      cat === 'Device Inspection'
        ? 'FIR'
        : cat === 'Vendor-line Inspection'
          ? 'VIR'
          : 'IIR';
    const refLabel = selectedTask?.iirNumber
      ? selectedTask.iirNumber
      : selectedTask?.taskCode
        ? `${selectedTask.taskCode} (${reportType})`
        : `${reportType} Inspection`;
    trail = [
      { section: 'tasks', label: 'Task Manager' },
      ...(cat ? [{ taskCategory: cat, label: cat }] : []),
      { label: refLabel },
    ];
  } else if (activeSection === 'ncr-review') {
    trail = [
      { label: 'Registers' },
      { section: 'ncrs', label: 'NCR Register' },
      { label: selectedNcr?.ncrNumber || 'NCR CAPA & Review' },
    ];
  } else if (activeSection === 'drn-review') {
    trail = [
      { label: 'Registers' },
      { section: 'drns', label: 'DRN Register' },
      { label: selectedNcr?.drnNumber || selectedNcr?.ncrNumber || 'DRN Review' },
    ];
  } else if (activeSection === 'complaint-detail') {
    trail = [
      { section: 'complaints', label: 'Field Complaints' },
      {
        label:
          selectedComplaint?.complaintCode ||
          selectedComplaint?.caseNumber ||
          'Complaint Details',
      },
    ];
  }

  const showInstallBtn = Boolean(!pwa?.isStandalone && onInstallApp);

  return (
    <div className="workspace-shell">
      <div className="workspace-layout is-unified">
        {mobileNavOpen && (
          <div
            className="sidebar-mobile-backdrop"
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
          />
        )}
        <Sidebar
          {...sidebarProps}
          pwa={pwa}
          onInstallApp={onInstallApp}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
        <main className="workspace-main is-unified">
          <nav className="ws-breadcrumb-bar" aria-label="Breadcrumb">
            <div className="ws-breadcrumb-trail">
              <button
                type="button"
                className="ws-mobile-menu-btn"
                aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileNavOpen}
                onClick={() => setMobileNavOpen((prev) => !prev)}
              >
                {mobileNavOpen ? <X size={16} /> : <Menu size={16} />}
              </button>

              <button
                type="button"
                className="ws-crumb-link"
                onClick={() => onSelectSection?.(homeSection)}
              >
                <span className="ws-crumb-ring" aria-hidden="true" />
                <span>IKIN QMS</span>
              </button>

              {trail.map((item, idx) => {
                const isLast = idx === trail.length - 1;
                return (
                  <span key={`${item.label}-${idx}`} className="ws-crumb-item">
                    <span className="ws-crumb-sep" aria-hidden="true">/</span>
                    {isLast ? (
                      <span className="ws-crumb-current">{item.label}</span>
                    ) : item.taskCategory && onSelectTaskCategory ? (
                      <button
                        type="button"
                        className="ws-crumb-link"
                        onClick={() => onSelectTaskCategory(item.taskCategory)}
                      >
                        {item.label}
                      </button>
                    ) : item.section && onSelectSection ? (
                      <button
                        type="button"
                        className="ws-crumb-link"
                        onClick={() => onSelectSection(item.section)}
                      >
                        {item.label}
                      </button>
                    ) : (
                      <span className="ws-crumb-muted">{item.label}</span>
                    )}
                  </span>
                );
              })}
            </div>

            <div className="ws-breadcrumb-actions">
              {showInstallBtn && (
                <button
                  type="button"
                  className="pwa-install-pill-btn"
                  onClick={onInstallApp}
                  title="Install IKIN QMS app on this device"
                >
                  <Download size={13} strokeWidth={2.1} aria-hidden="true" />
                  <span>Install App</span>
                </button>
              )}

              <span
                className={`ws-sync-pill ${!isOnline ? 'is-offline' : ''}`}
                title={
                  !isOnline
                    ? 'Device is offline'
                    : `API: ${health?.status} · DB: ${health?.database}`
                }
              >
                <span
                  className={`top-nav-status-dot ${
                    effectiveConnected && realtimeConnected
                      ? 'is-ok'
                      : effectiveConnected
                        ? 'is-warn'
                        : 'is-err'
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {!isOnline
                    ? 'Offline'
                    : dbConnected
                      ? realtimeConnected
                        ? 'Live Sync'
                        : 'Connected'
                      : 'Reconnecting'}
                </span>
              </span>

              {onRefresh && (
                <button
                  type="button"
                  className="ws-refresh-btn"
                  onClick={onRefresh}
                  disabled={loading || !isOnline}
                  title={isOnline ? 'Refresh workspace data' : 'Unavailable while offline'}
                >
                  <RefreshCw
                    size={13}
                    strokeWidth={2}
                    className={loading ? 'qms-spin' : ''}
                    aria-hidden="true"
                  />
                  <span>{loading ? 'Syncing' : 'Refresh'}</span>
                </button>
              )}
            </div>
          </nav>

          {banners}
          {children}
        </main>
      </div>
    </div>
  );
}
