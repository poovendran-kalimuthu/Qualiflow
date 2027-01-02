import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Bot,
  CheckSquare,
  ChevronDown,
  ChevronsUpDown,
  ClipboardList,
  Cloud,
  Cpu,
  Database,
  DatabaseBackup,
  Download,
  Factory,
  FileBarChart2,
  FileCheck2,
  FileX2,
  GitBranch,
  KeyRound,
  LayoutGrid,
  LifeBuoy,
  LogOut,
  Megaphone,
  MoreHorizontal,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import ikinLogo from '../assets/ikin-logo.png';
import ikinNavbarLogo from '../assets/ikin-navbar-logo.png';

function BrandMark() {
  return <img src={ikinLogo} alt="ikin" className="sidebar-brand-logo" />;
}

export default function Sidebar({
  user,
  loading = false,
  activeSection,
  onSelectSection,
  onOpenPassword,
  onSignOut,
  tasksCount = 0,
  highlightPendingTasks = false,
  ncrReviewCount = 0,
  drnCount = 0,
  iirCount = 0,
  firCount = 0,
  virCount = 0,
  grnCount = 0,
  dispatchCount = 0,
  isComplaintsOnly = false,
  dirPendingCount = 0,
  approvalsCount = 0,
  announcementsCount = 0,
  supportCount = 0,
  complaintsCount = 0,
  canOpenApprovals,
  pwa = null,
  onInstallApp,
  mobileOpen = false,
  onCloseMobile,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [registersExpanded, setRegistersExpanded] = useState(true);
  const [usersExpanded, setUsersExpanded] = useState(true);
  const [openFlyout, setOpenFlyout] = useState('');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [navSearch, setNavSearch] = useState('');

  const searchInputRef = useRef(null);
  const sidebarRef = useRef(null);

  const canManageUsers = Boolean(user?.permissions?.users?.view);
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
  const canApprove = Boolean(
    user?.permissions?.approvals?.approve ??
    ['QC Manager', 'Administration'].includes(user?.role)
  );
  const showApprovalsLink =
    isQcEngineerLimited ||
    isVendorEngineerLimited ||
    (canOpenApprovals !== undefined ? canOpenApprovals : canApprove);

  const registerItems = useMemo(() => {
    if (isInspectorLimited) {
      return [
        { id: 'iirs', label: 'IIR Register', count: iirCount, icon: FileCheck2 },
        { id: 'firs', label: 'FIR Register', count: firCount, icon: Cpu },
        {
          id: 'dirs',
          label: 'DIR Register',
          count: dirPendingCount,
          alert: dirPendingCount > 0,
          icon: ClipboardList,
        },
      ];
    }
    if (isQcEngineerLimited) {
      return [
        { id: 'iirs', label: 'IIR Register', count: iirCount, icon: FileCheck2 },
        { id: 'firs', label: 'FIR Register', count: firCount, icon: Cpu },
        { id: 'grns', label: 'GRN / Order Register', count: grnCount, icon: PackageCheck },
        { id: 'ncrs', label: 'NCR Register', count: ncrReviewCount, alert: true, icon: AlertTriangle },
        { id: 'drns', label: 'DRN Register', count: drnCount, icon: FileX2 },
        {
          id: 'dirs',
          label: 'DIR Register',
          count: dirPendingCount,
          alert: dirPendingCount > 0,
          icon: ClipboardList,
        },
      ];
    }
    if (isVendorEngineerLimited) {
      return [
        { id: 'virs', label: 'VIR Register', count: virCount, icon: Factory },
        { id: 'dispatches', label: 'Dispatch Register', count: dispatchCount, icon: PackageCheck },
        {
          id: 'dirs',
          label: 'DIR Register',
          count: dirPendingCount,
          alert: dirPendingCount > 0,
          icon: ClipboardList,
        },
      ];
    }
    return [
      { id: 'iirs', label: 'IIR Register', count: iirCount, icon: FileCheck2 },
      { id: 'firs', label: 'FIR Register', count: firCount, icon: Cpu },
      { id: 'virs', label: 'VIR Register', count: virCount, icon: Factory },
      { id: 'grns', label: 'GRN / Order Register', count: grnCount, icon: PackageCheck },
      { id: 'dispatches', label: 'Dispatch Register', count: dispatchCount, icon: PackageCheck },
      { id: 'ncrs', label: 'NCR Register', count: ncrReviewCount, alert: true, icon: AlertTriangle },
      { id: 'drns', label: 'DRN Register', count: drnCount, icon: FileX2 },
      {
        id: 'dirs',
        label: 'DIR Register',
        count: dirPendingCount,
        alert: dirPendingCount > 0,
        icon: ClipboardList,
      },
      ...(canManageMasters
        ? [{ id: 'masters', label: 'Masters', icon: Database }]
        : []),
    ];
  }, [
    isInspectorLimited,
    isQcEngineerLimited,
    isVendorEngineerLimited,
    iirCount,
    firCount,
    virCount,
    grnCount,
    dispatchCount,
    ncrReviewCount,
    drnCount,
    dirPendingCount,
    canManageMasters,
  ]);

  const canManageRbac = Boolean(
    isAdministration || user?.permissions?.rbac?.view || user?.permissions?.rbac?.manage
  );
  const canManageMcp = Boolean(isAdministration || user?.permissions?.mcp?.manage);
  const canFlushDb = Boolean(isAdministration || user?.permissions?.admin?.flush);
  const canOpenAutomation = Boolean(
    canManageAutomation || user?.permissions?.automation?.manage
  );

  const userSubItems = useMemo(() => {
    const items = [];
    if (canManageUsers) {
      items.push({ id: 'users', label: 'User Management', icon: Users });
    }
    if (canManageRbac) {
      items.push({ id: 'rbac', label: 'Role Permissions', icon: Shield });
    }
    if (canOpenAutomation) {
      items.push({ id: 'automation', label: 'Automation Center', icon: Cloud });
    }
    if (canManageMcp) {
      items.push({ id: 'ai-integrations', label: 'AI Integrations', icon: Bot });
    }
    if (isAdministration) {
      items.push({ id: 'db-backup', label: 'Backup & Restore', icon: DatabaseBackup });
    }
    if (canFlushDb) {
      items.push({ id: 'db-flush', label: 'Database Flush', icon: Database });
    }
    return items;
  }, [canManageUsers, canManageRbac, canOpenAutomation, canManageMcp, isAdministration, canFlushDb]);

  const query = navSearch.trim().toLowerCase();

  const filteredRegisterItems = useMemo(
    () =>
      query
        ? registerItems.filter((item) => item.label.toLowerCase().includes(query))
        : registerItems,
    [registerItems, query]
  );

  const filteredUserItems = useMemo(
    () =>
      query
        ? userSubItems.filter((item) => item.label.toLowerCase().includes(query))
        : userSubItems,
    [userSubItems, query]
  );

  const matchesTerm = (label) => !query || label.toLowerCase().includes(query);

  // Map detail/review sub-routes to their parent sidebar item for active highlighting
  const effectiveActiveSection =
    activeSection === 'task-iir'
      ? 'tasks'
      : activeSection === 'ncr-review'
        ? 'ncrs'
        : activeSection === 'drn-review'
          ? 'drns'
          : activeSection === 'complaint-register' || activeSection === 'complaint-detail'
            ? 'complaints'
            : activeSection;

  const isRegisterSection = registerItems.some((item) => item.id === effectiveActiveSection);
  const registersAttentionCount = ncrReviewCount + dirPendingCount;

  const initials = (user?.name || 'Q')
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  useEffect(() => {
    function handleKeyDown(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (collapsed) {
          setCollapsed(false);
          setTimeout(() => searchInputRef.current?.focus(), 140);
        } else {
          searchInputRef.current?.focus();
        }
      } else if (e.key === 'Escape') {
        setOpenFlyout('');
        setProfileMenuOpen(false);
      }
    }
    function handleOutside(e) {
      if (sidebarRef.current && !sidebarRef.current.contains(e.target)) {
        setProfileMenuOpen(false);
        setOpenFlyout('');
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleOutside);
    };
  }, [collapsed]);

  function handleNavClick(id) {
    setOpenFlyout('');
    setProfileMenuOpen(false);
    onSelectSection(id);
    onCloseMobile?.();
  }

  function handleCollapsedSearchClick() {
    setCollapsed(false);
    setOpenFlyout('');
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 180);
  }

  return (
    <aside
      ref={sidebarRef}
      className={`sidebar ${collapsed ? 'is-collapsed' : 'is-expanded'} ${mobileOpen ? 'is-mobile-open' : ''}`}
      aria-label="Primary navigation"
    >
      {/* Top Full-Width Brand Logo + Collapse Toggle */}
      <div className="sidebar-brand-row">
        {collapsed ? (
          <button
            type="button"
            className="sidebar-brand-btn"
            onClick={() => handleNavClick('dashboard')}
            title="IKIN - QMS"
          >
            <span className="sidebar-logo-wrap">
              <BrandMark />
            </span>
          </button>
        ) : (
          <button
            type="button"
            className="sidebar-full-brand-btn"
            onClick={() => handleNavClick('dashboard')}
            title="IKIN - QMS"
          >
            <img src={ikinNavbarLogo} alt="IKIN QMS" className="sidebar-full-logo" />
          </button>
        )}

        <button
          type="button"
          className="sidebar-toggle-btn"
          onClick={() => {
            setCollapsed((prev) => !prev);
            setOpenFlyout('');
          }}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? (
            <span className="qms-morph-icon is-morphed">
              <PanelLeftOpen size={15} strokeWidth={1.8} />
            </span>
          ) : (
            <span className="qms-morph-icon">
              <PanelLeftClose size={15} strokeWidth={1.8} />
            </span>
          )}
        </button>
      </div>

      {/* Scrollable Navigation Sections */}
      <nav className="sidebar-nav" aria-label="QMS sections">
        {!isComplaintsOnly && (
          <>
            <div className="sidebar-group">
              {matchesTerm('Dashboard') && (
                <button
                  type="button"
                  className={`sidebar-item ${activeSection === 'dashboard' ? 'active' : ''}`}
                  onClick={() => handleNavClick('dashboard')}
                  data-tooltip={collapsed ? 'Dashboard' : undefined}
                >
                  <span className="sidebar-item-icon">
                    <LayoutGrid size={16} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                  {!collapsed && <span className="sidebar-item-label">Dashboard</span>}
                </button>
              )}

              {matchesTerm('Task Manager') && (
                <button
                  type="button"
                  className={`sidebar-item ${effectiveActiveSection === 'tasks' ? 'active' : ''} ${highlightPendingTasks ? 'is-pending-highlight' : ''
                    }`.trim()}
                  onClick={() => handleNavClick('tasks')}
                  data-tooltip={
                    collapsed
                      ? tasksCount > 0
                        ? `Task Manager (${tasksCount} pending assigned)`
                        : 'Task Manager'
                      : undefined
                  }
                >
                  <span className="sidebar-item-icon">
                    <CheckSquare size={16} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                  {!collapsed && (
                    <>
                      <span className="sidebar-item-label">Task Manager</span>
                      {loading && tasksCount === 0 ? (
                        <span className="skeleton-block skeleton-count" aria-hidden="true" />
                      ) : (
                        tasksCount > 0 && (
                          <span
                            className={`sidebar-item-count ${highlightPendingTasks ? 'is-alert' : ''}`}
                          >
                            {tasksCount}
                          </span>
                        )
                      )}
                    </>
                  )}
                </button>
              )}

              {!isInspectorLimited && showApprovalsLink && matchesTerm('Approvals') && (
                <button
                  type="button"
                  className={`sidebar-item ${activeSection === 'approvals' ? 'active' : ''}`}
                  onClick={() => handleNavClick('approvals')}
                  data-tooltip={
                    collapsed
                      ? approvalsCount > 0
                        ? `Approvals (${approvalsCount})`
                        : 'Approvals'
                      : undefined
                  }
                >
                  <span className="sidebar-item-icon">
                    <ShieldCheck size={16} strokeWidth={1.85} aria-hidden="true" />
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

              {!isInspectorLimited && (canApprove || isQcEngineerLimited || isVendorEngineerLimited) && matchesTerm('Traceability') && (
                <button
                  type="button"
                  className={`sidebar-item ${activeSection === 'traceability' ? 'active' : ''}`}
                  onClick={() => handleNavClick('traceability')}
                  data-tooltip={collapsed ? 'Traceability' : undefined}
                >
                  <span className="sidebar-item-icon">
                    <GitBranch size={16} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                  {!collapsed && <span className="sidebar-item-label">Traceability</span>}
                </button>
              )}

              {!isInspectorLimited && matchesTerm('Reports') && (
                <button
                  type="button"
                  className={`sidebar-item ${activeSection === 'reports' ? 'active' : ''}`}
                  onClick={() => handleNavClick('reports')}
                  data-tooltip={collapsed ? 'Reports' : undefined}
                >
                  <span className="sidebar-item-icon">
                    <FileBarChart2 size={16} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                  {!collapsed && <span className="sidebar-item-label">Reports</span>}
                </button>
              )}
            </div>

            {/* Section Divider */}
            {collapsed ? (
              <div className="sidebar-dot-sep" aria-hidden="true">
                <MoreHorizontal size={14} strokeWidth={2} />
              </div>
            ) : (
              <hr className="sidebar-divider" />
            )}

            {/* Collapsible Registers Accordion / Flyout */}
            {(filteredRegisterItems.length > 0 || !query) && (
              <div
                className="sidebar-group sidebar-submenu-wrap"
                onMouseLeave={() => {
                  if (collapsed && openFlyout === 'registers') setOpenFlyout('');
                }}
              >
                {collapsed ? (
                  <>
                    <button
                      type="button"
                      className={`sidebar-item ${isRegisterSection ? 'active' : ''}`}
                      onClick={() =>
                        setOpenFlyout((prev) => (prev === 'registers' ? '' : 'registers'))
                      }
                      onMouseEnter={() => setOpenFlyout('registers')}
                      aria-expanded={openFlyout === 'registers'}
                      data-tooltip={openFlyout === 'registers' ? undefined : 'Registers'}
                    >
                      <span className="sidebar-item-icon">
                        <FileCheck2 size={16} strokeWidth={1.85} aria-hidden="true" />
                      </span>
                    </button>

                    {openFlyout === 'registers' && (
                      <div className="sidebar-flyout" role="menu" aria-label="Registers menu">
                        <div className="sidebar-flyout-heading">Registers</div>
                        {registerItems.map((item) => {
                          const ItemIcon = item.icon;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className={`sidebar-flyout-item ${effectiveActiveSection === item.id ? 'active' : ''
                                }`}
                              onClick={() => handleNavClick(item.id)}
                            >
                              <ItemIcon size={14} strokeWidth={1.8} aria-hidden="true" />
                              <span style={{ flex: 1, textAlign: 'left' }}>{item.label}</span>
                              {item.count > 0 && (
                                <span
                                  className={`sidebar-item-count ${item.alert ? 'is-alert' : ''}`}
                                >
                                  {item.count}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className={`sidebar-section-trigger ${registersExpanded || query ? 'is-open' : ''}`}
                      onClick={() => setRegistersExpanded((prev) => !prev)}
                      aria-expanded={registersExpanded || Boolean(query)}
                    >
                      <ChevronDown size={13} strokeWidth={2.2} className="sidebar-section-chev" aria-hidden="true" />
                      <span className="sidebar-section-title">Registers</span>
                      {registersAttentionCount > 0 && (
                        <span className="sidebar-item-count is-alert">{registersAttentionCount}</span>
                      )}
                      <span className="sidebar-section-box" aria-hidden="true">
                        <Plus size={11} strokeWidth={2.2} />
                      </span>
                    </button>

                    <div
                      className={`sidebar-accordion ${registersExpanded || query ? 'is-expanded' : ''
                        }`}
                    >
                      <div className="sidebar-accordion-inner">
                        <div className="sidebar-sublist">
                          {filteredRegisterItems.map((item) => {
                            const ItemIcon = item.icon;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                className={`sidebar-subitem ${effectiveActiveSection === item.id ? 'active' : ''
                                  }`}
                                onClick={() => handleNavClick(item.id)}
                              >
                                <span className="sidebar-subicon">
                                  <ItemIcon size={14} strokeWidth={1.8} aria-hidden="true" />
                                </span>
                                <span className="sidebar-item-label">{item.label}</span>
                                {item.count > 0 && (
                                  <span
                                    className={`sidebar-item-count ${item.alert ? 'is-alert' : ''}`}
                                  >
                                    {item.count}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}

        {/* Field Failure & Complaints Module (between Registers and Users) */}
        {!isInspectorLimited && !isQcEngineerLimited && !isVendorEngineerLimited && matchesTerm('Field Complaints') && (
          <>
            {collapsed ? (
              <div className="sidebar-dot-sep" aria-hidden="true">
                <MoreHorizontal size={14} strokeWidth={2} />
              </div>
            ) : (
              <hr className="sidebar-divider" />
            )}

            <div className="sidebar-group">
              <button
                type="button"
                className={`sidebar-item ${effectiveActiveSection === 'complaints' ? 'active' : ''}`}
                onClick={() => handleNavClick('complaints')}
                data-tooltip={
                  collapsed
                    ? complaintsCount > 0
                      ? `Field Complaints (${complaintsCount})`
                      : 'Field Complaints'
                    : undefined
                }
              >
                <span className="sidebar-item-icon">
                  <AlertOctagon size={16} strokeWidth={1.85} aria-hidden="true" />
                </span>
                {!collapsed && (
                  <>
                    <span className="sidebar-item-label">Field Complaints</span>
                    {complaintsCount > 0 && (
                      <span className="sidebar-item-count is-alert">{complaintsCount}</span>
                    )}
                  </>
                )}
              </button>
            </div>
          </>
        )}

        {/* Collapsible Users / Admin Accordion / Flyout */}
        {(canManageUsers || canManageAutomation) && (filteredUserItems.length > 0 || !query) && (
          <>
            {collapsed ? (
              <div className="sidebar-dot-sep" aria-hidden="true">
                <MoreHorizontal size={14} strokeWidth={2} />
              </div>
            ) : (
              <hr className="sidebar-divider" />
            )}

            <div
              className="sidebar-group sidebar-submenu-wrap"
              onMouseLeave={() => {
                if (collapsed && openFlyout === 'users') setOpenFlyout('');
              }}
            >
              {collapsed ? (
                <>
                  <button
                    type="button"
                    className={`sidebar-item ${activeSection === 'users' ||
                      activeSection === 'rbac' ||
                      activeSection === 'automation' ||
                      activeSection === 'ai-integrations' ||
                      activeSection === 'db-backup' ||
                      activeSection === 'db-flush'
                      ? 'active'
                      : ''
                      }`}
                    onClick={() =>
                      setOpenFlyout((prev) => (prev === 'users' ? '' : 'users'))
                    }
                    onMouseEnter={() => setOpenFlyout('users')}
                    aria-expanded={openFlyout === 'users'}
                    data-tooltip={openFlyout === 'users' ? undefined : 'Users'}
                  >
                    <span className="sidebar-item-icon">
                      <Users size={16} strokeWidth={1.85} aria-hidden="true" />
                    </span>
                  </button>

                  {openFlyout === 'users' && (
                    <div className="sidebar-flyout" role="menu" aria-label="Users menu">
                      <div className="sidebar-flyout-heading">Users &amp; Access</div>
                      {userSubItems.map((item) => {
                        const ItemIcon = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className={`sidebar-flyout-item ${activeSection === item.id ? 'active' : ''
                              }`}
                            onClick={() => handleNavClick(item.id)}
                          >
                            <ItemIcon size={14} strokeWidth={1.8} aria-hidden="true" />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={`sidebar-section-trigger ${usersExpanded || query ? 'is-open' : ''}`}
                    onClick={() => setUsersExpanded((prev) => !prev)}
                    aria-expanded={usersExpanded || Boolean(query)}
                  >
                    <ChevronDown size={13} strokeWidth={2.2} className="sidebar-section-chev" aria-hidden="true" />
                    <span className="sidebar-section-title">Users</span>
                    <span className="sidebar-section-box" aria-hidden="true">
                      <Plus size={11} strokeWidth={2.2} />
                    </span>
                  </button>

                  <div
                    className={`sidebar-accordion ${usersExpanded || query ? 'is-expanded' : ''
                      }`}
                  >
                    <div className="sidebar-accordion-inner">
                      <div className="sidebar-sublist">
                        {filteredUserItems.map((item) => {
                          const ItemIcon = item.icon;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className={`sidebar-subitem ${activeSection === item.id ? 'active' : ''
                                }`}
                              onClick={() => handleNavClick(item.id)}
                            >
                              <span className="sidebar-subicon">
                                <ItemIcon size={14} strokeWidth={1.8} aria-hidden="true" />
                              </span>
                              <span className="sidebar-item-label">{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </>
        )}

        {/* Quick Account / Settings Items */}
        {!isComplaintsOnly && (
          <>
            {collapsed && (
              <div className="sidebar-dot-sep" aria-hidden="true">
                <MoreHorizontal size={14} strokeWidth={2} />
              </div>
            )}
            {!collapsed && <hr className="sidebar-divider" />}

            <div className="sidebar-group">
              {matchesTerm('Announcements') && (
                <button
                  type="button"
                  className={`sidebar-item ${activeSection === 'announcements' ? 'active' : ''}`}
                  onClick={() => handleNavClick('announcements')}
                  data-tooltip={
                    collapsed
                      ? announcementsCount > 0
                        ? `Announcements (${announcementsCount})`
                        : 'Announcements'
                      : undefined
                  }
                >
                  <span className="sidebar-item-icon">
                    <Megaphone size={16} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                  {!collapsed && (
                    <>
                      <span className="sidebar-item-label">Announcements</span>
                      {announcementsCount > 0 && (
                        <span className="sidebar-item-count is-alert">{announcementsCount}</span>
                      )}
                    </>
                  )}
                </button>
              )}

              {matchesTerm('Support') && (
                <button
                  type="button"
                  className={`sidebar-item ${activeSection === 'support' ? 'active' : ''}`}
                  onClick={() => handleNavClick('support')}
                  data-tooltip={
                    collapsed
                      ? supportCount > 0
                        ? `Support (${supportCount})`
                        : 'Support'
                      : undefined
                  }
                >
                  <span className="sidebar-item-icon">
                    <LifeBuoy size={16} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                  {!collapsed && (
                    <>
                      <span className="sidebar-item-label">Support</span>
                      {supportCount > 0 && (
                        <span className="sidebar-item-count is-alert">{supportCount}</span>
                      )}
                    </>
                  )}
                </button>
              )}

              {matchesTerm('My Account') && (
                <button
                  type="button"
                  className={`sidebar-item ${activeSection === 'profile' ? 'active' : ''}`}
                  onClick={() => handleNavClick('profile')}
                  data-tooltip={collapsed ? 'My Account' : undefined}
                >
                  <span className="sidebar-item-icon">
                    <User size={16} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                  {!collapsed && <span className="sidebar-item-label">My Account</span>}
                </button>
              )}

              {matchesTerm('Password Settings') && (
                <button
                  type="button"
                  className="sidebar-item"
                  onClick={() => {
                    setOpenFlyout('');
                    setProfileMenuOpen(false);
                    onOpenPassword();
                    onCloseMobile?.();
                  }}
                  data-tooltip={collapsed ? 'Password Settings' : undefined}
                >
                  <span className="sidebar-item-icon">
                    <KeyRound size={16} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                  {!collapsed && <span className="sidebar-item-label">Password Settings</span>}
                </button>
              )}

              {!pwa?.isStandalone && onInstallApp && (
                <button
                  type="button"
                  className={`sidebar-item ${pwa?.canPromptInstall ? 'sidebar-install-item' : ''}`}
                  onClick={() => {
                    setOpenFlyout('');
                    setProfileMenuOpen(false);
                    onCloseMobile?.();
                    onInstallApp();
                  }}
                  data-tooltip={collapsed ? 'Install App' : undefined}
                >
                  <span className="sidebar-item-icon">
                    <Download size={16} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                  {!collapsed && <span className="sidebar-item-label">Install App</span>}
                </button>
              )}
            </div>
          </>
        )}
      </nav>

      {/* Bottom User & Direct Logout */}
      <div className="sidebar-footer">
        {collapsed ? (
          <button
            type="button"
            className="sidebar-item"
            style={{ color: '#dc2626', justifyContent: 'center' }}
            onClick={onSignOut}
            aria-label="Logout"
            data-tooltip="Logout"
          >
            <span className="sidebar-item-icon">
              <LogOut size={16} strokeWidth={1.85} aria-hidden="true" />
            </span>
          </button>
        ) : (
          <div className="sidebar-user-wrap">
            <div className="sidebar-user-row">
              <button
                type="button"
                className="sidebar-user-trigger"
                onClick={() => handleNavClick('profile')}
                title="Open My Account"
              >
                <span className="sidebar-avatar-wrap">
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
                  <span className="sidebar-presence-dot" aria-hidden="true" />
                </span>
                <div className="sidebar-user-text">
                  <div className="sidebar-user-name">{user?.name}</div>
                  <div className="sidebar-user-role">{user?.role}</div>
                </div>
              </button>

              <button
                type="button"
                className="sidebar-logout-btn"
                onClick={onSignOut}
                aria-label="Logout"
                title="Logout"
              >
                <LogOut size={15} strokeWidth={1.85} />
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
