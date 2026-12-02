import { useEffect, useRef, useState } from 'react';
import ikinNavbarLogo from '../assets/ikin-navbar-logo.png';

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
  approvalsCount = 0,
  onSelectSection,
  onSelectTaskCategory,
  onRefresh,
  onOpenPassword,
  onSignOut,
}) {
  const [openMenu, setOpenMenu] = useState('');
  const navRef = useRef(null);

  const canManageUsers = Boolean(user?.permissions?.users?.view);
  const canApprove = ['QC Manager', 'Administration'].includes(user?.role);
  const dbConnected = health?.database === 'connected';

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

  const taskCards = [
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

  const adminCards = [
    {
      id: 'users',
      icon: 'users',
      tone: 'indigo',
      title: 'User Management',
      description: 'Add, edit, assign roles, and manage dual-login accounts',
      action: () => onSelectSection('users'),
    },
    {
      id: 'rbac',
      icon: 'shield',
      tone: 'cyan',
      title: 'Role Permissions',
      description: 'Inspect RBAC access across Administration and QC roles',
      action: () => onSelectSection('rbac'),
    },
    {
      id: 'password',
      icon: 'key',
      tone: 'emerald',
      title: 'Password Settings',
      description: 'Configure your Email & Password alongside Google OAuth',
      action: () => onOpenPassword(),
    },
  ];

  const activeMenuCards = openMenu === 'tasks' ? taskCards : adminCards;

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
              onSelectSection(canManageUsers ? 'users' : 'tasks');
            }}
          >
            <img src={ikinNavbarLogo} alt="ikin" className="top-navbar-logo" />
          </button>

          <span className="top-navbar-vdivider" aria-hidden="true" />

          <nav className="top-navbar-links" aria-label="Top navigation">
            <button
              type="button"
              className={`top-nav-link ${
                (activeSection === 'tasks' && !openMenu) || openMenu === 'tasks'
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
              className={`top-nav-link ${activeSection === 'ncrs' && !openMenu ? 'is-active' : ''}`}
              onClick={() => {
                setOpenMenu('');
                onSelectSection('ncrs');
              }}
            >
              <span>NCR Register</span>
              {ncrReviewCount > 0 && <span className="nav-badge-count">{ncrReviewCount}</span>}
            </button>

            <button
              type="button"
              className={`top-nav-link ${activeSection === 'drns' && !openMenu ? 'is-active' : ''}`}
              onClick={() => {
                setOpenMenu('');
                onSelectSection('drns');
              }}
            >
              <span>DRN Register</span>
              {drnCount > 0 && <span className="sidebar-item-count">{drnCount}</span>}
            </button>

            {canApprove && (
              <>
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
              </>
            )}

            {canApprove && (
              <>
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
              </>
            )}

            {canManageUsers && (
              <>
                <button
                  type="button"
                  className={`top-nav-link ${activeSection === 'users' && !openMenu ? 'is-active' : ''}`}
                  onClick={() => {
                    setOpenMenu('');
                    onSelectSection('users');
                  }}
                >
                  User Management
                </button>

                <button
                  type="button"
                  className={`top-nav-link ${openMenu === 'admin' ? 'is-open' : ''}`}
                  onMouseEnter={() => setOpenMenu('admin')}
                  onClick={() => setOpenMenu((prev) => (prev === 'admin' ? '' : 'admin'))}
                  aria-expanded={openMenu === 'admin'}
                >
                  <span>Administration</span>
                  <ChevronIcon open={openMenu === 'admin'} />
                </button>
              </>
            )}

            <button
              type="button"
              className={`top-nav-link ${activeSection === 'profile' && !openMenu ? 'is-active' : ''}`}
              onClick={() => {
                setOpenMenu('');
                onSelectSection('profile');
              }}
            >
              My Account
            </button>
          </nav>
        </div>

        <div className="top-navbar-right">
          <div
            className="top-nav-status-pill"
            title={`API: ${health?.status} · DB: ${health?.database} · Realtime: ${
              realtimeConnected ? 'Live SSE' : 'Polling'
            }`}
          >
            <span
              className={`dot ${dbConnected ? 'dot-ok' : 'dot-warn'} ${
                loading || realtimeConnected ? 'is-pulsing' : ''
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
            className="btn-nav-primary"
            onClick={onSignOut}
          >
            Sign Out
          </button>
        </div>
      </div>

      {(openMenu === 'tasks' || (openMenu === 'admin' && canManageUsers)) && (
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
                    <span className="mega-card-title">{card.title}</span>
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
                {openMenu === 'tasks' ? '3 Categories' : 'RBAC Active'}
              </div>
              <div className="mega-spotlight-title">
                {openMenu === 'tasks' ? 'Task Creation & Queue' : 'Administration Workspace'}
              </div>
              <p className="mega-spotlight-text">
                {openMenu === 'tasks'
                  ? 'Create Inward, Device, and Vendor-line inspection tasks.'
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
                  } else {
                    onSelectSection('users');
                  }
                }}
              >
                {openMenu === 'tasks' ? 'Open Task Manager' : 'Open User Management'}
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
              {canManageUsers && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu('');
                      onSelectSection('users');
                    }}
                  >
                    User Management
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu('');
                      onSelectSection('rbac');
                    }}
                  >
                    Role Permissions
                  </button>
                </>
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
