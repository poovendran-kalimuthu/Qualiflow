import { useState } from 'react';
import ikinLogo from '../assets/ikin-logo.png';

function BrandMark() {
  return <img src={ikinLogo} alt="ikin" className="sidebar-brand-logo" />;
}

function Icon({ name }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  };

  switch (name) {
    case 'dirs':
      return (
        <svg {...common}>
          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
          <rect x="9" y="3" width="6" height="4" rx="1" />
          <path d="M9 12h6" />
          <path d="M9 16h4" />
        </svg>
      );
    case 'drns':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="m10 13 4 4" />
          <path d="m14 13-4 4" />
        </svg>
      );
    case 'iirs':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6" />
          <path d="m9 15 2 2 4-4" />
        </svg>
      );
    case 'grns':
      return (
        <svg {...common}>
          <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </svg>
      );
    case 'ncrs':
      return (
        <svg {...common}>
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    case 'approvals':
      return (
        <svg {...common}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case 'traceability':
      return (
        <svg {...common}>
          <circle cx="18" cy="18" r="3" />
          <circle cx="6" cy="6" r="3" />
          <path d="M13 6h3a2 2 0 0 1 2 2v7" />
          <path d="M6 9v12" />
        </svg>
      );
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
    case 'profile':
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
        </svg>
      );
    case 'settings':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.78 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
    case 'collapse':
      return (
        <svg {...common}>
          <path d="M11 17l-5-5 5-5" />
          <path d="M18 17V7" />
        </svg>
      );
    case 'expand':
      return (
        <svg {...common}>
          <path d="M13 17l5-5-5-5" />
          <path d="M6 17V7" />
        </svg>
      );
    case 'logout':
      return (
        <svg {...common}>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <path d="m16 17 5-5-5-5" />
          <path d="M21 12H9" />
        </svg>
      );
    default:
      return null;
  }
}

export default function Sidebar({
  user,
  loading = false,
  activeSection,
  onSelectSection,
  onOpenPassword,
  onSignOut,
  usersCount = 0,
  tasksCount = 0,
  ncrReviewCount = 0,
  drnCount = 0,
  iirCount = 0,
  firCount = 0,
  virCount = 0,
  grnCount = 0,
  dirCount = 0,
  dirPendingCount = 0,
  approvalsCount = 0,
  canOpenApprovals,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [registersExpanded, setRegistersExpanded] = useState(true);
  const [usersExpanded, setUsersExpanded] = useState(true);
  const [openFlyout, setOpenFlyout] = useState('');

  const registerItems = [
    { id: 'iirs', label: 'IIR Register', count: iirCount },
    { id: 'firs', label: 'FIR Register', count: firCount },
    { id: 'virs', label: 'VIR Register', count: virCount },
    { id: 'grns', label: 'GRN Register', count: grnCount },
    { id: 'ncrs', label: 'NCR Register', count: ncrReviewCount, alert: true },
    { id: 'drns', label: 'DRN Register', count: drnCount },
    {
      id: 'dirs',
      label: 'DIR Register',
      count: dirPendingCount || dirCount,
      alert: dirPendingCount > 0,
    },
  ];
  const isRegisterSection = registerItems.some((item) => item.id === activeSection);
  const registersAttentionCount = ncrReviewCount + dirPendingCount;

  const canManageUsers = Boolean(user?.permissions?.users?.view);
  const canApprove = Boolean(
    user?.permissions?.approvals?.approve ??
      ['QC Manager', 'Administration'].includes(user?.role)
  );
  const showApprovalsLink = canOpenApprovals !== undefined ? canOpenApprovals : canApprove;
  const initials = (user?.name || 'Q')
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  function handleNavClick(id) {
    setOpenFlyout('');
    onSelectSection(id);
  }

  return (
    <aside
      className={`sidebar ${collapsed ? 'is-collapsed' : 'is-expanded'}`}
      aria-label="Primary navigation"
    >
      <div className="sidebar-brand-row">
        <div className="sidebar-brand">
          <div className="sidebar-logo-wrap">
            <BrandMark />
          </div>
          {!collapsed && (
            <div className="sidebar-brand-text">
              <div className="sidebar-brand-title">IKIN - QMS</div>
              <div className="sidebar-brand-sub">{user?.role || 'Quality Workspace'}</div>
            </div>
          )}
        </div>
      </div>

      <div className="sidebar-toggle-row">
        <button
          type="button"
          className="sidebar-toggle-btn"
          onClick={() => {
            setCollapsed((prev) => !prev);
            setOpenFlyout('');
          }}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Close sidebar'}
        >
          {!collapsed && <span>Close</span>}
          <span className="sidebar-toggle-icon">
            <Icon name={collapsed ? 'expand' : 'collapse'} />
          </span>
        </button>
      </div>

      <nav className="sidebar-nav" aria-label="QMS sections">
        <div className="sidebar-group">
          <button
            type="button"
            className={`sidebar-item ${activeSection === 'tasks' ? 'active' : ''}`}
            onClick={() => handleNavClick('tasks')}
            title={collapsed ? 'Task Manager' : undefined}
          >
            <span className="sidebar-item-icon">
              <Icon name="tasks" />
            </span>
            {!collapsed && (
              <>
                <span className="sidebar-item-label">Task Manager</span>
                {loading && tasksCount === 0 ? (
                  <span className="skeleton-block skeleton-count" aria-hidden="true" />
                ) : (
                  <span className="sidebar-item-count">{tasksCount}</span>
                )}
              </>
            )}
          </button>

          <div
            className="sidebar-submenu-wrap"
            onMouseLeave={() => {
              if (collapsed && openFlyout === 'registers') setOpenFlyout('');
            }}
          >
            <button
              type="button"
              className={`sidebar-item ${isRegisterSection ? 'active' : ''}`}
              onClick={() => {
                if (collapsed) {
                  setOpenFlyout((prev) => (prev === 'registers' ? '' : 'registers'));
                } else {
                  setRegistersExpanded((prev) => !prev);
                }
              }}
              onMouseEnter={() => {
                if (collapsed) setOpenFlyout('registers');
              }}
              aria-expanded={collapsed ? openFlyout === 'registers' : registersExpanded}
              title={collapsed ? 'Registers' : undefined}
            >
              <span className="sidebar-item-icon">
                <Icon name="iirs" />
              </span>
              {!collapsed && (
                <>
                  <span className="sidebar-item-label">Registers</span>
                  {registersAttentionCount > 0 && (
                    <span className="sidebar-item-count is-alert">
                      {registersAttentionCount}
                    </span>
                  )}
                  <span className="sidebar-plusminus">{registersExpanded ? '−' : '+'}</span>
                </>
              )}
            </button>

            {!collapsed && registersExpanded && (
              <div className="sidebar-sublist">
                {registerItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`sidebar-subitem ${activeSection === item.id ? 'active' : ''}`}
                    onClick={() => handleNavClick(item.id)}
                  >
                    <span className="sidebar-subdot" />
                    <span style={{ flex: 1, textAlign: 'left' }}>{item.label}</span>
                    {item.count > 0 && (
                      <span
                        className={`sidebar-item-count ${item.alert ? 'is-alert' : ''}`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {collapsed && openFlyout === 'registers' && (
              <div className="sidebar-flyout" role="menu" aria-label="Registers menu">
                {registerItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`sidebar-flyout-item ${activeSection === item.id ? 'active' : ''}`}
                    onClick={() => handleNavClick(item.id)}
                  >
                    <span className="sidebar-subdot" />
                    <span style={{ flex: 1, textAlign: 'left' }}>{item.label}</span>
                    {item.count > 0 && (
                      <span
                        className={`sidebar-item-count ${item.alert ? 'is-alert' : ''}`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {showApprovalsLink && (
            <button
              type="button"
              className={`sidebar-item ${activeSection === 'approvals' ? 'active' : ''}`}
              onClick={() => handleNavClick('approvals')}
              title={collapsed ? 'Approvals' : undefined}
            >
              <span className="sidebar-item-icon">
                <Icon name="approvals" />
              </span>
              {!collapsed && (
                <>
                  <span className="sidebar-item-label">Approvals</span>
                  {approvalsCount > 0 && (
                    <span className="sidebar-item-count is-alert">{approvalsCount}</span>
                  )}
                </>
              )}
            </button>
          )}

          {canApprove && (
            <button
              type="button"
              className={`sidebar-item ${activeSection === 'traceability' ? 'active' : ''}`}
              onClick={() => handleNavClick('traceability')}
              title={collapsed ? 'Traceability' : undefined}
            >
              <span className="sidebar-item-icon">
                <Icon name="traceability" />
              </span>
              {!collapsed && (
                <span className="sidebar-item-label">Traceability</span>
              )}
            </button>
          )}
        </div>

        <hr className="sidebar-divider" />

        {canManageUsers && (
          <>
            <div className="sidebar-group">
              <div
                className="sidebar-submenu-wrap"
                onMouseLeave={() => {
                  if (collapsed && openFlyout === 'users') setOpenFlyout('');
                }}
              >
                <button
                  type="button"
                  className={`sidebar-item ${
                    activeSection === 'users' || activeSection === 'rbac' ? 'active' : ''
                  }`}
                  onClick={() => {
                    if (collapsed) {
                      setOpenFlyout((prev) => (prev === 'users' ? '' : 'users'));
                    } else {
                      setUsersExpanded((prev) => !prev);
                    }
                  }}
                  onMouseEnter={() => {
                    if (collapsed) setOpenFlyout('users');
                  }}
                  aria-expanded={collapsed ? openFlyout === 'users' : usersExpanded}
                  title={collapsed ? 'User Management' : undefined}
                >
                  <span className="sidebar-item-icon">
                    <Icon name="users" />
                  </span>
                  {!collapsed && (
                    <>
                      <span className="sidebar-item-label">Users</span>
                      {loading && usersCount === 0 ? (
                        <span className="skeleton-block skeleton-count" aria-hidden="true" />
                      ) : (
                        <span className="sidebar-item-count">{usersCount}</span>
                      )}
                      <span className="sidebar-plusminus">{usersExpanded ? '−' : '+'}</span>
                    </>
                  )}
                </button>

                {!collapsed && usersExpanded && (
                  <div className="sidebar-sublist">
                    <button
                      type="button"
                      className={`sidebar-subitem ${activeSection === 'users' ? 'active' : ''}`}
                      onClick={() => handleNavClick('users')}
                    >
                      <span className="sidebar-subdot" />
                      <span>User Management</span>
                    </button>
                    <button
                      type="button"
                      className={`sidebar-subitem ${activeSection === 'rbac' ? 'active' : ''}`}
                      onClick={() => handleNavClick('rbac')}
                    >
                      <span className="sidebar-subdot" />
                      <span>Role Permissions</span>
                    </button>
                  </div>
                )}

                {collapsed && openFlyout === 'users' && (
                  <div className="sidebar-flyout" role="menu" aria-label="Users menu">
                    <button
                      type="button"
                      className={`sidebar-flyout-item ${activeSection === 'users' ? 'active' : ''}`}
                      onClick={() => handleNavClick('users')}
                    >
                      <span className="sidebar-subdot" />
                      <span>User Management</span>
                    </button>
                    <button
                      type="button"
                      className={`sidebar-flyout-item ${activeSection === 'rbac' ? 'active' : ''}`}
                      onClick={() => handleNavClick('rbac')}
                    >
                      <span className="sidebar-subdot" />
                      <span>Role Permissions</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            <hr className="sidebar-divider" />
          </>
        )}

        <div className="sidebar-group">
          <button
            type="button"
            className={`sidebar-item ${activeSection === 'profile' ? 'active' : ''}`}
            onClick={() => handleNavClick('profile')}
            title={collapsed ? 'My Account' : undefined}
          >
            <span className="sidebar-item-icon">
              <Icon name="profile" />
            </span>
            {!collapsed && <span className="sidebar-item-label">My Account</span>}
          </button>

          <button
            type="button"
            className="sidebar-item"
            onClick={() => {
              setOpenFlyout('');
              onOpenPassword();
            }}
            title={collapsed ? 'Password Settings' : undefined}
          >
            <span className="sidebar-item-icon">
              <Icon name="settings" />
            </span>
            {!collapsed && <span className="sidebar-item-label">Password Settings</span>}
          </button>
        </div>
      </nav>

      <div
        className="sidebar-footer"
        onMouseLeave={() => {
          if (collapsed && openFlyout === 'user') setOpenFlyout('');
        }}
      >
        {collapsed ? (
          <>
            <button
              type="button"
              className="sidebar-avatar-btn"
              onClick={() => setOpenFlyout((prev) => (prev === 'user' ? '' : 'user'))}
              onMouseEnter={() => setOpenFlyout('user')}
              aria-label="Account menu"
            >
              {user?.picture ? (
                <img
                  className="sidebar-avatar"
                  src={user.picture}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="sidebar-avatar">{initials}</span>
              )}
            </button>

            {openFlyout === 'user' && (
              <div className="sidebar-flyout sidebar-flyout-user" role="menu">
                <div className="sidebar-flyout-profile">
                  {user?.picture ? (
                    <img
                      className="sidebar-avatar"
                      src={user.picture}
                      alt={user.name}
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="sidebar-avatar">{initials}</span>
                  )}
                  <div>
                    <div className="sidebar-user-name">{user?.name}</div>
                    <div className="sidebar-user-role">{user?.role}</div>
                  </div>
                </div>
                <hr className="sidebar-divider" style={{ margin: '10px 0' }} />
                <button
                  type="button"
                  className="sidebar-flyout-item"
                  onClick={() => {
                    setOpenFlyout('');
                    onOpenPassword();
                  }}
                >
                  <Icon name="settings" />
                  <span>Password Settings</span>
                </button>
                <button
                  type="button"
                  className="sidebar-flyout-item"
                  onClick={() => {
                    setOpenFlyout('');
                    onSignOut();
                  }}
                >
                  <Icon name="logout" />
                  <span>Logout</span>
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="sidebar-user-row">
            <div className="sidebar-user-info">
              {user?.picture ? (
                <img
                  className="sidebar-avatar"
                  src={user.picture}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="sidebar-avatar">{initials}</span>
              )}
              <div className="sidebar-user-text">
                <div className="sidebar-user-name">{user?.name}</div>
                <div className="sidebar-user-role">{user?.role}</div>
              </div>
            </div>
            <button
              type="button"
              className="sidebar-logout-btn"
              onClick={onSignOut}
              aria-label="Logout"
              title="Logout"
            >
              <Icon name="logout" />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
