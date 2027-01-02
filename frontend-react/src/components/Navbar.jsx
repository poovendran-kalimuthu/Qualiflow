import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, LogOut, RefreshCw, Search } from 'lucide-react';
import ikinNavbarLogo from '../assets/ikin-navbar-logo.png';
import { useMagneticButton } from '../utils/animations.js';

const SECTION_TITLES = {
  dashboard: 'Dashboard',
  tasks: 'Task Manager',
  'task-iir': 'Inspection Workspace',
  approvals: 'QC Manager Approvals',
  traceability: 'Traceability',
  reports: 'Reports & Analytics',
  iirs: 'IIR Register',
  firs: 'FIR Register',
  virs: 'VIR Register',
  grns: 'GRN / Order Register',
  dispatches: 'Dispatch Register',
  ncrs: 'NCR Register',
  'ncr-review': 'NCR CAPA & Review',
  drns: 'DRN Register',
  'drn-review': 'DRN Review',
  dirs: 'DIR Register',
  masters: 'Masters & Formatting',
  complaints: 'Field Complaints',
  'complaint-register': 'Register Complaint',
  'complaint-detail': 'Complaint Details',
  users: 'User Management',
  rbac: 'Role Permissions',
  automation: 'Automation Center',
  'ai-integrations': 'AI Integrations',
  'db-backup': 'Backup & Restore',
  'db-flush': 'Database Flush',
  announcements: 'Announcements',
  support: 'Support Center',
  profile: 'My Account',
};

export default function Navbar({
  user,
  health,
  loading,
  realtimeConnected = false,
  activeSection,
  announcementsCount = 0,
  approvalsCount = 0,
  ncrReviewCount = 0,
  iirCount = 0,
  firCount = 0,
  virCount = 0,
  grnCount = 0,
  dispatchCount = 0,
  drnCount = 0,
  complaintsPendingCount = 0,
  isComplaintsOnly = false,
  canOpenApprovals,
  onSelectSection,
  onRefresh,
  onSignOut,
}) {
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdActiveIdx, setCmdActiveIdx] = useState(0);
  const cmdWrapRef = useRef(null);
  const cmdInputRef = useRef(null);
  const magneticSignOut = useMagneticButton();

  const isAdministration = user?.role === 'Administration';
  const isInspectorLimited = user?.role === 'QC Inspector';
  const isQcEngineerLimited = user?.role === 'QC Engineer';
  const isVendorEngineerLimited = user?.role === 'QC Engineer Vendor Line';
  const canViewUsers = Boolean(user?.permissions?.users?.view);
  const canManageRbac = Boolean(
    isAdministration || user?.permissions?.rbac?.view || user?.permissions?.rbac?.manage
  );
  const canManageAutomation = Boolean(
    ['Administration', 'QC Manager'].includes(user?.role) || user?.permissions?.automation?.manage
  );
  const canManageMcp = Boolean(isAdministration || user?.permissions?.mcp?.manage);
  const canFlushDb = Boolean(isAdministration || user?.permissions?.admin?.flush);
  const canManageMasters = Boolean(
    ['Administration', 'QC Manager', 'QC Engineer', 'QC Engineer Vendor Line'].includes(
      user?.role
    ) || user?.permissions?.tasks?.create
  );
  const canApprove = Boolean(
    user?.permissions?.approvals?.approve ??
      ['QC Manager', 'Administration'].includes(user?.role)
  );
  const showApprovalsLink =
    isQcEngineerLimited ||
    isVendorEngineerLimited ||
    (canOpenApprovals !== undefined ? canOpenApprovals : canApprove);
  const canViewTraceability = Boolean(
    isQcEngineerLimited ||
      isVendorEngineerLimited ||
      (user?.permissions?.traceability?.view ?? canApprove)
  );

  const quickJumpPages = useMemo(() => {
    if (isComplaintsOnly) {
      return [
        { id: 'complaints', label: 'Field Complaints', group: 'Workspace', count: complaintsPendingCount },
        { id: 'complaint-register', label: 'Register Complaint', group: 'Actions' },
      ];
    }

    const pages = [
      { id: 'dashboard', label: 'Dashboard', group: 'Core' },
      { id: 'tasks', label: 'Task Manager', group: 'Core' },
    ];

    if (!isInspectorLimited && showApprovalsLink) {
      pages.push({ id: 'approvals', label: 'Approvals', group: 'Core', count: approvalsCount });
    }
    if (!isInspectorLimited && canViewTraceability) {
      pages.push({ id: 'traceability', label: 'Traceability', group: 'Core' });
    }
    if (!isInspectorLimited) {
      pages.push({ id: 'reports', label: 'Reports & Analytics', group: 'Core' });
    }

    if (isInspectorLimited) {
      pages.push(
        { id: 'iirs', label: 'IIR Register', group: 'Registers', count: iirCount },
        { id: 'firs', label: 'FIR Register', group: 'Registers', count: firCount },
        { id: 'dirs', label: 'DIR Register', group: 'Registers' }
      );
    } else if (isQcEngineerLimited) {
      pages.push(
        { id: 'iirs', label: 'IIR Register', group: 'Registers', count: iirCount },
        { id: 'firs', label: 'FIR Register', group: 'Registers', count: firCount },
        { id: 'grns', label: 'GRN / Order Register', group: 'Registers', count: grnCount },
        { id: 'ncrs', label: 'NCR Register', group: 'Registers', count: ncrReviewCount },
        { id: 'drns', label: 'DRN Register', group: 'Registers', count: drnCount },
        { id: 'dirs', label: 'DIR Register', group: 'Registers' }
      );
    } else if (isVendorEngineerLimited) {
      pages.push(
        { id: 'virs', label: 'VIR Register', group: 'Registers', count: virCount },
        { id: 'dispatches', label: 'Dispatch Register', group: 'Registers', count: dispatchCount },
        { id: 'dirs', label: 'DIR Register', group: 'Registers' }
      );
    } else {
      pages.push(
        { id: 'iirs', label: 'IIR Register', group: 'Registers', count: iirCount },
        { id: 'firs', label: 'FIR Register', group: 'Registers', count: firCount },
        { id: 'virs', label: 'VIR Register', group: 'Registers', count: virCount },
        { id: 'grns', label: 'GRN / Order Register', group: 'Registers', count: grnCount },
        { id: 'dispatches', label: 'Dispatch Register', group: 'Registers', count: dispatchCount },
        { id: 'ncrs', label: 'NCR Register', group: 'Registers', count: ncrReviewCount },
        { id: 'drns', label: 'DRN Register', group: 'Registers', count: drnCount },
        { id: 'dirs', label: 'DIR Register', group: 'Registers' },
        ...(canManageMasters
          ? [{ id: 'masters', label: 'Masters & Formatting', group: 'Registers' }]
          : []),
        { id: 'complaints', label: 'Field Complaints', group: 'Registers', count: complaintsPendingCount }
      );
    }

    if (canViewUsers) {
      pages.push({ id: 'users', label: 'User Management', group: 'Administration' });
    }
    if (canManageRbac) {
      pages.push({ id: 'rbac', label: 'Role Permissions', group: 'Administration' });
    }
    if (canManageAutomation) {
      pages.push({ id: 'automation', label: 'Automation Center', group: 'Administration' });
    }
    if (canManageMcp) {
      pages.push({ id: 'ai-integrations', label: 'AI Integrations', group: 'Administration' });
    }
    if (isAdministration) {
      pages.push({ id: 'db-backup', label: 'Backup & Restore', group: 'Administration' });
    }
    if (canFlushDb) {
      pages.push({ id: 'db-flush', label: 'Database Flush', group: 'Administration' });
    }

    pages.push(
      { id: 'announcements', label: 'Announcements', group: 'General', count: announcementsCount },
      { id: 'support', label: 'Support Center', group: 'General' },
      { id: 'profile', label: 'My Account', group: 'General' }
    );

    return pages;
  }, [
    isComplaintsOnly,
    complaintsPendingCount,
    isInspectorLimited,
    showApprovalsLink,
    approvalsCount,
    canViewTraceability,
    isQcEngineerLimited,
    isVendorEngineerLimited,
    iirCount,
    firCount,
    virCount,
    grnCount,
    dispatchCount,
    ncrReviewCount,
    drnCount,
    canManageMasters,
    canViewUsers,
    canManageRbac,
    canManageAutomation,
    canManageMcp,
    canFlushDb,
    announcementsCount,
  ]);

  const filteredPages = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    if (!q) return quickJumpPages;
    return quickJumpPages.filter(
      (p) => p.label.toLowerCase().includes(q) || p.group.toLowerCase().includes(q)
    );
  }, [quickJumpPages, cmdQuery]);

  useEffect(() => {
    setCmdActiveIdx(0);
  }, [cmdQuery, cmdOpen]);

  useEffect(() => {
    function handleKeyDown(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen(true);
        requestAnimationFrame(() => cmdInputRef.current?.focus());
      } else if (e.key === 'Escape') {
        setCmdOpen(false);
      }
    }
    function handleOutside(e) {
      if (cmdWrapRef.current && !cmdWrapRef.current.contains(e.target)) {
        setCmdOpen(false);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleOutside);
    };
  }, []);

  const dbConnected = health?.database === 'connected';
  const currentTitle = SECTION_TITLES[activeSection] || 'Workspace';

  function handleJump(sectionId) {
    setCmdOpen(false);
    setCmdQuery('');
    onSelectSection(sectionId);
  }

  return (
    <header className="top-navbar-wrap">
      <div className="top-navbar">
        <div className="top-navbar-left">
          <button
            type="button"
            className="top-navbar-brand"
            aria-label="ikin QMS Home"
            onClick={() => onSelectSection(isComplaintsOnly ? 'complaints' : 'dashboard')}
          >
            <img src={ikinNavbarLogo} alt="ikin" className="top-navbar-logo" />
          </button>

          <span className="top-navbar-vdivider" aria-hidden="true" />

          <div className="top-nav-context" aria-label="Current page">
            <span className="top-nav-context-page">{currentTitle}</span>
            {user?.role && <span className="top-nav-context-role">{user.role}</span>}
          </div>
        </div>

        <div className="top-nav-cmd-wrap" ref={cmdWrapRef}>
          <div className={`top-nav-cmd-box ${cmdOpen ? 'is-open' : ''}`}>
            <Search size={14} strokeWidth={1.85} className="top-nav-cmd-icon" aria-hidden="true" />
            <input
              ref={cmdInputRef}
              type="search"
              autoComplete="off"
              className="top-nav-cmd-input"
              placeholder="Quick jump to any page..."
              aria-label="Quick jump to page"
              value={cmdQuery}
              onFocus={() => setCmdOpen(true)}
              onChange={(e) => {
                setCmdQuery(e.target.value);
                setCmdOpen(true);
              }}
              onKeyDown={(e) => {
                if (!cmdOpen) return;
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setCmdActiveIdx((prev) =>
                    filteredPages.length ? (prev + 1) % filteredPages.length : 0
                  );
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setCmdActiveIdx((prev) =>
                    filteredPages.length
                      ? (prev - 1 + filteredPages.length) % filteredPages.length
                      : 0
                  );
                } else if (e.key === 'Enter' && filteredPages[cmdActiveIdx]) {
                  e.preventDefault();
                  handleJump(filteredPages[cmdActiveIdx].id);
                }
              }}
            />
            <kbd className="top-nav-cmd-kbd" aria-hidden="true">⌘K</kbd>
          </div>

          {cmdOpen && (
            <div className="top-nav-cmd-menu" role="listbox" aria-label="Quick navigation">
              {filteredPages.length === 0 ? (
                <div className="top-nav-cmd-empty">No matching pages</div>
              ) : (
                filteredPages.map((page, idx) => (
                  <button
                    key={page.id}
                    type="button"
                    role="option"
                    aria-selected={idx === cmdActiveIdx}
                    className={`top-nav-cmd-item ${idx === cmdActiveIdx ? 'is-active' : ''} ${
                      activeSection === page.id ? 'is-current' : ''
                    }`}
                    onMouseEnter={() => setCmdActiveIdx(idx)}
                    onClick={() => handleJump(page.id)}
                  >
                    <span className="top-nav-cmd-item-label">{page.label}</span>
                    <span className="top-nav-cmd-item-right">
                      {page.count > 0 && (
                        <span className="nav-badge-count">{page.count}</span>
                      )}
                      <span className="top-nav-cmd-item-group">{page.group}</span>
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <div className="top-navbar-right">
          <div
            className="top-nav-status-pill"
            title={`API: ${health?.status} · DB: ${health?.database} · Realtime: ${
              realtimeConnected ? 'Live SSE' : 'Polling'
            }`}
          >
            <span
              className={`top-nav-status-dot ${
                dbConnected && realtimeConnected
                  ? 'is-ok'
                  : dbConnected
                    ? 'is-warn'
                    : 'is-err'
              }`}
              aria-hidden="true"
            />
            <span>{dbConnected ? (realtimeConnected ? 'Live Sync' : 'Connected') : 'Offline'}</span>
          </div>

          {!isComplaintsOnly && (
            <button
              type="button"
              className="top-nav-icon-btn"
              onClick={() => onSelectSection('announcements')}
              aria-label="Announcements"
              title="Announcements"
            >
              <Bell size={15} strokeWidth={1.9} aria-hidden="true" />
              {announcementsCount > 0 && (
                <span className="top-nav-bell-badge">{announcementsCount}</span>
              )}
            </button>
          )}

          <button
            type="button"
            className="btn top-nav-refresh-btn"
            onClick={onRefresh}
            disabled={loading}
            title="Refresh workspace data"
          >
            <RefreshCw size={13} strokeWidth={2} className={loading ? 'qms-spin' : ''} aria-hidden="true" />
            <span>{loading ? 'Syncing...' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            ref={magneticSignOut.ref}
            onMouseMove={magneticSignOut.onMouseMove}
            onMouseLeave={magneticSignOut.onMouseLeave}
            className="btn btn-primary top-nav-signout-btn"
            onClick={onSignOut}
          >
            <LogOut size={14} strokeWidth={2} aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
