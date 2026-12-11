import { useEffect, useRef, useState } from 'react';
import ikinNavbarLogo from '../assets/ikin-navbar-logo.png';
import { useMagneticButton } from '../utils/animations.js';

function ChevronIcon({ open }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{
        transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
        transition: 'transform 0.2s ease-in-out',
      }}
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function ArrowUpRightIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 17 17 7" />
      <path d="M7 7h10v10" />
    </svg>
  );
}

function MenuCardIcon({ type }) {
  const common = {
    width: 17,
    height: 17,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  };

  switch (type) {
    case 'tasks':
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path d="M8 2v4" />
          <path d="M16 2v4" />
          <path d="m9 14 2 2 4-4" />
        </svg>
      );
    case 'users':
      return (
        <svg {...common}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M19 8v6" />
          <path d="M22 11h-6" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...common}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case 'key':
      return (
        <svg {...common}>
          <circle cx="7.5" cy="15.5" r="4.5" />
          <path d="m21 2-9.6 9.6" />
          <path d="m15.5 7.5 3 3L22 7l-3-3" />
        </svg>
      );
    case 'register':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="m9 15 2 2 4-4" />
        </svg>
      );
    case 'box':
      return (
        <svg {...common}>
          <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </svg>
      );
    case 'alert':
      return (
        <svg {...common}>
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    case 'clipboard':
      return (
        <svg {...common}>
          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
          <rect x="9" y="3" width="6" height="4" rx="1" />
          <path d="M9 12h6" />
          <path d="M9 16h4" />
        </svg>
      );
    case 'database':
      return (
        <svg {...common}>
          <ellipse cx="12" cy="5" rx="8" ry="3" />
          <path d="M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
          <path d="M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
        </svg>
      );
  }
}

export default function Navbar({
  user,
  health,
  loading,
  realtimeConnected = false,
  activeSection,
  ncrReviewCount = 0,
  drnCount = 0,
  iirCount = 0,
  firCount = 0,
  virCount = 0,
  grnCount = 0,
  dispatchCount = 0,
  isComplaintsOnly = false,
  dirCount = 0,
  dirPendingCount = 0,
  approvalsCount = 0,
  announcementsCount = 0,
  supportCount = 0,
  complaintsPendingCount = 0,
  canOpenApprovals,
  onSelectSection,
  onSelectTaskCategory,
  onRefresh,
  onOpenPassword,
  onSignOut,
}) {
  const [openMenu, setOpenMenu] = useState('');
  const navRef = useRef(null);

  const canViewUsers = Boolean(user?.permissions?.users?.view);
  const isAdministration = user?.role === 'Administration';
  const isInspectorLimited = user?.role === 'QC Inspector';
  const isQcEngineerLimited = user?.role === 'QC Engineer';
  const isVendorEngineerLimited = user?.role === 'QC Engineer Vendor Line';
  const canManageAutomation = ['Administration', 'QC Manager'].includes(user?.role);
  const canManageMasters = Boolean(
    ['Administration', 'QC Manager', 'QC Engineer', 'QC Engineer Vendor Line'].includes(
      user?.role
    ) || user?.permissions?.tasks?.create
  );
  const canManageRbac = Boolean(
    isAdministration || user?.permissions?.rbac?.manage || user?.permissions?.rbac?.view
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
    isQcEngineerLimited || isVendorEngineerLimited || (user?.permissions?.traceability?.view ?? canApprove)
  );
  const dbConnected = health?.database === 'connected';
  const magneticSignOut = useMagneticButton();

  useEffect(() => {
    function handleOutsideClick(e) {
      if (navRef.current && !navRef.current.contains(e.target)) {
        setOpenMenu('');
      }
    }
    function handleEscape(e) {
      if (e.key === 'Escape') {
        setOpenMenu('');
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const allTaskCards = [
    {
      id: 'inward',
      icon: 'tasks',
      tone: 'cyan',
      title: 'Inward Inspection',
      description: 'Mechanical, Electrical, Consumables & Sub-Assembly QC',
      action: () => onSelectTaskCategory('Inward Inspection'),
    },
    {
      id: 'device',
      icon: 'tasks',
      tone: 'indigo',
      title: 'Device Inspection',
      description: 'Intermediate QC, Final QC & Final Visual Inspection',
      action: () => onSelectTaskCategory('Device Inspection'),
    },
    {
      id: 'vendor',
      icon: 'tasks',
      tone: 'amber',
      title: 'Vendor - line QC',
      description: 'Vendor Visit Inspection & CAPA Visit workflows',
      action: () => onSelectTaskCategory('Vendor-line Inspection'),
    },
  ];

  const taskCards = allTaskCards.filter((card) =>
    isVendorEngineerLimited
      ? card.id === 'vendor'
      : isQcEngineerLimited
        ? ['inward', 'device'].includes(card.id)
        : true
  );

  const workspaceCards = [
    ...(canViewUsers
      ? [
        {
          id: 'users',
          icon: 'users',
          tone: 'indigo',
          title: 'User Management',
          description: 'Add, edit, assign roles, and manage user accounts',
          action: () => onSelectSection('users'),
        },
      ]
      : []),
    ...(canManageRbac
      ? [
        {
          id: 'rbac',
          icon: 'shield',
          tone: 'cyan',
          title: 'Access Control (RBAC)',
          description: 'Configure role permissions for QMS modules',
          action: () => onSelectSection('rbac'),
        },
      ]
      : []),
    {
      id: 'announcements',
      icon: 'alert',
      tone: 'amber',
      title: 'Announcements',
      count: announcementsCount,
      badgeAlert: announcementsCount > 0,
      description: 'Important QMS notices, SOP updates & acknowledgements',
      action: () => onSelectSection('announcements'),
    },
    {
      id: 'support',
      icon: 'clipboard',
      tone: 'cyan',
      title: 'Support',
      count: supportCount,
      badgeAlert: supportCount > 0,
      description: 'Submit helpdesk tickets & view team support responses',
      action: () => onSelectSection('support'),
    },
    {
      id: 'profile',
      icon: 'users',
      tone: 'emerald',
      title: 'My Account',
      description: 'View profile details, role & workspace account status',
      action: () => onSelectSection('profile'),
    },
    {
      id: 'password',
      icon: 'key',
      tone: 'emerald',
      title: 'Password Settings',
      description: 'Configure your Email & Password alongside Google OAuth',
      action: () => onOpenPassword(),
    },
    ...(canManageMasters
      ? [
        {
          id: 'masters',
          icon: 'database',
          tone: 'indigo',
          title: 'Masters & Format Vars',
          description: 'Manage Vendors, Parts, Devices, Parameters & Format Variables',
          action: () => onSelectSection('masters'),
        },
      ]
      : []),
    ...(canManageAutomation
      ? [
        {
          id: 'automation',
          icon: 'reports',
          tone: 'indigo',
          title: 'Automation Center',
          description: 'Scheduled daily PDF/Excel reports & Google Drive sync',
          action: () => onSelectSection('automation'),
        },
      ]
      : []),
    ...(isAdministration
      ? [
        {
          id: 'ai-integrations',
          icon: 'shield',
          tone: 'indigo',
          title: 'AI Integrations (MCP)',
          description: 'ChatGPT OAuth 2.1 connector, MCP tools, permissions & logs',
          action: () => onSelectSection('ai-integrations'),
        },
        {
          id: 'db-flush',
          icon: 'database',
          tone: 'amber',
          title: 'Database Flush',
          description: 'Password-verified operational wipe, selective purge & counter reset',
          action: () => onSelectSection('db-flush'),
        },
      ]
      : []),
  ];

  const isWorkspaceSection = [
    'users',
    'rbac',
    'masters',
    'automation',
    'ai-integrations',
    'db-flush',
    'profile',
    'announcements',
    'support',
  ].includes(activeSection);
  const workspaceAlertCount = announcementsCount + supportCount;

  const allRegisterCards = [
    {
      id: 'iirs',
      icon: 'register',
      tone: 'cyan',
      title: 'IIR Register',
      count: iirCount,
      description: 'Inward Material Inspection reports (IIR) & sampling',
      action: () => onSelectSection('iirs'),
    },
    {
      id: 'firs',
      icon: 'register',
      tone: 'indigo',
      title: 'FIR Register',
      count: firCount,
      description: 'Final & Device Inspection reports (Intermediate, Final & Visual)',
      action: () => onSelectSection('firs'),
    },
    {
      id: 'virs',
      icon: 'register',
      tone: 'amber',
      title: 'VIR Register',
      count: virCount,
      description: 'Vendor-line Inspection reports (Sample, In-Process & FG QC)',
      action: () => onSelectSection('virs'),
    },
    {
      id: 'grns',
      icon: 'box',
      tone: 'emerald',
      title: 'GRN / Order Register',
      count: grnCount,
      description: 'GRN, Production & Work Order tracking and final closures',
      action: () => onSelectSection('grns'),
    },
    {
      id: 'dispatches',
      icon: 'box',
      tone: 'emerald',
      title: 'Dispatch Register',
      count: dispatchCount,
      description: 'VIR parts approved for dispatch, quantities & sign-off status',
      action: () => onSelectSection('dispatches'),
    },
    {
      id: 'ncrs',
      icon: 'alert',
      tone: 'amber',
      title: 'NCR Register',
      count: ncrReviewCount,
      badgeAlert: true,
      description: 'Non-Conformance Reports, CAPA & QC Manager dispositions',
      action: () => onSelectSection('ncrs'),
    },
    {
      id: 'drns',
      icon: 'alert',
      tone: 'indigo',
      title: 'DRN Register',
      count: drnCount,
      description: 'Delivery Rejection Notes & vendor return approvals',
      action: () => onSelectSection('drns'),
    },
    {
      id: 'dirs',
      icon: 'clipboard',
      tone: 'cyan',
      title: 'DIR Register (Daily Work Log)',
      count: dirPendingCount || dirCount,
      badgeAlert: dirPendingCount > 0,
      description: 'Daily QC Work Logs, worked hours & consolidated staff reports',
      action: () => onSelectSection('dirs'),
    },
    {
      id: 'complaints',
      icon: 'alert',
      tone: 'amber',
      title: 'Field Failure & Complaints',
      count: complaintsPendingCount,
      badgeAlert: complaintsPendingCount > 0,
      description: 'Customer complaints, field failures, RCA & CAPA tracking',
      action: () => onSelectSection('complaints'),
    },
  ];

  const registerCards = allRegisterCards.filter((card) =>
    isInspectorLimited
      ? ['iirs', 'firs', 'dirs'].includes(card.id)
      : isQcEngineerLimited
        ? ['iirs', 'firs', 'grns', 'ncrs', 'drns', 'dirs'].includes(card.id)
        : isVendorEngineerLimited
          ? ['virs', 'dispatches', 'dirs'].includes(card.id)
          : true
  );

  const isRegisterSection = [
    'iirs',
    'firs',
    'virs',
    'grns',
    'dispatches',
    'ncrs',
    'drns',
    'dirs',
    'complaints',
  ].includes(activeSection);
  const registersAttentionCount = ncrReviewCount + dirPendingCount;

  const activeMenuCards =
    openMenu === 'tasks'
      ? taskCards
      : openMenu === 'registers'
        ? registerCards
        : workspaceCards;

  return (
    <header
      className="top-navbar-wrap"
      ref={navRef}
      onMouseLeave={() => setOpenMenu('')}
    >
      <div className="top-navbar">
        <div className="top-navbar-left">
          <button
            type="button"
            className="top-navbar-brand"
            aria-label="ikin QMS Home"
            onClick={() => {
              setOpenMenu('');
              onSelectSection(isComplaintsOnly ? 'complaints' : 'dashboard');
            }}
          >
            <img src={ikinNavbarLogo} alt="ikin" className="top-navbar-logo" />
          </button>

          <span className="top-navbar-vdivider" aria-hidden="true" />

          <nav className="top-navbar-links" aria-label="Top navigation">
            {isComplaintsOnly ? (
              <button
                type="button"
                className={`top-nav-link ${['complaints', 'complaint-register', 'complaint-detail'].includes(activeSection) &&
                  !openMenu
                  ? 'is-active'
                  : ''
                  }`}
                onClick={() => {
                  setOpenMenu('');
                  onSelectSection('complaints');
                }}
              >
                <span>Field Complaints</span>
                {complaintsPendingCount > 0 && (
                  <span className="nav-badge-count">{complaintsPendingCount}</span>
                )}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={`top-nav-link ${activeSection === 'dashboard' && !openMenu ? 'is-active' : ''}`}
                  onClick={() => {
                    setOpenMenu('');
                    onSelectSection('dashboard');
                  }}
                >
                  <span>Dashboard</span>
                </button>

                <button
                  type="button"
                  className={`top-nav-link ${(activeSection === 'tasks' && !openMenu) || openMenu === 'tasks'
                    ? 'is-open'
                    : ''
                    }`}
                  onMouseEnter={() => setOpenMenu('tasks')}
                  onClick={() => {
                    setOpenMenu('');
                    onSelectTaskCategory('');
                    onSelectSection('tasks');
                  }}
                  aria-expanded={openMenu === 'tasks'}
                >
                  <span>Task Manager</span>
                  <ChevronIcon open={openMenu === 'tasks'} />
                </button>

                <button
                  type="button"
                  className={`top-nav-link ${(isRegisterSection && !openMenu) || openMenu === 'registers'
                    ? 'is-open'
                    : ''
                    }`}
                  onMouseEnter={() => setOpenMenu('registers')}
                  onClick={() => setOpenMenu((prev) => (prev === 'registers' ? '' : 'registers'))}
                  aria-expanded={openMenu === 'registers'}
                >
                  <span>Registers</span>
                  {registersAttentionCount > 0 && (
                    <span className="nav-badge-count">{registersAttentionCount}</span>
                  )}
                  <ChevronIcon open={openMenu === 'registers'} />
                </button>

                {!isInspectorLimited && showApprovalsLink && (
                  <button
                    type="button"
                    className={`top-nav-link ${activeSection === 'approvals' && !openMenu ? 'is-active' : ''}`}
                    onClick={() => {
                      setOpenMenu('');
                      onSelectSection('approvals');
                    }}
                  >
                    <span>Approvals</span>
                    {approvalsCount > 0 && <span className="nav-badge-count">{approvalsCount}</span>}
                  </button>
                )}

                {!isInspectorLimited && canViewTraceability && (
                  <button
                    type="button"
                    className={`top-nav-link ${activeSection === 'traceability' && !openMenu ? 'is-active' : ''}`}
                    onClick={() => {
                      setOpenMenu('');
                      onSelectSection('traceability');
                    }}
                  >
                    <span>Traceability</span>
                  </button>
                )}

                {!isInspectorLimited && (
                  <button
                    type="button"
                    className={`top-nav-link ${activeSection === 'reports' && !openMenu ? 'is-active' : ''}`}
                    onClick={() => {
                      setOpenMenu('');
                      onSelectSection('reports');
                    }}
                  >
                    <span>Reports</span>
                  </button>
                )}

                <button
                  type="button"
                  className={`top-nav-link ${openMenu === 'workspace' || (isWorkspaceSection && !openMenu) ? 'is-open' : ''
                    }`}
                  onMouseEnter={() => setOpenMenu('workspace')}
                  onClick={() => setOpenMenu((prev) => (prev === 'workspace' ? '' : 'workspace'))}
                  aria-expanded={openMenu === 'workspace'}
                >
                  <span>More</span>
                  {workspaceAlertCount > 0 && (
                    <span className="nav-badge-count">{workspaceAlertCount}</span>
                  )}
                  <ChevronIcon open={openMenu === 'workspace'} />
                </button>
              </>
            )}
          </nav>
        </div>

        <div className="top-navbar-right">
          <div
            className="top-nav-status-pill"
            title={`API: ${health?.status} · DB: ${health?.database} · Realtime: ${realtimeConnected ? 'Live SSE' : 'Polling'
              }`}
          >
            <span
              className={`dot ${dbConnected ? 'dot-ok' : 'dot-warn'} ${loading || realtimeConnected ? 'is-pulsing' : ''
                }`}
            />
            <span>
              {loading
                ? 'Syncing...'
                : dbConnected && realtimeConnected
                  ? 'Live Sync'
                  : `DB: ${health?.database || 'unknown'}`}
            </span>
          </div>

          <button
            type="button"
            className="btn-nav-outline"
            disabled={loading}
            onClick={onRefresh}
          >
            {loading ? (
              <>
                <span className="sync-spinner-sm" aria-hidden="true" />
                <span>Refreshing...</span>
              </>
            ) : (
              'Refresh'
            )}
          </button>

          <button
            type="button"
            className="btn-nav-primary qms-magnetic-btn"
            onClick={onSignOut}
            {...magneticSignOut}
          >
            Sign Out
          </button>
        </div>
      </div>

      {(openMenu === 'tasks' ||
        openMenu === 'registers' ||
        openMenu === 'workspace') && (
          <div className="mega-menu" role="region" aria-label="Navigation submenu">
            <div className="mega-menu-body">
              <div className="mega-menu-grid">
                {activeMenuCards.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    className={`mega-card ${activeSection === card.id ? 'is-current' : ''}`}
                    onClick={() => {
                      setOpenMenu('');
                      card.action();
                    }}
                  >
                    <span className={`mega-card-icon tone-${card.tone}`}>
                      <MenuCardIcon type={card.icon} />
                    </span>
                    <span className="mega-card-content">
                      <span className="mega-card-title">
                        <span>{card.title}</span>
                        {card.count > 0 && (
                          <span
                            className={`nav-badge-count ${card.badgeAlert ? '' : 'is-neutral'}`}
                            style={{ marginLeft: 6 }}
                          >
                            {card.count}
                          </span>
                        )}
                      </span>
                      <span className="mega-card-desc">{card.description}</span>
                    </span>
                    <span className="mega-card-arrow">
                      <ArrowUpRightIcon />
                    </span>
                  </button>
                ))}
              </div>

              <div className="mega-spotlight">
                <div className="mega-spotlight-badge">
                  {openMenu === 'tasks'
                    ? '3 Categories'
                    : openMenu === 'registers'
                      ? '7 Registers'
                      : 'RBAC Active'}
                </div>
                <div className="mega-spotlight-title">
                  {openMenu === 'tasks'
                    ? 'Task Creation & Queue'
                    : openMenu === 'registers'
                      ? 'QMS Quality Registers'
                      : 'Administration Workspace'}
                </div>
                <p className="mega-spotlight-text">
                  {openMenu === 'tasks'
                    ? 'Create Inward, Device, and Vendor-line inspection tasks.'
                    : openMenu === 'registers'
                      ? 'Access IIR, FIR, VIR, GRN, NCR, DRN, and Daily Work Log (DIR) registers.'
                      : 'Manage users, designations, and RBAC roles across ikin.'}
                </p>
                <button
                  type="button"
                  className="btn-nav-primary"
                  style={{ width: '100%' }}
                  onClick={() => {
                    setOpenMenu('');
                    if (openMenu === 'tasks') {
                      onSelectTaskCategory('');
                      onSelectSection('tasks');
                    } else if (openMenu === 'registers') {
                      onSelectSection('dirs');
                    } else {
                      onSelectSection('users');
                    }
                  }}
                >
                  {openMenu === 'tasks'
                    ? 'Open Task Manager'
                    : openMenu === 'registers'
                      ? 'Open Daily Work Log (DIR)'
                      : 'Open User Management'}
                </button>
              </div>
            </div>

            <div className="mega-menu-footer">
              <div className="mega-footer-links">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu('');
                    onSelectTaskCategory('');
                    onSelectSection('tasks');
                  }}
                >
                  Task Manager
                </button>
                {canViewUsers && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu('');
                      onSelectSection('users');
                    }}
                  >
                    User Management
                  </button>
                )}
                {canManageRbac && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu('');
                      onSelectSection('rbac');
                    }}
                  >
                    Access Control (RBAC)
                  </button>
                )}
                {isAdministration && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu('');
                      onSelectSection('db-flush');
                    }}
                  >
                    Database Flush
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu('');
                    onOpenPassword();
                  }}
                >
                  Account Security
                </button>
              </div>
              <div className="mega-footer-cta">
                <span>
                  Signed in as <strong>{user?.name}</strong> ({user?.role})
                </span>
              </div>
            </div>
          </div>
        )}
    </header>
  );
}
