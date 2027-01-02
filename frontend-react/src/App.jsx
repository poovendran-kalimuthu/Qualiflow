import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getEventsStreamUrl, getStoredToken, qmsApi, setStoredToken } from './api/client.js';
import { buildAppUrl, getPageTitle, parseAppRoute } from './utils/router.js';
import { canApproveSubmittedIir, isTaskAssigned, isTaskAssignee } from './utils/taskAccess.js';
import {
  getTaskReleaseMeta,
  isOrderOrGrnRegisterTask,
} from './utils/releaseLabelHelpers.js';
import { subscribeToast } from './utils/toastBus.js';
import { confirmAction } from './utils/confirmBus.js';
import { clearAllDrafts } from './utils/draftStorage.js';
import {
  applyPwaUpdate,
  checkForPwaUpdate,
  notifyPwaAuthReset,
  promptPwaInstall,
  usePwaState,
} from './utils/pwaManager.js';
import PwaInstallModal from './components/PwaInstallModal.jsx';
import {
  GC_TIMES,
  STALE_TIMES,
  getUserCacheScope,
  invalidateBySseScope,
  prefetchSectionQueries,
  qmsQueryKey,
} from './query/queryClient.js';
import { recordCacheEvent, setPerfCurrentRoute } from './utils/perfMonitor.js';
import LoginScreen from './components/LoginScreen.jsx';
import LoginWorkspaceLoader from './components/LoginWorkspaceLoader.jsx';
import PasswordModal from './components/PasswordModal.jsx';
import ConfirmModal from './components/ConfirmModal.jsx';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import ToastStack from './components/ToastStack.jsx';
import PdfPreviewModal from './components/PdfPreviewModal.jsx';
import WorkspaceShell from './components/WorkspaceShell.jsx';
import NotFoundPage from './components/NotFoundPage.jsx';
import UnauthorizedPage from './components/UnauthorizedPage.jsx';
import AnnouncementBlockingModal from './components/AnnouncementBlockingModal.jsx';
import {
  ProfileSkeletonCards,
  SyncStatusBadge,
  TasksSkeletonGrid,
} from './components/SkeletonLoaders.jsx';

const DashboardPanel = lazy(() => import('./components/DashboardPanel.jsx'));
const TasksPanel = lazy(() => import('./components/TasksPanel.jsx'));
const TaskIirPage = lazy(() => import('./components/TaskIirPage.jsx'));
const ApprovalsPanel = lazy(() => import('./components/ApprovalsPanel.jsx'));
const TraceabilityPanel = lazy(() => import('./components/TraceabilityPanel.jsx'));
const ReportsPanel = lazy(() => import('./components/ReportsPanel.jsx'));
const NcrPanel = lazy(() => import('./components/NcrPanel.jsx'));
const DrnPanel = lazy(() => import('./components/DrnPanel.jsx'));
const NcrReviewPage = lazy(() => import('./components/NcrReviewPage.jsx'));
const IirRegisterPanel = lazy(() => import('./components/IirRegisterPanel.jsx'));
const GrnRegisterPanel = lazy(() => import('./components/GrnRegisterPanel.jsx'));
const DispatchRegisterPanel = lazy(() => import('./components/DispatchRegisterPanel.jsx'));
const DirPanel = lazy(() => import('./components/DirPanel.jsx'));
const SupportPanel = lazy(() => import('./components/SupportPanel.jsx'));
const ComplaintsPanel = lazy(() => import('./components/ComplaintsPanel.jsx'));
const ComplaintRegisterPage = lazy(() => import('./components/ComplaintRegisterPage.jsx'));
const ComplaintDetailPage = lazy(() => import('./components/ComplaintDetailPage.jsx'));
const AnnouncementsPanel = lazy(() => import('./components/AnnouncementsPanel.jsx'));
const UsersPanel = lazy(() => import('./components/UsersPanel.jsx'));
const RbacMatrixPanel = lazy(() => import('./components/RbacMatrixPanel.jsx'));
const BackupRestorePanel = lazy(() => import('./components/BackupRestorePanel.jsx'));
const AdminFlushPanel = lazy(() => import('./components/AdminFlushPanel.jsx'));
const AiIntegrationsPanel = lazy(() => import('./components/AiIntegrationsPanel.jsx'));
const AutomationCenterPanel = lazy(() => import('./components/AutomationCenterPanel.jsx'));
const MastersPanel = lazy(() => import('./components/MastersPanel.jsx'));

export default function App() {
  const initialRoute = useRef(parseAppRoute());
  const intendedRouteRef = useRef(
    initialRoute.current.section !== 'login' && initialRoute.current.section !== 'default'
      ? initialRoute.current
      : null
  );

  const [user, setUser] = useState(null);
  const [authConfig, setAuthConfig] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [loginFlow, setLoginFlow] = useState(null);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [confirmState, setConfirmState] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [activeSection, setActiveSection] = useState(
    initialRoute.current.section === 'default' || initialRoute.current.section === 'login'
      ? 'dashboard'
      : initialRoute.current.section
  );
  const [selectedTaskCategory, setSelectedTaskCategory] = useState(
    initialRoute.current.taskCategory
  );
  const [selectedTaskId, setSelectedTaskId] = useState(initialRoute.current.taskId || '');
  const [selectedNcrId, setSelectedNcrId] = useState(initialRoute.current.ncrId || '');
  const [selectedComplaintId, setSelectedComplaintId] = useState(
    initialRoute.current.complaintId || ''
  );
  const [userFilterRole, setUserFilterRole] = useState(initialRoute.current.userRole);
  const [userPage, setUserPage] = useState(initialRoute.current.userPage);

  const [health, setHealth] = useState({ status: 'checking', database: 'unknown' });
  const [error, setError] = useState('');
  const [toasts, setToasts] = useState([]);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [showPwaModal, setShowPwaModal] = useState(false);
  const pwa = usePwaState();
  const queryClient = useQueryClient();
  const timersRef = useRef(new Map());
  const lastToastRef = useRef({ key: '', at: 0 });
  const lastSyncAtRef = useRef(0);
  const lastMutationAtRef = useRef(0);
  const silentSyncInFlightRef = useRef(false);
  const silentSyncTimerRef = useRef(null);
  const pendingWelcomeToastRef = useRef(null);
  const wasOfflineRef = useRef(false);
  const prevUserIdRef = useRef('');
  const appFrameRef = useRef(null);

  const userId = user?.id || '';
  const userCacheScope = getUserCacheScope(user);
  const isAdministration = user?.role === 'Administration';
  const canViewUsers = Boolean(isAdministration || user?.permissions?.users?.view);
  const canManageUsers = Boolean(isAdministration || user?.permissions?.users?.manage);
  const isInspectorLimited = user?.role === 'QC Inspector';
  const isQcEngineerLimited = user?.role === 'QC Engineer';
  const isVendorEngineerLimited = user?.role === 'QC Engineer Vendor Line';
  const canManageAutomation = ['Administration', 'QC Manager'].includes(user?.role);
  const canManageRbac = Boolean(
    isAdministration || user?.permissions?.rbac?.manage || user?.permissions?.rbac?.view
  );
  const canCreateTasks = Boolean(user?.permissions?.tasks?.create);
  const isComplaintsOnly =
    ['Customer Support Manager (CSM)', 'Current Product Support Manager (CPSM)'].includes(
      user?.role
    ) || user?.permissions?.tasks?.view === false;
  const canViewTasks = Boolean(user?.permissions?.tasks?.view ?? !isComplaintsOnly);

  const dismissToast = useCallback((id) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    ({ type = 'success', title, message = '', duration = 4000 }) => {
      const key = `${type}|${String(message || title || '').trim()}`;
      const now = Date.now();
      if (key && key === lastToastRef.current.key && now - lastToastRef.current.at < 450) {
        return;
      }
      lastToastRef.current = { key, at: now };
      const resolvedDuration = duration ?? (type === 'error' ? 5000 : 4000);
      const id = `${now}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, message }]);
      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, resolvedDuration);
      timersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => subscribeToast(pushToast), [pushToast]);

  const isSectionAllowedForUser = useCallback((section, targetUser) => {
    if (!targetUser) return false;
    if (['not-found', 'unauthorized'].includes(section)) return true;

    const perms = targetUser?.permissions || {};
    const isAdminRole = targetUser?.role === 'Administration';
    const complaintsOnly =
      ['Customer Support Manager (CSM)', 'Current Product Support Manager (CPSM)'].includes(
        targetUser?.role
      ) || perms?.tasks?.view === false;

    if (complaintsOnly) {
      return ['complaints', 'complaint-register', 'complaint-detail'].includes(section);
    }
    if (targetUser?.role === 'QC Inspector') {
      return [
        'dashboard',
        'tasks',
        'task-iir',
        'iirs',
        'firs',
        'dirs',
        'profile',
        'announcements',
        'support',
      ].includes(section);
    }
    if (targetUser?.role === 'QC Engineer') {
      return [
        'dashboard',
        'tasks',
        'task-iir',
        'approvals',
        'traceability',
        'reports',
        'iirs',
        'firs',
        'grns',
        'ncrs',
        'ncr-review',
        'drns',
        'drn-review',
        'dirs',
        'profile',
        'announcements',
        'support',
      ].includes(section);
    }
    if (targetUser?.role === 'QC Engineer Vendor Line') {
      return [
        'dashboard',
        'tasks',
        'task-iir',
        'approvals',
        'traceability',
        'reports',
        'virs',
        'dispatches',
        'dirs',
        'profile',
        'announcements',
        'support',
      ].includes(section);
    }

    const canViewUsersRole = Boolean(isAdminRole || perms?.users?.view);
    const canRbacRole = Boolean(
      isAdminRole || perms?.rbac?.manage || perms?.rbac?.view
    );
    const canApproveRole = Boolean(
      perms?.approvals?.approve ?? ['QC Manager', 'Administration'].includes(targetUser?.role)
    );
    const canTraceRole = Boolean(perms?.traceability?.view ?? canApproveRole);

    if (section === 'users' && !canViewUsersRole) return false;
    if (
      section === 'rbac' &&
      !isAdminRole &&
      !perms?.rbac?.view &&
      !perms?.rbac?.manage &&
      !canRbacRole
    ) {
      return false;
    }
    if (section === 'db-backup' && !isAdminRole) {
      return false;
    }
    if (section === 'db-flush' && !isAdminRole && !perms?.admin?.flush) {
      return false;
    }
    if (section === 'ai-integrations' && !isAdminRole && !perms?.mcp?.manage) {
      return false;
    }
    if (
      section === 'automation' &&
      !isAdminRole &&
      !perms?.automation?.manage &&
      targetUser?.role !== 'QC Manager'
    ) {
      return false;
    }
    if (section === 'traceability' && !canTraceRole) return false;

    return true;
  }, []);

  const resolveLandingRoute = useCallback(
    (authedUser) => {
      const intended = intendedRouteRef.current;
      intendedRouteRef.current = null;

      const complaintsOnlyRole =
        ['Customer Support Manager (CSM)', 'Current Product Support Manager (CPSM)'].includes(
          authedUser?.role
        ) || authedUser?.permissions?.tasks?.view === false;

      if (intended && intended.section !== 'login' && intended.section !== 'default') {
        const allowed = isSectionAllowedForUser(intended.section, authedUser);
        return {
          section: allowed ? intended.section : 'unauthorized',
          taskId: intended.taskId || '',
          ncrId: intended.ncrId || '',
          complaintId: intended.complaintId || '',
          taskCategory: intended.taskCategory || '',
          userRole: intended.userRole || '',
          userPage: intended.userPage || 1,
          query: intended.query || '',
        };
      }

      return {
        section: complaintsOnlyRole ? 'complaints' : 'dashboard',
        taskId: '',
        ncrId: '',
        complaintId: '',
        taskCategory: '',
        userRole: '',
        userPage: 1,
        query: '',
      };
    },
    [isSectionAllowedForUser]
  );

  const dbReady = health.database === 'connected';
  const keepPrev = (prev) => prev;

  // P0: User session & RBAC refresh
  const meQuery = useQuery({
    queryKey: qmsQueryKey(userCacheScope, 'me'),
    queryFn: ({ signal }) => qmsApi.getMe({ signal }),
    enabled: Boolean(userId) && dbReady,
    staleTime: STALE_TIMES.me,
    gcTime: GC_TIMES.reference,
  });

  useEffect(() => {
    const latestUser = meQuery.data?.data?.user;
    if (!latestUser) return;
    setUser((prev) => {
      if (!prev) return latestUser;
      if (
        prev.role === latestUser.role &&
        JSON.stringify(prev.permissions) === JSON.stringify(latestUser.permissions) &&
        prev.name === latestUser.name
      ) {
        return prev;
      }
      return latestUser;
    });
  }, [meQuery.data]);

  const rbacQuery = useQuery({
    queryKey: qmsQueryKey(userCacheScope, 'rbac'),
    queryFn: ({ signal }) => qmsApi.getRbac({ signal }),
    enabled: Boolean(userId) && dbReady && canManageRbac,
    staleTime: STALE_TIMES.rbac,
    gcTime: GC_TIMES.reference,
    placeholderData: keepPrev,
  });

  // P1: Critical operational data (Tasks & NCRs)
  const tasksQuery = useQuery({
    queryKey: qmsQueryKey(userCacheScope, 'tasks'),
    queryFn: ({ signal }) => qmsApi.listTasks({}, { signal }),
    enabled: Boolean(userId) && dbReady && canViewTasks,
    staleTime: STALE_TIMES.tasks,
    placeholderData: keepPrev,
  });

  const ncrsQuery = useQuery({
    queryKey: qmsQueryKey(userCacheScope, 'ncrs'),
    queryFn: ({ signal }) => qmsApi.listNcrs({ signal }),
    enabled: Boolean(userId) && dbReady && canViewTasks,
    staleTime: STALE_TIMES.ncrs,
    placeholderData: keepPrev,
  });

  // P2: Registers, Complaints & Announcements
  const dirsQuery = useQuery({
    queryKey: qmsQueryKey(userCacheScope, 'dirs'),
    queryFn: ({ signal }) => qmsApi.listDirs({ signal }),
    enabled: Boolean(userId) && dbReady && canViewTasks,
    staleTime: STALE_TIMES.dirs,
    placeholderData: keepPrev,
  });

  const complaintsQuery = useQuery({
    queryKey: qmsQueryKey(userCacheScope, 'complaints'),
    queryFn: ({ signal }) => qmsApi.listComplaints({ signal }),
    enabled: Boolean(userId) && dbReady,
    staleTime: STALE_TIMES.complaints,
    placeholderData: keepPrev,
  });

  const announcementsQuery = useQuery({
    queryKey: qmsQueryKey(userCacheScope, 'announcements'),
    queryFn: ({ signal }) => qmsApi.listAnnouncements({ signal }),
    enabled: Boolean(userId) && dbReady && canViewTasks,
    staleTime: STALE_TIMES.announcements,
    placeholderData: keepPrev,
  });

  // P3/P4: On-demand / secondary datasets
  const supportQuery = useQuery({
    queryKey: qmsQueryKey(userCacheScope, 'support'),
    queryFn: ({ signal }) => qmsApi.listSupportTickets({ signal }),
    enabled:
      Boolean(userId) &&
      dbReady &&
      canViewTasks &&
      (activeSection === 'support' || !tasksQuery.isLoading),
    staleTime: STALE_TIMES.support,
    placeholderData: keepPrev,
  });

  const complaintProductsQuery = useQuery({
    queryKey: qmsQueryKey(userCacheScope, 'complaintProducts'),
    queryFn: ({ signal }) => qmsApi.listComplaintProducts({ signal }),
    enabled:
      Boolean(userId) &&
      dbReady &&
      ['complaints', 'complaint-register', 'complaint-detail'].includes(activeSection),
    staleTime: STALE_TIMES.complaintProducts,
    gcTime: GC_TIMES.reference,
    placeholderData: keepPrev,
  });

  const usersQuery = useQuery({
    queryKey: qmsQueryKey(userCacheScope, 'users'),
    queryFn: ({ signal }) => qmsApi.listUsers({ signal }),
    enabled: Boolean(userId) && dbReady && canViewTasks && canViewUsers,
    staleTime: STALE_TIMES.users,
    gcTime: GC_TIMES.reference,
    placeholderData: keepPrev,
  });

  const assigneesQuery = useQuery({
    queryKey: qmsQueryKey(userCacheScope, 'assignees'),
    queryFn: ({ signal }) => qmsApi.listAssignees({ signal }),
    enabled: Boolean(userId) && dbReady && canViewTasks && !canViewUsers && canCreateTasks,
    staleTime: STALE_TIMES.assignees,
    gcTime: GC_TIMES.reference,
    placeholderData: keepPrev,
  });

  const masterReferencesQuery = useQuery({
    queryKey: qmsQueryKey(userCacheScope, 'masterReferences'),
    queryFn: ({ signal }) => qmsApi.listMasterReferences({ signal }),
    enabled:
      Boolean(userId) &&
      dbReady &&
      canViewTasks &&
      ['masters', 'tasks', 'task-iir'].includes(activeSection),
    staleTime: STALE_TIMES.masterReferences,
    gcTime: GC_TIMES.reference,
    placeholderData: keepPrev,
  });

  const tasks = tasksQuery.data?.data || [];
  const ncrs = ncrsQuery.data?.data || [];
  const dirs = dirsQuery.data?.data || [];
  const supportTickets = supportQuery.data?.data || [];
  const complaints = complaintsQuery.data?.data || [];
  const complaintProducts = complaintProductsQuery.data?.data || [];
  const announcements = announcementsQuery.data?.data || [];
  const users = usersQuery.data?.data || [];
  const assignees = assigneesQuery.data?.data || [];
  const rbacConfig = rbacQuery.data?.data || null;

  const [sectionTransitionSyncing, setSectionTransitionSyncing] = useState(false);
  const sectionSyncSeqRef = useRef(0);

  // Only show skeleton loaders on initial uncached fetch or active page-transition sync
  const loading = Boolean(
    userId &&
      (sectionTransitionSyncing ||
        (health.status === 'checking' && !dbReady) ||
        (canViewTasks
          ? tasksQuery.isLoading && !tasksQuery.data
          : complaintsQuery.isLoading && !complaintsQuery.data))
  );

  const triggerSectionTransitionSync = useCallback(
    async (section) => {
      if (!userId || !dbReady) return;
      const resourceMap = {
        dashboard: canViewTasks ? ['tasks', 'ncrs', 'dirs', 'complaints'] : ['complaints'],
        tasks: ['tasks'],
        approvals: ['tasks', 'ncrs', 'dirs'],
        traceability: ['tasks', 'ncrs'],
        reports: ['tasks', 'ncrs', 'dirs'],
        iirs: ['tasks'],
        firs: ['tasks'],
        virs: ['tasks'],
        grns: ['tasks'],
        dispatches: ['tasks'],
        ncrs: ['ncrs', 'tasks'],
        drns: ['ncrs', 'tasks'],
        dirs: ['dirs'],
        masters: ['masterReferences'],
        complaints: ['complaints'],
        users: ['users'],
        rbac: ['rbac'],
        announcements: ['announcements'],
        support: ['support'],
      };
      const resources = resourceMap[section];
      if (!resources || resources.length === 0) return;

      const seq = ++sectionSyncSeqRef.current;
      setSectionTransitionSyncing(true);
      try {
        await Promise.allSettled(
          resources.map((res) =>
            queryClient.refetchQueries({
              queryKey: qmsQueryKey(userCacheScope, res),
              type: 'active',
            })
          )
        );
      } finally {
        if (sectionSyncSeqRef.current === seq) {
          setSectionTransitionSyncing(false);
        }
      }
    },
    [userId, dbReady, canViewTasks, queryClient, userCacheScope]
  );

  useEffect(() => {
    setPerfCurrentRoute(activeSection);
    if (userId && dbReady) {
      prefetchSectionQueries(queryClient, userCacheScope, activeSection, {
        canViewTasks,
        canViewUsers,
      });
    }
  }, [activeSection, userId, dbReady, queryClient, userCacheScope, canViewTasks, canViewUsers]);

  const loadWorkspace = useCallback(
    async (showRefreshToast = false, { scope = 'workspace' } = {}) => {
      if (!userId) return;
      setError('');
      try {
        const healthRes = await qmsApi.getHealth();
        setHealth(healthRes);
        if (healthRes.database === 'connected') {
          invalidateBySseScope(queryClient, userCacheScope, scope);
          await queryClient.refetchQueries({
            queryKey: qmsQueryKey(userCacheScope, scope === 'workspace' ? 'tasks' : scope),
            type: 'active',
          });
        }
        lastSyncAtRef.current = Date.now();
        if (showRefreshToast) {
          pushToast({
            type: 'info',
            title: 'Workspace refreshed',
            message: `Database status: ${healthRes.database}.`,
          });
        }
      } catch (err) {
        if (err.status === 401) {
          setUser(null);
          return;
        }
        setError(err.message);
        if (!err.status || err.apiOffline) {
          setHealth({ status: 'offline', database: 'unreachable', dbError: err.message });
        } else if (err.status === 503) {
          setHealth({ status: 'degraded', database: 'disconnected', dbError: err.message });
        }
        if (showRefreshToast) {
          pushToast({
            type: 'error',
            title: 'Refresh failed',
            message: err.message,
          });
        }
      }
    },
    [userId, queryClient, userCacheScope, pushToast]
  );

  useEffect(() => {
    if (!userId || loading) return;
    if (health.status === 'checking' || health.database === 'connected') return;
    const retryTimer = setTimeout(() => {
      loadWorkspace(false, { scope: 'workspace' });
    }, 4000);
    return () => clearTimeout(retryTimer);
  }, [userId, loading, health.status, health.database, loadWorkspace]);

  const triggerSilentSync = useCallback(
    async (scope = 'workspace') => {
      if (!userId || silentSyncInFlightRef.current) return;
      silentSyncInFlightRef.current = true;
      try {
        invalidateBySseScope(queryClient, userCacheScope, scope);
        lastSyncAtRef.current = Date.now();
      } finally {
        silentSyncInFlightRef.current = false;
      }
    },
    [userId, queryClient, userCacheScope]
  );

  // Realtime SSE stream with targeted module invalidation + automatic reconnect
  useEffect(() => {
    if (!userId || health.database !== 'connected') {
      setRealtimeConnected(false);
      return undefined;
    }
    const streamUrl = getEventsStreamUrl();
    if (!streamUrl || typeof EventSource === 'undefined') {
      setRealtimeConnected(false);
      return undefined;
    }

    const es = new EventSource(streamUrl);
    const pendingScopes = new Set();
    const markConnected = () => setRealtimeConnected(true);
    const handleQmsUpdate = (event) => {
      if (Date.now() - lastMutationAtRef.current < 450) return;
      let parsed = null;
      let eventScope = 'workspace';
      try {
        parsed = event?.data ? JSON.parse(event.data) : null;
        if (parsed?.scope) eventScope = parsed.scope;
      } catch {
        // Fallback to workspace invalidation
      }
      if (eventScope === 'maintenance' && parsed?.data) {
        setHealth((prev) => ({
          ...prev,
          maintenanceMode: Boolean(parsed.data.enabled),
          maintenance: parsed.data,
        }));
        return;
      }
      if (['backup', 'restore', 'automation'].includes(eventScope)) {
        return;
      }
      pendingScopes.add(eventScope);
      if (silentSyncTimerRef.current) {
        clearTimeout(silentSyncTimerRef.current);
      }
      silentSyncTimerRef.current = setTimeout(() => {
        silentSyncTimerRef.current = null;
        const scopes = Array.from(pendingScopes);
        pendingScopes.clear();
        if (scopes.includes('workspace') || scopes.length === 0) {
          triggerSilentSync('workspace');
        } else {
          for (const sc of scopes) {
            triggerSilentSync(sc);
          }
        }
      }, 150);
    };

    es.addEventListener('open', markConnected);
    es.addEventListener('connected', markConnected);
    es.addEventListener('qms-update', handleQmsUpdate);
    es.onerror = () => {
      setRealtimeConnected(false);
    };

    return () => {
      setRealtimeConnected(false);
      if (silentSyncTimerRef.current) {
        clearTimeout(silentSyncTimerRef.current);
        silentSyncTimerRef.current = null;
      }
      es.close();
    };
  }, [userId, health.database, triggerSilentSync]);

  // Focus / visibility refresh + 45s fallback polling ONLY when SSE is disconnected
  useEffect(() => {
    if (!userId) return undefined;

    function syncOnReturn() {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncAtRef.current > 15_000) {
        recordCacheEvent(false);
        triggerSilentSync('workspace');
      } else {
        recordCacheEvent(true);
      }
    }

    window.addEventListener('focus', syncOnReturn);
    document.addEventListener('visibilitychange', syncOnReturn);
    const fallbackPoll = setInterval(() => {
      if (!realtimeConnected && document.visibilityState === 'visible') {
        triggerSilentSync('workspace');
      }
    }, 45_000);

    return () => {
      window.removeEventListener('focus', syncOnReturn);
      document.removeEventListener('visibilitychange', syncOnReturn);
      clearInterval(fallbackPoll);
    };
  }, [userId, realtimeConnected, triggerSilentSync]);

  const syncRouteState = useCallback(
    (nextState, { replace = false } = {}) => {
      const targetSection = isSectionAllowedForUser(nextState.section, user)
        ? nextState.section
        : 'unauthorized';

      const resolved = {
        section: targetSection,
        taskId: nextState.taskId ?? '',
        ncrId: nextState.ncrId ?? '',
        complaintId: nextState.complaintId ?? '',
        taskCategory: nextState.taskCategory ?? '',
        userRole: nextState.userRole ?? '',
        userPage: nextState.userPage ?? 1,
        query: nextState.query ?? '',
      };

      const isSectionChange =
        resolved.section !== activeSection ||
        (resolved.section === 'tasks' && resolved.taskCategory !== selectedTaskCategory) ||
        (resolved.section === 'task-iir' && resolved.taskId !== selectedTaskId) ||
        ((resolved.section === 'ncr-review' || resolved.section === 'drn-review') &&
          resolved.ncrId !== selectedNcrId) ||
        (resolved.section === 'complaint-detail' &&
          resolved.complaintId !== selectedComplaintId);

      setActiveSection(resolved.section);
      setSelectedTaskId(resolved.taskId);
      setSelectedNcrId(resolved.ncrId);
      setSelectedComplaintId(resolved.complaintId);
      setSelectedTaskCategory(resolved.taskCategory);
      setUserFilterRole(resolved.userRole);
      if (isSectionChange && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      setUserPage(resolved.userPage);

      const nextUrl = buildAppUrl(resolved);
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (nextUrl !== currentUrl) {
        if (replace) {
          window.history.replaceState(resolved, '', nextUrl);
        } else {
          window.history.pushState(resolved, '', nextUrl);
        }
      }
      document.title = getPageTitle(resolved.section, resolved.taskCategory);

      if (userId) {
        setPerfCurrentRoute(resolved.section);
        prefetchSectionQueries(queryClient, userCacheScope, resolved.section, {
          canViewTasks,
          canViewUsers,
        });
        if (isSectionChange && dbReady) {
          triggerSectionTransitionSync(resolved.section);
        }
      }
    },
    [
      canManageUsers,
      isAdministration,
      activeSection,
      selectedTaskCategory,
      selectedTaskId,
      selectedNcrId,
      selectedComplaintId,
      userId,
      dbReady,
      queryClient,
      userCacheScope,
      canViewTasks,
      canViewUsers,
      isSectionAllowedForUser,
      triggerSectionTransitionSync,
    ]
  );

  useEffect(() => {
    const timerMap = timersRef.current;
    return () => {
      for (const timer of timerMap.values()) {
        clearTimeout(timer);
      }
      timerMap.clear();
    };
  }, []);

  // Sync browser Back / Forward navigation
  useEffect(() => {
    function handlePopState() {
      const parsed = parseAppRoute();
      if (!user) {
        if (window.location.pathname !== '/login') {
          window.history.replaceState(null, '', '/login');
        }
        document.title = getPageTitle('login');
        return;
      }

      let nextSection = parsed.section;
      if (nextSection === 'default' || nextSection === 'login') {
        nextSection = isComplaintsOnly ? 'complaints' : 'dashboard';
      }
      if (
        (isComplaintsOnly &&
          !['complaints', 'complaint-register', 'complaint-detail', 'not-found', 'unauthorized'].includes(
            nextSection
          )) ||
        (!canViewUsers && nextSection === 'users') ||
        (!canManageRbac && nextSection === 'rbac') ||
        (!isAdministration &&
          (nextSection === 'db-flush' ||
            nextSection === 'db-backup' ||
            nextSection === 'ai-integrations')) ||
        (!canManageAutomation && nextSection === 'automation')
      ) {
        nextSection = 'unauthorized';
      }

      setActiveSection(nextSection);
      setSelectedTaskId(parsed.taskId || '');
      setSelectedNcrId(parsed.ncrId || '');
      setSelectedComplaintId(parsed.complaintId || '');
      setSelectedTaskCategory(parsed.taskCategory);
      setUserFilterRole(parsed.userRole);
      setUserPage(parsed.userPage);
      document.title = getPageTitle(nextSection, parsed.taskCategory);
      loadWorkspace(false, { minimumMs: DEFAULT_LOADER_MIN_MS });
    }

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [user, canViewUsers, canManageRbac, isAdministration, loadWorkspace]);

  // Keep /login URL when unauthenticated after initial auth check (preserve explicit 404/401s)
  useEffect(() => {
    if (authChecking) return;
    if (!user) {
      if (activeSection === 'not-found' || activeSection === 'unauthorized') {
        document.title = getPageTitle(activeSection);
        return;
      }
      if (window.location.pathname !== '/login') {
        window.history.replaceState({ section: 'login' }, '', '/login');
      }
      document.title = getPageTitle('login');
    } else {
      document.title = getPageTitle(activeSection, selectedTaskCategory);
    }
  }, [authChecking, user, activeSection, selectedTaskCategory]);

  useEffect(() => {
    let active = true;

    async function bootstrapAuth() {
      try {
        const hasToken = Boolean(getStoredToken());
        const [healthRes, configRes, meRes] = await Promise.all([
          qmsApi.getHealth(),
          qmsApi.getAuthConfig(),
          hasToken
            ? qmsApi.getMe().catch((err) => (err?.status === 401 ? null : Promise.reject(err)))
            : Promise.resolve(null),
        ]);
        if (!active) return;
        setHealth(healthRes);
        setAuthConfig(configRes.data);

        if (meRes?.data?.user) {
          const authedUser = meRes.data.user;
          setUser(authedUser);

          const landing = resolveLandingRoute(authedUser);
          setActiveSection(landing.section);
          setSelectedTaskId(landing.taskId || '');
          setSelectedNcrId(landing.ncrId || '');
          setSelectedComplaintId(landing.complaintId || '');
          setSelectedTaskCategory(landing.taskCategory);
          setUserFilterRole(landing.userRole);
          setUserPage(landing.userPage);
          const landingUrl = buildAppUrl(landing);
          if (
            landing.section !== 'not-found' &&
            landing.section !== 'unauthorized' &&
            `${window.location.pathname}${window.location.search}` !== landingUrl
          ) {
            window.history.replaceState(landing, '', landingUrl);
          }
          document.title = getPageTitle(landing.section, landing.taskCategory);
        }
      } catch (err) {
        if (!active) return;
        if (err.status !== 401) {
          setError(err.message);
        }
      } finally {
        if (active) {
          setAuthChecking(false);
        }
      }
    }

    bootstrapAuth();
    return () => {
      active = false;
    };
  }, [resolveLandingRoute]);

  const applyAuthenticatedUser = useCallback(
    (authedUser) => {
      const nextUid = String(authedUser?.id || '');
      if (prevUserIdRef.current && nextUid && prevUserIdRef.current !== nextUid) {
        clearAllDrafts();
      }
      prevUserIdRef.current = nextUid;
      notifyPwaAuthReset();
      queryClient.clear();
      setUser(authedUser);
      if (health.database !== 'connected') {
        qmsApi.getHealth().then(setHealth).catch(() => {});
      }
      const landing = resolveLandingRoute(authedUser);
      setActiveSection(landing.section);
      setSelectedTaskId(landing.taskId || '');
      setSelectedNcrId(landing.ncrId || '');
      setSelectedComplaintId(landing.complaintId || '');
      setSelectedTaskCategory(landing.taskCategory);
      setUserFilterRole(landing.userRole);
      setUserPage(landing.userPage);
      window.history.replaceState(landing, '', buildAppUrl(landing));
      document.title = getPageTitle(landing.section, landing.taskCategory);
    },
    [resolveLandingRoute, queryClient, health.database]
  );

  useEffect(() => {
    if (!pwa.isOnline) {
      wasOfflineRef.current = true;
      return;
    }
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      if (userId) {
        loadWorkspace(false, { scope: 'workspace' });
      }
      pushToast({
        type: 'success',
        title: 'Back Online',
        message: 'Network restored. Live QMS updates resumed.',
      });
    }
  }, [pwa.isOnline, userId, loadWorkspace, pushToast]);

  const handleInstallAppClick = useCallback(async () => {
    const res = await promptPwaInstall();
    if (res.status === 'accepted') {
      pushToast({
        type: 'success',
        title: 'IKIN QMS Installed',
        message: 'Open IKIN QMS anytime in standalone app mode.',
      });
    } else if (res.status === 'unavailable') {
      setShowPwaModal(true);
    }
  }, [pushToast]);

  const handleLoginTransitionComplete = useCallback(() => {
    setLoginFlow(null);
    const pending = pendingWelcomeToastRef.current;
    if (pending) {
      pendingWelcomeToastRef.current = null;
      pushToast(pending);
    }
  }, [pushToast]);

  const handleGoogleCredential = useCallback(
    async (googlePayload) => {
      setError('');
      setAuthSubmitting(true);
      setLoginFlow({ method: 'google', email: '' });
      try {
        const res = await qmsApi.loginGoogle(googlePayload);
        setStoredToken(res.data.token);
        pendingWelcomeToastRef.current = {
          type: 'success',
          title: 'Signed in with Google',
          message: `Welcome, ${res.data.user.name}.`,
        };
        applyAuthenticatedUser(res.data.user);
      } catch (err) {
        setLoginFlow(null);
        pendingWelcomeToastRef.current = null;
        setError(err.message);
        pushToast({ type: 'error', title: 'Google sign-in failed', message: err.message });
      } finally {
        setAuthSubmitting(false);
      }
    },
    [applyAuthenticatedUser, pushToast]
  );

  const handlePasswordSubmit = useCallback(
    async ({ email, password }) => {
      setError('');
      setAuthSubmitting(true);
      setLoginFlow({ method: 'password', email });
      try {
        const res = await qmsApi.loginPassword({ email, password });
        setStoredToken(res.data.token);
        pendingWelcomeToastRef.current = {
          type: 'success',
          title: 'Logged in',
          message: `Welcome back, ${res.data.user.name}.`,
        };
        applyAuthenticatedUser(res.data.user);
      } catch (err) {
        setLoginFlow(null);
        pendingWelcomeToastRef.current = null;
        setError(err.message);
        pushToast({ type: 'error', title: 'Login failed', message: err.message });
      } finally {
        setAuthSubmitting(false);
      }
    },
    [applyAuthenticatedUser, pushToast]
  );

  async function handleSavePassword(newPassword) {
    const res = await qmsApi.setPassword(newPassword);
    setStoredToken(res.data.token);
    setUser(res.data.user);
    pushToast({
      type: 'success',
      title: 'Password saved',
      message: res.message || 'Email & password login is now enabled.',
    });
  }

  async function handleRequestSignOut() {
    const confirmed = await confirmAction({
      title: 'Sign Out',
      message: 'Are you sure you want to sign out of ikin QMS?',
      confirmLabel: 'Sign Out',
      tone: 'danger',
    });
    if (!confirmed) return;
    handleSignOut();
  }

  function handleSignOut() {
    setStoredToken('');
    clearAllDrafts();
    notifyPwaAuthReset();
    prevUserIdRef.current = '';
    queryClient.clear();
    setLoginFlow(null);
    pendingWelcomeToastRef.current = null;
    setUser(null);
    setSelectedTaskId('');
    setSelectedTaskCategory('');
    setUserFilterRole('');
    setUserPage(1);
    setActiveSection('tasks');
    setShowPasswordModal(false);
    setShowPwaModal(false);
    setConfirmState(null);
    setError('');
    window.history.replaceState({ section: 'login' }, '', '/login');
    document.title = getPageTitle('login');
    pushToast({
      type: 'info',
      title: 'Signed out',
      message: 'You have logged out of ikin.',
    });
  }

  async function runMutation(action, toastMeta, rethrow = false, scope = 'workspace') {
    setError('');
    try {
      const result = await action();
      lastMutationAtRef.current = Date.now();
      invalidateBySseScope(queryClient, userCacheScope, scope);
      await queryClient.refetchQueries({
        queryKey: ['qms', userCacheScope],
        type: 'active',
      });
      lastMutationAtRef.current = Date.now();
      const resolvedToast =
        typeof toastMeta === 'function' ? toastMeta(result) : toastMeta;
      if (resolvedToast) {
        pushToast({ type: 'success', title: resolvedToast.title, message: resolvedToast.message });
      }
      return result;
    } catch (err) {
      if (err.status === 401) {
        handleSignOut();
        return;
      }
      pushToast({ type: 'error', title: 'Action failed', message: err.message });
      if (rethrow) {
        throw err;
      }
      setError(err.message);
    }
  }

  async function handleAcceptTask(taskItem) {
    if (!taskItem?._id) return;
    const confirmed = await confirmAction({
      title: 'Accept Task',
      message: `Accept task ${taskItem.taskCode || taskItem.title || ''}? Once accepted, this task will be assigned to you and unlocked for QC inspection.`,
      confirmLabel: 'Accept Task',
      tone: 'primary',
    });
    if (!confirmed) return;
    return runMutation(
      () => qmsApi.acceptTask(taskItem._id),
      (res) => ({
        title: 'Task accepted',
        message: res?.data?.iirNumber
          ? `Accepted ${taskItem.taskCode} · Assigned ${res.data.iirNumber}.`
          : `Accepted ${taskItem.taskCode}. You can now complete the inspection.`,
      }),
      false,
      'tasks'
    );
  }

  async function handleConfirmAction() {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  const hookUserEmail = String(user?.email || '').trim().toLowerCase();
  const hookPendingAnnouncements = user
    ? announcements.filter((ann) => {
      if (!ann?.active) return false;
      const targets =
        Array.isArray(ann.targetRoles) && ann.targetRoles.length > 0 ? ann.targetRoles : ['All'];
      if (!targets.includes('All') && !targets.includes(user?.role)) return false;
      return !(
        Array.isArray(ann.acknowledgements) &&
        ann.acknowledgements.some(
          (a) => String(a.userEmail || '').trim().toLowerCase() === hookUserEmail
        )
      );
    })
    : [];
  const hookHasBlockingAnnouncement =
    !authChecking &&
    !loginFlow &&
    Boolean(user) &&
    !loading &&
    hookPendingAnnouncements.length > 0;

  useEffect(() => {
    const el = appFrameRef.current;
    if (!el) return;
    if (hookHasBlockingAnnouncement) {
      el.setAttribute('inert', '');
      el.inert = true;
    } else {
      el.removeAttribute('inert');
      el.inert = false;
    }
  }, [hookHasBlockingAnnouncement]);

  if (authChecking && getStoredToken()) {
    return <div className="workspace-shell" aria-busy="true" />;
  }

  const loginProfileSynced = Boolean(
    user &&
      (health.status !== 'checking' || dbReady) &&
      (!dbReady || (!meQuery.isLoading && (!canManageRbac || !rbacQuery.isLoading)))
  );

  const loginWorkspaceSynced = Boolean(
    loginProfileSynced &&
      (!dbReady ||
        (canViewTasks
          ? !tasksQuery.isLoading && !ncrsQuery.isLoading && !announcementsQuery.isLoading
          : !complaintsQuery.isLoading))
  );

  let viewContent = null;

  if (!user) {
    if (activeSection === 'unauthorized') {
      viewContent = (
        <div className="notfound-standalone">
          <UnauthorizedPage
            missingPath={window.location.pathname}
            isAuthenticated={false}
            onGoHome={() => {
              setActiveSection('login');
              window.history.replaceState({ section: 'login' }, '', '/login');
            }}
            onGoBack={() => window.history.back()}
          />
        </div>
      );
    } else if (activeSection === 'not-found') {
      viewContent = (
        <div className="notfound-standalone">
          <NotFoundPage
            missingPath={window.location.pathname}
            isAuthenticated={false}
            onGoHome={() => {
              setActiveSection('login');
              window.history.replaceState({ section: 'login' }, '', '/login');
            }}
            onGoBack={() => window.history.back()}
          />
        </div>
      );
    } else {
      viewContent = (
        <LoginScreen
          authConfig={authConfig}
          health={health}
          error={error}
          submitting={authSubmitting}
          onGoogleCredential={handleGoogleCredential}
          onPasswordSubmit={handlePasswordSubmit}
        />
      );
    }
  } else {

  const dbConnected = health.database === 'connected';
  const canApprove = Boolean(
    user?.permissions?.approvals?.approve ??
    ['QC Manager', 'Administration'].includes(user?.role)
  );
  const canViewTraceability = Boolean(
    isQcEngineerLimited ||
      isVendorEngineerLimited ||
      (user?.permissions?.traceability?.view ?? canApprove)
  );
  const currentUserEmail = String(user?.email || '').trim().toLowerCase();
  const isInspectorRole = ['QC Inspector', 'Tester'].includes(user?.role);
  const inspectorScopedTasks = isInspectorLimited
    ? tasks.filter((t) => isTaskAssignee(t, user) || !isTaskAssigned(t))
    : isQcEngineerLimited
      ? tasks.filter((t) => ['Inward Inspection', 'Device Inspection'].includes(t.category))
      : isVendorEngineerLimited
        ? tasks.filter((t) => t.category === 'Vendor-line Inspection')
        : tasks;
  const roleScopedNcrs =
    isInspectorLimited || isVendorEngineerLimited
      ? []
      : isQcEngineerLimited
        ? ncrs.filter((n) => !n.category || ['Inward Inspection', 'Device Inspection'].includes(n.category))
        : ncrs;

  const ncrReviewCount = roleScopedNcrs.filter((item) =>
    ['Review', 'Pending Approval'].includes(item.status)
  ).length;
  const drnCount = roleScopedNcrs.filter(
    (item) => Boolean(item.drnNumber) || item.status === 'DRN Issued'
  ).length;
  const drnPendingCount = roleScopedNcrs.filter(
    (item) => (Boolean(item.drnNumber) || item.status === 'DRN Issued') && !item.grnClosed
  ).length;
  const isInspectionRecord = (item) =>
    Boolean(item.iirNumber) ||
    Boolean(
      item.iirReport &&
      (item.iirReport.sampledQty > 0 || item.iirReport.checks?.length > 0)
    );
  const iirCount = inspectorScopedTasks.filter(
    (item) => item.category === 'Inward Inspection' && isInspectionRecord(item)
  ).length;
  const iirPendingCount = inspectorScopedTasks.filter(
    (item) =>
      item.category === 'Inward Inspection' &&
      isInspectionRecord(item) &&
      item.status !== 'Complete'
  ).length;
  const firCount = inspectorScopedTasks.filter(
    (item) => item.category === 'Device Inspection' && isInspectionRecord(item)
  ).length;
  const firPendingCount = inspectorScopedTasks.filter(
    (item) =>
      item.category === 'Device Inspection' &&
      isInspectionRecord(item) &&
      item.status !== 'Complete'
  ).length;
  const virCount = inspectorScopedTasks.filter(
    (item) => item.category === 'Vendor-line Inspection' && isInspectionRecord(item)
  ).length;
  const virPendingCount = inspectorScopedTasks.filter(
    (item) =>
      item.category === 'Vendor-line Inspection' &&
      isInspectionRecord(item) &&
      item.status !== 'Complete'
  ).length;
  const totalInspectionCount = iirCount + firCount + virCount;
  const grnCount = inspectorScopedTasks.filter(isOrderOrGrnRegisterTask).length;
  const grnPendingCount = inspectorScopedTasks.filter(
    (item) => isOrderOrGrnRegisterTask(item) && !item.iirReport?.grnClosed
  ).length;
  const dispatchCount = inspectorScopedTasks.reduce((sum, item) => {
    if (item?.category !== 'Vendor-line Inspection') return sum;
    const parts = Array.isArray(item?.iirReport?.virParts) ? item.iirReport.virParts : [];
    return sum + parts.filter((part) => part?.approvedForDispatch).length;
  }, 0);
  const pendingTasksCount = inspectorScopedTasks.filter((item) => item.status !== 'Complete').length;
  const pendingAssignedForInspectorCount = isInspectorRole
    ? inspectorScopedTasks.filter(
      (item) =>
        ['To Do', 'In Progress'].includes(item.status) && isTaskAssignee(item, user)
    ).length
    : 0;
  const sidebarTasksCount = isInspectorRole
    ? pendingAssignedForInspectorCount
    : pendingTasksCount;
  const ncrByTaskIdMap = new Map(roleScopedNcrs.filter((n) => n.taskId).map((n) => [n.taskId, n]));
  const iirToGrnPending = canApprove
    ? inspectorScopedTasks.filter((item) => {
      if (!item.iirNumber && !item.iirReport) return false;
      if (item.iirReport?.grnClosed) return false;
      if (item.status !== 'Complete') return false;
      const linked = ncrByTaskIdMap.get(item._id);
      const hasOpenNcr = Boolean(
        linked &&
        ['Review', 'Pending Approval'].includes(linked.status) &&
        !linked.grnClosed
      );
      return !hasOpenNcr;
    }).length
    : 0;
  const iirApprovalsPending = inspectorScopedTasks.filter(
    (item) =>
      Boolean(item.iirNumber || item.iirReport) &&
      item.status === 'Review' &&
      canApproveSubmittedIir(item, user)
  ).length;
  const hasAssignedIirApprovals = iirApprovalsPending > 0;
  const canOpenApprovals =
    isQcEngineerLimited || isVendorEngineerLimited || canApprove || hasAssignedIirApprovals;
  const openGrnNcrs = canApprove ? roleScopedNcrs.filter((item) => !item.grnClosed).length : 0;
  const pendingDirApprovalsCount = canApprove
    ? dirs.filter(
      (d) => d.status === 'Pending Approval' || d.editRequest?.status === 'Pending'
    ).length
    : 0;
  const staffDirAttentionCount = dirs.filter(
    (d) =>
      String(d.staffEmail || '').trim().toLowerCase() === currentUserEmail &&
      (d.status === 'Returned' || Boolean(d.editUnlocked))
  ).length;
  const dirPendingCount = canApprove ? pendingDirApprovalsCount : staffDirAttentionCount;
  const supportPendingCount = supportTickets.filter(
    (t) => t.status === 'Open' || t.status === 'In Progress'
  ).length;
  const complaintsPendingCount = complaints.filter(
    (c) => c.status !== 'Resolved' && c.status !== 'Closed'
  ).length;
  const pendingAnnouncements = announcements.filter((ann) => {
    if (!ann?.active) return false;
    const targets =
      Array.isArray(ann.targetRoles) && ann.targetRoles.length > 0 ? ann.targetRoles : ['All'];
    if (!targets.includes('All') && !targets.includes(user?.role)) return false;
    return !(
      Array.isArray(ann.acknowledgements) &&
      ann.acknowledgements.some(
        (a) => String(a.userEmail || '').trim().toLowerCase() === currentUserEmail
      )
    );
  });
  const announcementsPendingCount = pendingAnnouncements.length;
  const hasBlockingAnnouncement = !loading && pendingAnnouncements.length > 0;
  const approvalsCount = canApprove
    ? iirToGrnPending +
    iirApprovalsPending +
    openGrnNcrs +
    pendingDirApprovalsCount
    : iirApprovalsPending;

  function handleReviewDirMutation(dirId, body) {
    return runMutation(
      () => qmsApi.reviewDir(dirId, body),
      (res) => ({
        title: `${res?.data?.dirNumber || 'DIR'} · ${body.action === 'approve'
          ? 'Approved'
          : body.action === 'return'
            ? 'Returned to Staff'
            : body.action === 'grant_edit'
              ? 'Edit Permission Granted'
              : 'Edit Request Rejected'
          }`,
        message:
          body.action === 'approve'
            ? `Approved Daily Work Log for ${res?.data?.staffName || 'staff'} (${res?.data?.reportDate || ''}).`
            : body.action === 'return'
              ? 'Returned Daily Work Log to staff for correction.'
              : body.action === 'grant_edit'
                ? 'Granted edit permission and unlocked DIR fields for correction.'
                : 'Rejected edit request on DIR.',
      }),
      true
    );
  }

  function handleReviewNcrMutation(ncrId, body) {
    return runMutation(
      () => qmsApi.reviewNcr(ncrId, body),
      (res) => ({
        title: `${res?.data?.ncrNumber || 'NCR'} · ${body.action === 'save_capa'
          ? 'CAPA Saved'
          : body.action === 'update_details'
            ? 'Details Updated'
            : body.action === 'return_to_engineer'
              ? 'Returned to Engineer'
              : body.action === 'close_grn'
                ? 'GRN Closed'
                : res?.data?.status === 'Pending Approval'
                  ? 'Pending NCR Approval'
                  : res?.data?.status || 'Updated'
          }`,
        message:
          body.action === 'save_capa'
            ? 'Saved CAPA details on NCR.'
            : body.action === 'update_details'
              ? 'Updated Part Name, Part Number, and Vendor Name.'
              : body.action === 'update_drn'
                ? `Updated ${res?.data?.drnNumber || 'DRN'} details.`
                : body.action === 'return_to_engineer'
                  ? 'Returned NCR to QC Engineer for CAPA revision.'
                  : res?.data?.status === 'Pending Approval'
                    ? `Submitted ${res?.data?.ncrNumber || 'NCR'} (${res?.data?.proposedDisposition || 'NCR'}) for QC Manager approval.`
                    : body.action === 'move_to_drn' ||
                      (body.action === 'approve_ncr' && res?.data?.status === 'DRN Issued')
                      ? `Registered ${res?.data?.drnNumber || 'DRN'}. Sent to Approvals for GRN closure.`
                      : body.action === 'approve_to_iir' ||
                        (body.action === 'approve_ncr' && res?.data?.status === 'Approved')
                        ? `Moved NCR to ${res?.data?.iirNumber || 'IIR'}. Sent to Approvals for GRN closure.`
                        : body.action === 'close_grn'
                          ? 'Disposition approved and linked GRN closed.'
                          : body.action === 'conditionally_approved' ||
                            (body.action === 'approve_ncr' &&
                              res?.data?.status === 'Conditionally Approved')
                            ? `Conditionally Approved (+${body.conditionalQty || res?.data?.conditionallyApprovedQty || 0} pcs added to ${res?.data?.iirNumber || 'IIR'}).`
                            : body.action === 'accept_with_deviation' ||
                              (body.action === 'approve_ncr' &&
                                res?.data?.status === 'Accepted with Deviation')
                              ? 'Accepted with Deviation and closed GRN.'
                              : 'NCR updated.',
      }),
      true
    );
  }

  const currentSection =
    (isComplaintsOnly &&
      !['complaints', 'complaint-register', 'complaint-detail', 'not-found', 'unauthorized'].includes(
        activeSection
      )) ||
      (isInspectorLimited &&
        ![
          'dashboard',
          'tasks',
          'task-iir',
          'iirs',
          'firs',
          'dirs',
          'profile',
          'announcements',
          'support',
          'not-found',
          'unauthorized',
        ].includes(activeSection)) ||
      (isQcEngineerLimited &&
        ![
          'dashboard',
          'tasks',
          'task-iir',
          'approvals',
          'traceability',
          'reports',
          'iirs',
          'firs',
          'grns',
          'ncrs',
          'ncr-review',
          'drns',
          'drn-review',
          'dirs',
          'profile',
          'announcements',
          'support',
          'not-found',
          'unauthorized',
        ].includes(activeSection)) ||
      (isVendorEngineerLimited &&
        ![
          'dashboard',
          'tasks',
          'task-iir',
          'approvals',
          'traceability',
          'reports',
          'virs',
          'dispatches',
          'dirs',
          'profile',
          'announcements',
          'support',
          'not-found',
          'unauthorized',
        ].includes(activeSection)) ||
      (!canViewUsers && activeSection === 'users') ||
      (!canManageRbac && activeSection === 'rbac') ||
      (!isAdministration &&
        (activeSection === 'db-flush' ||
          activeSection === 'db-backup' ||
          activeSection === 'ai-integrations')) ||
      (!canManageAutomation && activeSection === 'automation') ||
      (!loading && !canOpenApprovals && activeSection === 'approvals') ||
      (!canViewTraceability && activeSection === 'traceability')
      ? 'unauthorized'
      : activeSection;

  const navActiveSection =
    currentSection === 'task-iir'
      ? 'tasks'
      : currentSection === 'ncr-review'
        ? 'ncrs'
        : currentSection === 'drn-review'
          ? 'drns'
          : currentSection === 'complaint-detail' || currentSection === 'complaint-register'
            ? 'complaints'
            : currentSection;

    viewContent = (
      <>
        <AnnouncementBlockingModal
          announcements={hasBlockingAnnouncement ? pendingAnnouncements : []}
          onAcknowledge={(annId) =>
            runMutation(
              () => qmsApi.acknowledgeAnnouncement(annId),
              (res) => ({
                title: `${res?.data?.announcementNumber || 'Announcement'} Acknowledged`,
                message: 'Announcement acknowledged and archived in the Announcements module.',
              }),
              true
            )
          }
        />
        <div
          ref={appFrameRef}
          className={`app-frame ${hasBlockingAnnouncement ? 'is-ann-locked' : ''}`}
          aria-hidden={hasBlockingAnnouncement ? 'true' : undefined}
        >
          <WorkspaceShell
          navbarProps={{
            user,
            health,
            loading,
            realtimeConnected,
            isOnline: pwa.isOnline,
            pwa,
            onInstallApp: handleInstallAppClick,
            activeSection: currentSection,
            selectedTaskCategory,
            selectedTask: selectedTaskId ? tasks.find((t) => t._id === selectedTaskId) || null : null,
            selectedNcr: selectedNcrId ? ncrs.find((n) => n._id === selectedNcrId) || null : null,
            selectedComplaint: selectedComplaintId
              ? complaints.find((c) => c._id === selectedComplaintId) || null
              : null,
            ncrReviewCount,
            drnCount,
            iirCount,
            firCount,
            virCount,
            grnCount,
            dispatchCount,
            dirCount: dirs.length,
            dirPendingCount,
            approvalsCount,
            announcementsCount: announcementsPendingCount,
            supportCount: supportPendingCount,
            isComplaintsOnly,
            complaintsPendingCount,
            canOpenApprovals,
            onSelectSection: (sec) => syncRouteState({ section: sec }),
            onSelectTaskCategory: (cat) =>
              syncRouteState({ section: 'tasks', taskCategory: cat }),
            onRefresh: () => loadWorkspace(true),
            onOpenPassword: () => setShowPasswordModal(true),
            onSignOut: handleRequestSignOut,
          }}
          sidebarProps={{
            user,
            loading,
            activeSection: navActiveSection,
            onSelectSection: (sec) => syncRouteState({ section: sec }),
            onOpenPassword: () => setShowPasswordModal(true),
            onSignOut: handleRequestSignOut,
            usersCount: users.length,
            tasksCount: sidebarTasksCount,
            highlightPendingTasks: isInspectorRole && pendingAssignedForInspectorCount > 0,
            ncrReviewCount,
            drnCount: drnPendingCount,
            iirCount: iirPendingCount,
            firCount: firPendingCount,
            virCount: virPendingCount,
            grnCount: grnPendingCount,
            dispatchCount,
            dirCount: dirs.length,
            dirPendingCount,
            approvalsCount,
            announcementsCount: announcementsPendingCount,
            supportCount: supportPendingCount,
            isComplaintsOnly,
            complaintsCount: complaintsPendingCount,
            canOpenApprovals,
          }}
          banners={
            <>
              {!pwa.isOnline && (
                <div className="pwa-offline-banner" role="status" aria-live="polite">
                  <div>
                    <strong>Offline Mode</strong>
                    <span>
                      You are offline. Live QMS sync is paused — do not rely on stale data until
                      network connectivity returns.
                    </span>
                  </div>
                </div>
              )}

              {pwa.needRefresh && (
                <div className="pwa-update-banner" role="status">
                  <div>
                    <strong>Update Available</strong>
                    <span>
                      A newer build of IKIN QMS is ready. Save active edits, then reload to update.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ height: '32px' }}
                    onClick={() => applyPwaUpdate()}
                  >
                    Reload to Update
                  </button>
                </div>
              )}

              {error && (
                <div className="alert" role="alert">
                  {error}
                </div>
              )}

              {!loading && health?.maintenanceMode && (
                <div className="alert" role="alert" style={{ background: '#fffbeb', borderColor: '#fde68a', color: '#92400e' }}>
                  <span>
                    <strong>Maintenance Mode Active:</strong>{' '}
                    {health?.maintenance?.reason ||
                      'Complete database restoration is currently underway. Data writes are temporarily paused.'}
                  </span>
                </div>
              )}

              {!loading && dbConnected && !user.hasPassword && (
                <div className="notice-info" role="status">
                  <span>
                    Enable dual login: set a password for <strong>{user.email}</strong> so you can sign in with either Google OAuth or Email/Password.
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ height: '34px' }}
                    onClick={() => setShowPasswordModal(true)}
                  >
                    Set Password
                  </button>
                </div>
              )}

              {!loading && pwa.isOnline && !dbConnected && (
                <div className="alert" role="status">
                  {health.status === 'offline' || health.database === 'unreachable' ? (
                    <span>
                      API server is not responding on <code>http://localhost:5000</code>. Start both API
                      and frontend with <code>npm run dev</code>. Retrying automatically…
                    </span>
                  ) : (
                    <>
                      MongoDB is currently <strong>{health.database}</strong>.{' '}
                      {health.dbError ? (
                        <span>{health.dbError} </span>
                      ) : (
                        <>
                          Check <code>MONGO_URI</code> in <code>.env</code>.{' '}
                        </>
                      )}
                      Retrying automatically…
                    </>
                  )}
                </div>
              )}
            </>
          }
        >

            <Suspense fallback={<TasksSkeletonGrid count={6} />}>
              {currentSection === 'dashboard' && (
              <div key="dashboard" className="section-transition">
                <DashboardPanel
                  user={user}
                  tasks={inspectorScopedTasks}
                  ncrs={roleScopedNcrs}
                  dirs={dirs}
                  users={canViewUsers ? users : assignees}
                  loading={loading}
                  onNavigate={(routeOpts) => syncRouteState(routeOpts)}
                />
              </div>
            )}

            {currentSection === 'not-found' && (
              <div key="not-found" className="section-transition">
                <NotFoundPage
                  missingPath={window.location.pathname}
                  isAuthenticated
                  onGoHome={() => syncRouteState({ section: 'dashboard' })}
                  onOpenTasks={() => syncRouteState({ section: 'tasks' })}
                  onGoBack={() => window.history.back()}
                />
              </div>
            )}

            {currentSection === 'unauthorized' && (
              <div key="unauthorized" className="section-transition">
                <UnauthorizedPage
                  missingPath={window.location.pathname}
                  userRole={user?.role}
                  isAuthenticated
                  isComplaintsOnly={isComplaintsOnly}
                  onGoHome={() =>
                    syncRouteState({ section: isComplaintsOnly ? 'complaints' : 'dashboard' })
                  }
                  onOpenTasks={isComplaintsOnly ? undefined : () => syncRouteState({ section: 'tasks' })}
                  onGoBack={() => window.history.back()}
                />
              </div>
            )}

            {currentSection === 'tasks' && (
              <div key="tasks" className="section-transition">
                <TasksPanel
                  items={inspectorScopedTasks}
                  ncrs={roleScopedNcrs}
                  users={canViewUsers ? users : assignees}
                  currentUser={user}
                  loading={loading}
                  syncing={tasksQuery.isFetching}
                  onSyncTasks={() => tasksQuery.refetch()}
                  permissions={user.permissions?.tasks}
                  initialCategory={selectedTaskCategory}
                  onCreate={(body) =>
                    runMutation(
                      () => qmsApi.createTask(body),
                      (res) =>
                        res?.isSplitBatch
                          ? {
                            title: `Split into ${res.count} QC tasks`,
                            message: `Created ${res.count} tasks for "${body.title}" across assigned inspectors.`,
                          }
                          : {
                            title: 'Task created',
                            message: res?.data?.iirNumber
                              ? `Created "${body.title}" (${res.data.iirNumber}) under ${body.category}${body.subCategory ? ` · ${body.subCategory}` : ''}.`
                              : `Created "${body.title}" under ${body.category}${body.subCategory ? ` · ${body.subCategory}` : ''}.`,
                          },
                      true
                    )
                  }
                  onUpdate={(id, body) =>
                    runMutation(
                      () => qmsApi.updateTask(id, body),
                      {
                        title: 'Task updated',
                        message: `Saved updates to "${body.title || body.subCategory || 'task'}".`,
                      },
                      true
                    )
                  }
                  onAccept={handleAcceptTask}
                  onDelete={(id, code) => {
                    setConfirmState({
                      title: 'Delete Task',
                      message: `Delete unaccepted task ${code}? Once accepted by the assignee, tasks cannot be deleted.`,
                      confirmLabel: 'Delete Task',
                      onConfirm: () =>
                        runMutation(() => qmsApi.deleteTask(id), {
                          title: 'Task deleted',
                          message: `Removed unaccepted task ${code}.`,
                        }),
                    });
                  }}
                  onForceDeleteMany={
                    user?.role === 'Administration'
                      ? (selectedIds, onDone) => {
                        const count = Array.isArray(selectedIds) ? selectedIds.length : 0;
                        if (count === 0) return;
                        const selectedCodes = tasks
                          .filter((t) => selectedIds.includes(t._id))
                          .map((t) => t.taskCode)
                          .slice(0, 6);
                        const suffix = count > 6 ? `, +${count - 6} more` : '';
                        setConfirmState({
                          title: `Force Delete ${count} Task${count === 1 ? '' : 's'}`,
                          message: `Permanently force delete ${count} selected task${count === 1 ? '' : 's'
                            } (${selectedCodes.join(', ')}${suffix}) regardless of status/acceptance, along with any linked NCR or DRN records? This cannot be undone.`,
                          confirmLabel: `Force Delete (${count})`,
                          danger: true,
                          onConfirm: async () => {
                            await runMutation(
                              () => qmsApi.forceDeleteTasks(selectedIds),
                              (res) => ({
                                title: `Force deleted ${res?.deletedCount || count} task${(res?.deletedCount || count) === 1 ? '' : 's'
                                  }`,
                                message:
                                  res?.message ||
                                  `Removed ${count} selected task${count === 1 ? '' : 's'}.`,
                              })
                            );
                            onDone?.();
                          },
                        });
                      }
                      : undefined
                  }
                  onStatusChange={(id, status) =>
                    runMutation(() => qmsApi.updateTask(id, { status }), {
                      title: 'Task updated',
                      message: `Task moved to ${status}.`,
                    })
                  }
                  onOpenIir={(taskItem) =>
                    syncRouteState({
                      section: 'task-iir',
                      taskId: taskItem._id,
                      taskCategory: selectedTaskCategory,
                    })
                  }
                />
              </div>
            )}

            {currentSection === 'task-iir' && (
              <div key={`iir-${selectedTaskId}`} className="section-transition">
                <TaskIirPage
                  task={tasks.find((item) => item._id === selectedTaskId) || null}
                  tasks={tasks}
                  ncrs={ncrs}
                  currentUser={user}
                  permissions={user.permissions?.tasks}
                  loading={loading}
                  onBack={() =>
                    syncRouteState({ section: 'tasks', taskCategory: selectedTaskCategory })
                  }
                  onAccept={handleAcceptTask}
                  onOpenNcrs={() => syncRouteState({ section: 'ncrs' })}
                  onSaveIir={(taskId, body) =>
                    runMutation(
                      () => qmsApi.saveTaskIir(taskId, body),
                      (res) => {
                        const createdNcrNum = res?.ncr?.ncrNumber;
                        const isFirDoc = res?.data?.category === 'Device Inspection';
                        const isVirDoc = res?.data?.category === 'Vendor-line Inspection';
                        const docLabel = isFirDoc ? 'FIR' : isVirDoc ? 'VIR' : 'IIR';
                        if (body?.action === 'update_master_data') {
                          return {
                            title: `${docLabel} Master Data Updated`,
                            message: `Saved updated ${docLabel} master data.`,
                          };
                        }
                        const splitSynced = Number(res?.splitBatchSyncedCount || 0);
                        const syncedGrn = res?.data?.details?.grnNumber || res?.data?.details?.poOrGrnNumber || '';
                        if (res?.data?.status === 'Complete') {
                          return {
                            title: isVirDoc ? 'VIR Dispatch Approved' : `${docLabel} Approved & Completed`,
                            message: createdNcrNum
                              ? `Completed ${docLabel} and approved ${createdNcrNum}.`
                              : splitSynced > 1 && syncedGrn
                                ? `Approved ${res?.data?.iirNumber || docLabel} · GRN ${syncedGrn} updated across all ${splitSynced} split lot tasks (${res?.syncedBatchId || ''}) and awaits GRN Approval.`
                                : isFirDoc
                                  ? `Device Inspection ${res?.data?.iirNumber || 'FIR'} approved and marked Complete.`
                                  : isVirDoc
                                    ? `Vendor-line Inspection ${res?.data?.iirNumber || 'VIR'} approved, marked Closed VIR, and updated in Dispatch Register.`
                                    : 'Inspection report approved and marked Complete.',
                          };
                        }
                        if (res?.data?.status === 'Review') {
                          return {
                            title: createdNcrNum
                              ? `NCR ${createdNcrNum} Created · Sent to Review`
                              : isFirDoc
                                ? `${res?.data?.iirNumber || 'FIR'} Sent to QC Manager Review`
                                : isVirDoc
                                  ? `${res?.data?.iirNumber || 'VIR'} Sent to Dispatch Approvals`
                                  : 'Sent to QC Manager Review',
                            message: createdNcrNum
                              ? `Created ${createdNcrNum} for rejected qty and routed IIR + NCR to QC Manager review.`
                              : isFirDoc
                                ? 'Device Inspection FIR submitted for QC Manager review & approval.'
                                : isVirDoc
                                  ? 'Vendor-line Inspection VIR submitted for QC Manager Dispatch Approval.'
                                  : 'Inspection report submitted for QC Manager review.',
                          };
                        }
                        if (body.action === 'return') {
                          return {
                            title: 'Returned to Inspector',
                            message:
                              res?.removedNcrCount > 0
                                ? 'Inspection report returned to In Progress and linked NCR removed.'
                                : 'Inspection report returned to In Progress for revision.',
                          };
                        }
                        return {
                          title: `${docLabel} Draft Saved`,
                          message: 'Saved inspection progress to task.',
                        };
                      },
                      true
                    )
                  }
                />
              </div>
            )}

            {currentSection === 'ncrs' && (
              <div key="ncrs" className="section-transition">
                <NcrPanel
                  items={roleScopedNcrs}
                  currentUser={user}
                  loading={loading}
                  syncing={ncrsQuery.isFetching}
                  onSync={() => ncrsQuery.refetch()}
                  onOpenLinkedIir={(linkedTaskId) =>
                    syncRouteState({
                      section: 'task-iir',
                      taskId: linkedTaskId,
                      taskCategory: selectedTaskCategory,
                    })
                  }
                  onReviewNcr={handleReviewNcrMutation}
                  onOpenDrns={() => syncRouteState({ section: 'drns' })}
                  onOpenNcrReview={(ncrItem) =>
                    syncRouteState({ section: 'ncr-review', ncrId: ncrItem._id })
                  }
                />
              </div>
            )}

            {currentSection === 'drns' && (
              <div key="drns" className="section-transition">
                <DrnPanel
                  items={roleScopedNcrs}
                  loading={loading}
                  syncing={ncrsQuery.isFetching}
                  onSync={() => ncrsQuery.refetch()}
                  onOpenLinkedIir={(linkedTaskId) =>
                    syncRouteState({
                      section: 'task-iir',
                      taskId: linkedTaskId,
                      taskCategory: selectedTaskCategory,
                    })
                  }
                  onOpenNcrRegister={() => syncRouteState({ section: 'ncrs' })}
                  onOpenDrnReview={(drnItem) =>
                    syncRouteState({ section: 'drn-review', ncrId: drnItem._id })
                  }
                />
              </div>
            )}

            {(currentSection === 'ncr-review' || currentSection === 'drn-review') && (
              <div key={`${currentSection}-${selectedNcrId}`} className="section-transition">
                <NcrReviewPage
                  record={ncrs.find((item) => item._id === selectedNcrId) || null}
                  mode={currentSection === 'drn-review' ? 'drn' : 'ncr'}
                  currentUser={user}
                  loading={loading}
                  onBack={() =>
                    syncRouteState({
                      section: currentSection === 'drn-review' ? 'drns' : 'ncrs',
                    })
                  }
                  onReviewNcr={handleReviewNcrMutation}
                  onOpenLinkedIir={(linkedTaskId) =>
                    syncRouteState({
                      section: 'task-iir',
                      taskId: linkedTaskId,
                      taskCategory: selectedTaskCategory,
                    })
                  }
                  onSwitchRegister={() =>
                    syncRouteState({
                      section: currentSection === 'drn-review' ? 'ncrs' : 'drns',
                    })
                  }
                />
              </div>
            )}

            {currentSection === 'iirs' && (
              <div key="iirs" className="section-transition">
                <IirRegisterPanel
                  tasks={inspectorScopedTasks}
                  ncrs={roleScopedNcrs}
                  loading={loading}
                  syncing={tasksQuery.isFetching}
                  onSync={() => tasksQuery.refetch()}
                  categoryMode="iir"
                  onOpenIir={(taskItem) =>
                    syncRouteState({
                      section: 'task-iir',
                      taskId: taskItem._id,
                      taskCategory: selectedTaskCategory,
                    })
                  }
                />
              </div>
            )}

            {currentSection === 'firs' && (
              <div key="firs" className="section-transition">
                <IirRegisterPanel
                  tasks={inspectorScopedTasks}
                  ncrs={roleScopedNcrs}
                  loading={loading}
                  syncing={tasksQuery.isFetching}
                  onSync={() => tasksQuery.refetch()}
                  categoryMode="fir"
                  onOpenIir={(taskItem) =>
                    syncRouteState({
                      section: 'task-iir',
                      taskId: taskItem._id,
                      taskCategory: selectedTaskCategory,
                    })
                  }
                />
              </div>
            )}

            {currentSection === 'virs' && (
              <div key="virs" className="section-transition">
                <IirRegisterPanel
                  tasks={inspectorScopedTasks}
                  ncrs={roleScopedNcrs}
                  loading={loading}
                  syncing={tasksQuery.isFetching}
                  onSync={() => tasksQuery.refetch()}
                  categoryMode="vir"
                  onOpenIir={(taskItem) =>
                    syncRouteState({
                      section: 'task-iir',
                      taskId: taskItem._id,
                      taskCategory: selectedTaskCategory,
                    })
                  }
                />
              </div>
            )}

            {currentSection === 'grns' && (
              <div key="grns" className="section-transition">
                <GrnRegisterPanel
                  tasks={inspectorScopedTasks}
                  ncrs={roleScopedNcrs}
                  loading={loading}
                  syncing={tasksQuery.isFetching}
                  onSync={() => tasksQuery.refetch()}
                  onOpenIir={(taskItem) =>
                    syncRouteState({
                      section: 'task-iir',
                      taskId: taskItem._id,
                      taskCategory: selectedTaskCategory,
                    })
                  }
                  onOpenNcrRegister={() => syncRouteState({ section: 'ncrs' })}
                />
              </div>
            )}

            {currentSection === 'dispatches' && (
              <div key="dispatches" className="section-transition">
                <DispatchRegisterPanel
                  tasks={inspectorScopedTasks}
                  currentUser={user}
                  loading={loading}
                  syncing={tasksQuery.isFetching}
                  onSync={() => tasksQuery.refetch()}
                  onApproveDispatchStatus={(taskId, partKey, body) =>
                    runMutation(
                      () => qmsApi.approveVirPartDispatchStatus(taskId, partKey, body),
                      () => ({
                        title: 'Dispatch Status Approved',
                        message: 'Part dispatch update has been recorded and approved.',
                      })
                    )
                  }
                  onOpenIir={(taskItem) =>
                    syncRouteState({
                      section: 'task-iir',
                      taskId: taskItem._id,
                      taskCategory: selectedTaskCategory,
                    })
                  }
                />
              </div>
            )}

            {currentSection === 'dirs' && (
              <div key="dirs" className="section-transition">
                <DashboardPanel
                  ariaLabel="DIR Register Under Construction"
                  title="Under Construction"
                  description="The Daily Inspection / Work Log (DIR) module is currently being upgraded and is temporarily locked."
                />
              </div>
            )}

            {currentSection === 'approvals' && canOpenApprovals && (
              <div key="approvals" className="section-transition">
                <ApprovalsPanel
                  tasks={inspectorScopedTasks}
                  ncrs={roleScopedNcrs}
                  dirs={dirs}
                  currentUser={user}
                  loading={loading}
                  syncing={tasksQuery.isFetching || ncrsQuery.isFetching || dirsQuery.isFetching}
                  onSync={() =>
                    Promise.allSettled([
                      tasksQuery.refetch(),
                      ncrsQuery.refetch(),
                      dirsQuery.refetch(),
                    ])
                  }
                  onOpenIir={(taskItem) =>
                    syncRouteState({
                      section: 'task-iir',
                      taskId: taskItem._id,
                      taskCategory: selectedTaskCategory,
                    })
                  }
                  onOpenNcrs={() => syncRouteState({ section: 'ncrs' })}
                  onOpenDrns={() => syncRouteState({ section: 'drns' })}
                  onOpenDirs={() => syncRouteState({ section: 'dirs' })}
                  onReviewDir={handleReviewDirMutation}
                  onOpenNcrReview={(ncrItem, mode) =>
                    syncRouteState({
                      section: mode === 'drn' ? 'drn-review' : 'ncr-review',
                      ncrId: ncrItem._id,
                    })
                  }
                  onApproveTask={(taskItem, managerReviewNotes) => {
                    const hasIirData = Boolean(
                      taskItem.iirReport &&
                      (taskItem.iirReport.sampledQty > 0 ||
                        taskItem.iirReport.checks?.length > 0)
                    );
                    if (hasIirData) {
                      const rpt = taskItem.iirReport;
                      return runMutation(
                        () =>
                          qmsApi.saveTaskIir(taskItem._id, {
                            action: 'complete',
                            inspectionDate:
                              rpt.inspectionDate || new Date().toISOString().slice(0, 10),
                            sampleCount: rpt.sampleCount || 1,
                            sampledQty: rpt.sampledQty || 0,
                            acceptedQty: rpt.acceptedQty || 0,
                            rejectedQty: rpt.rejectedQty || 0,
                            disposition: rpt.disposition || 'Accepted',
                            ncrNumber: rpt.ncrNumber || '',
                            rejections: rpt.rejections || [],
                            checks: rpt.checks || [],
                            remarks: rpt.remarks || '',
                            managerReviewNotes: managerReviewNotes || '',
                          }),
                        {
                          title: `${taskItem.taskCode} IIR Approved`,
                          message:
                            Number(rpt.rejectedQty || 0) > 0
                              ? `Approved ${taskItem.iirNumber || taskItem.taskCode} for ${rpt.acceptedQty || 0} accepted pcs (${rpt.rejectedQty} rejected pcs remain in NCR).`
                              : `Approved ${taskItem.iirNumber || taskItem.taskCode} (${rpt.acceptedQty || 0} accepted pcs) and marked Complete.`,
                        }
                      );
                    }
                    return runMutation(
                      () =>
                        qmsApi.updateTask(taskItem._id, {
                          status: 'Complete',
                          taskApprovalDecision: 'approve',
                          taskApprovalNotes: managerReviewNotes || '',
                        }),
                      {
                        title: `${taskItem.taskCode} Approved`,
                        message: `Marked "${taskItem.title}" Complete.`,
                      }
                    );
                  }}
                  onReturnTask={(taskItem, managerReviewNotes) => {
                    const rpt = taskItem.iirReport || {};
                    return runMutation(
                      () =>
                        qmsApi.saveTaskIir(taskItem._id, {
                          action: 'return',
                          inspectionDate:
                            rpt.inspectionDate || new Date().toISOString().slice(0, 10),
                          sampleCount: rpt.sampleCount || 1,
                          sampledQty: rpt.sampledQty || 0,
                          acceptedQty: rpt.acceptedQty || 0,
                          rejectedQty: rpt.rejectedQty || 0,
                          disposition: rpt.disposition || '',
                          ncrNumber: '',
                          rejections: rpt.rejections || [],
                          checks: rpt.checks || [],
                          remarks: rpt.remarks || '',
                          managerReviewNotes: managerReviewNotes || '',
                        }),
                      (res) => ({
                        title: `${taskItem.taskCode} Returned`,
                        message:
                          res?.removedNcrCount > 0
                            ? 'Returned IIR to QC Inspector (In Progress) and removed the linked NCR.'
                            : 'Returned IIR to QC Inspector (In Progress).',
                      })
                    );
                  }}
                  onReleaseGrn={(taskItem, managerReviewNotes, releaseOrderNumber = '') => {
                    const meta = getTaskReleaseMeta(taskItem);
                    const cleanOrderNo = String(releaseOrderNumber || meta.refNumber || '').trim();
                    return runMutation(
                      () =>
                        qmsApi.saveTaskIir(taskItem._id, {
                          action: 'close_grn',
                          managerReviewNotes: managerReviewNotes || '',
                          ...(cleanOrderNo
                            ? meta.kind === 'production_order'
                              ? { productionOrderNumber: cleanOrderNo }
                              : meta.kind === 'work_order'
                                ? { workOrderNumber: cleanOrderNo }
                                : { grnNumber: cleanOrderNo }
                            : {}),
                        }),
                      {
                        title: `${taskItem.iirNumber || taskItem.taskCode} · ${meta.closedLabel}`,
                        message:
                          taskItem.splitGroup?.total > 1
                            ? `Closed ${meta.docType} for split batch ${taskItem.splitGroup.batchId} (${taskItem.splitGroup.total} tasks).`
                            : `Approved and closed ${meta.docType} successfully.`,
                      }
                    );
                  }}
                  onReviewNcr={handleReviewNcrMutation}
                />
              </div>
            )}

            {currentSection === 'traceability' && canViewTraceability && (
              <div key="traceability" className="section-transition">
                <TraceabilityPanel
                  tasks={inspectorScopedTasks}
                  ncrs={roleScopedNcrs}
                  loading={loading}
                  onOpenTasks={(taskItem) =>
                    syncRouteState({
                      section: 'tasks',
                      taskCategory: taskItem?.category || '',
                    })
                  }
                  onOpenIir={(taskItem) =>
                    syncRouteState({
                      section: 'task-iir',
                      taskId: taskItem._id,
                      taskCategory: selectedTaskCategory,
                    })
                  }
                  onOpenGrns={() => syncRouteState({ section: 'grns' })}
                  onOpenNcrs={() => syncRouteState({ section: 'ncrs' })}
                  onOpenDrns={() => syncRouteState({ section: 'drns' })}
                  onOpenNcrReview={(ncrItem, mode) =>
                    syncRouteState({
                      section: mode === 'drn' ? 'drn-review' : 'ncr-review',
                      ncrId: ncrItem._id,
                    })
                  }
                />
              </div>
            )}

            {currentSection === 'reports' && (
              <div key="reports" className="section-transition">
                <ReportsPanel
                  user={user}
                  tasks={inspectorScopedTasks}
                  ncrs={roleScopedNcrs}
                  dirs={dirs}
                  complaints={complaints}
                  loading={loading}
                  onOpenIir={(taskItem) =>
                    syncRouteState({
                      section: 'task-iir',
                      taskId: taskItem._id,
                      taskCategory: selectedTaskCategory,
                    })
                  }
                  onOpenNcrReview={(ncrItem, mode) =>
                    syncRouteState({
                      section: mode === 'drn' ? 'drn-review' : 'ncr-review',
                      ncrId: ncrItem._id,
                    })
                  }
                  onOpenComplaint={(cmpItem) =>
                    syncRouteState({
                      section: 'complaint-detail',
                      complaintId: cmpItem._id,
                    })
                  }
                  onOpenDirs={() => syncRouteState({ section: 'dirs' })}
                />
              </div>
            )}

            {currentSection === 'users' && canViewUsers && (
              <div key="users" className="section-transition">
                <UsersPanel
                  items={users}
                  loading={loading}
                  currentUserEmail={user.email}
                  currentUserRole={user.role}
                  canManageUsers={canManageUsers}
                  roleFilter={userFilterRole}
                  currentPage={userPage}
                  onRoleFilterChange={(nextRole) =>
                    syncRouteState({ section: 'users', userRole: nextRole, userPage: 1 })
                  }
                  onPageChange={(nextPage) =>
                    syncRouteState({
                      section: 'users',
                      userRole: userFilterRole,
                      userPage: nextPage,
                    })
                  }
                  onNavigateHome={() => syncRouteState({ section: 'tasks' })}
                  onCreate={(body) =>
                    runMutation(
                      () => qmsApi.createUser(body),
                      {
                        title: 'User added',
                        message: `${body.name} (${body.role}) was created.`,
                      },
                      true
                    )
                  }
                  onUpdate={(id, body) =>
                    runMutation(
                      () => qmsApi.updateUser(id, body),
                      {
                        title: 'User updated',
                        message: `Saved profile updates for ${body.email}.`,
                      },
                      true
                    )
                  }
                  onRoleChange={(id, role) =>
                    runMutation(() => qmsApi.updateUserRole(id, role), {
                      title: 'Role updated',
                      message: `User role changed to ${role}.`,
                    })
                  }
                  onDelete={(id, email) => {
                    setConfirmState({
                      title: 'Remove User',
                      message: `Remove ${email} from Qualiflow? This user will lose workspace access.`,
                      confirmLabel: 'Remove User',
                      onConfirm: () =>
                        runMutation(() => qmsApi.deleteUser(id), {
                          title: 'User removed',
                          message: `${email} was removed.`,
                        }),
                    });
                  }}
                />
              </div>
            )}

            {currentSection === 'rbac' && canManageRbac && (
              <div key="rbac" className="section-transition">
                <RbacMatrixPanel
                  rbacConfig={rbacConfig}
                  loading={loading}
                  onSaveRbac={(permissions) =>
                    runMutation(
                      () => qmsApi.updateRbac(permissions),
                      (res) => {
                        if (res?.data) {
                          queryClient.setQueryData(qmsQueryKey(userCacheScope, 'rbac'), {
                            data: res.data,
                          });
                        }
                        return {
                          title: 'Access Control Updated',
                          message: 'Role permissions saved and synced across active sessions.',
                        };
                      },
                      true
                    )
                  }
                  onResetRbac={() =>
                    runMutation(
                      () => qmsApi.resetRbac(),
                      (res) => {
                        if (res?.data) {
                          queryClient.setQueryData(qmsQueryKey(userCacheScope, 'rbac'), {
                            data: res.data,
                          });
                        }
                        return {
                          title: 'Access Control Reset',
                          message: 'Restored default role permissions across ikin.',
                        };
                      },
                      true
                    )
                  }
                />
              </div>
            )}

            {currentSection === 'masters' && (
              <div key="masters" className="section-transition">
                <MastersPanel
                  currentUser={user}
                  masterData={masterReferencesQuery.data?.data || null}
                  loading={Boolean(
                    loading ||
                      (masterReferencesQuery.isLoading && !masterReferencesQuery.data)
                  )}
                  syncing={masterReferencesQuery.isFetching}
                  realtimeConnected={realtimeConnected}
                  lastSyncedAt={masterReferencesQuery.dataUpdatedAt || 0}
                  onSyncMasters={() => masterReferencesQuery.refetch()}
                  onMutated={() => {
                    lastMutationAtRef.current = Date.now();
                    invalidateBySseScope(queryClient, userCacheScope, 'masters');
                    return masterReferencesQuery.refetch();
                  }}
                />
              </div>
            )}

            {currentSection === 'automation' && canManageAutomation && (
              <div key="automation" className="section-transition">
                <AutomationCenterPanel currentUser={user} />
              </div>
            )}

            {currentSection === 'ai-integrations' && isAdministration && (
              <div key="ai-integrations" className="section-transition">
                <AiIntegrationsPanel currentUser={user} />
              </div>
            )}

            {currentSection === 'db-backup' && isAdministration && (
              <div key="db-backup" className="section-transition">
                <BackupRestorePanel
                  currentUser={user}
                  onDatabaseRestored={async () => {
                    await loadWorkspace(false, { scope: 'workspace' });
                  }}
                />
              </div>
            )}

            {currentSection === 'db-flush' && isAdministration && (
              <div key="db-flush" className="section-transition">
                <AdminFlushPanel
                  user={user}
                  onOpenPassword={() => setShowPasswordModal(true)}
                  onFlushCompleted={async (result) => {
                    await loadWorkspace(false, { silent: true });
                    pushToast({
                      type: 'success',
                      title: 'Database Flush Completed',
                      message: `Removed ${result?.totalDeleted ?? 0} record${result?.totalDeleted === 1 ? '' : 's'
                        }${result?.deletedCounts?.users > 0
                          ? ` (incl. ${result.deletedCounts.users} user account${result.deletedCounts.users === 1 ? '' : 's'
                          })`
                          : ''
                        }. ${result?.preservedUsersCount ?? 0} active user account${result?.preservedUsersCount === 1 ? '' : 's'
                        } remain.`,
                    });
                  }}
                />
              </div>
            )}

            {currentSection === 'complaints' && (
              <div key="complaints" className="section-transition">
                <ComplaintsPanel
                  complaints={complaints}
                  currentUser={user}
                  loading={loading}
                  onOpenRegisterPage={() => syncRouteState({ section: 'complaint-register' })}
                  onOpenComplaint={(item) =>
                    syncRouteState({
                      section: 'complaint-detail',
                      complaintId: item._id,
                    })
                  }
                  onDeleteComplaint={(id, code) => {
                    setConfirmState({
                      title: 'Delete Complaint Record',
                      message: `Delete complaint ${code}? This action cannot be undone.`,
                      confirmLabel: 'Delete Complaint',
                      danger: true,
                      onConfirm: async () => {
                        await runMutation(() => qmsApi.deleteComplaint(id), {
                          title: 'Complaint Deleted',
                          message: `Removed complaint record ${code}.`,
                        });
                      },
                    });
                  }}
                />
              </div>
            )}

            {currentSection === 'complaint-register' && (
              <div key="complaint-register" className="section-transition">
                <ComplaintRegisterPage
                  users={canViewUsers ? users : assignees}
                  complaints={complaints}
                  savedProducts={complaintProducts}
                  onSaveProduct={async (name) => {
                    const res = await qmsApi.createComplaintProduct({ name });
                    if (Array.isArray(res?.data)) {
                      setComplaintProducts(res.data);
                    } else {
                      setComplaintProducts((prev) =>
                        prev.includes(name) ? prev : [...prev, name].sort()
                      );
                    }
                    pushToast({
                      type: 'success',
                      title: 'Product Added',
                      message: `"${name}" saved to the Product catalog dropdown.`,
                    });
                  }}
                  onSubmitComplaint={async (body) => {
                    const result = await runMutation(
                      () => qmsApi.registerComplaint(body),
                      (res) => ({
                        title: 'Complaint Registered',
                        message: `${res?.data?.complaintNumber || 'CMP'} registered for ${res?.data?.deviceModel || body.deviceModel
                          }.`,
                      }),
                      true
                    );
                    if (body.deviceModel) {
                      setComplaintProducts((prev) =>
                        prev.some((p) => p.toLowerCase() === body.deviceModel.toLowerCase())
                          ? prev
                          : [...prev, body.deviceModel].sort()
                      );
                    }
                    return result;
                  }}
                  onBack={() => syncRouteState({ section: 'complaints' })}
                  onOpenComplaint={(item) =>
                    syncRouteState({
                      section: 'complaint-detail',
                      complaintId: item._id,
                    })
                  }
                />
              </div>
            )}

            {currentSection === 'complaint-detail' && (
              <div key={`cmp-${selectedComplaintId}`} className="section-transition">
                <ComplaintDetailPage
                  complaint={complaints.find((item) => item._id === selectedComplaintId) || null}
                  currentUser={user}
                  users={canViewUsers ? users : assignees}
                  loading={loading}
                  onBack={() => syncRouteState({ section: 'complaints' })}
                  onUpdateComplaint={(id, body) =>
                    runMutation(
                      () => qmsApi.updateComplaint(id, body),
                      {
                        title: 'Investigation Saved',
                        message: 'Updated containment, root cause, and CAPA actions.',
                      },
                      true
                    )
                  }
                  onUpdateStatus={(id, body) =>
                    runMutation(
                      () => qmsApi.updateComplaintStatus(id, body),
                      (res) => ({
                        title: `${res?.data?.complaintNumber || 'Complaint'} · ${res?.data?.status || body.status
                          }`,
                        message: `Status changed to ${res?.data?.status || body.status}.`,
                      }),
                      true
                    )
                  }
                  onRouteDepartment={(id, body) =>
                    runMutation(
                      () => qmsApi.routeComplaintDepartment(id, body),
                      (res) => ({
                        title: `Moved to ${body.department}`,
                        message: `Allotted to ${body.assignedToName || body.assignedToEmail} on ${res?.data?.complaintNumber || 'Complaint'
                          }.`,
                      }),
                      true
                    )
                  }
                  onSubmitDepartmentReport={(id, body) =>
                    runMutation(
                      () => qmsApi.submitComplaintDepartmentReport(id, body),
                      {
                        title: 'Department Report Submitted',
                        message: 'Saved department report findings and comments to the complaint case.',
                      },
                      true
                    )
                  }
                  onDeleteComplaint={(id, code) => {
                    setConfirmState({
                      title: 'Delete Complaint Record',
                      message: `Delete complaint ${code}? This action cannot be undone.`,
                      confirmLabel: 'Delete Complaint',
                      danger: true,
                      onConfirm: async () => {
                        await runMutation(() => qmsApi.deleteComplaint(id), {
                          title: 'Complaint Deleted',
                          message: `Removed complaint record ${code}.`,
                        });
                        syncRouteState({ section: 'complaints' });
                      },
                    });
                  }}
                />
              </div>
            )}

            {currentSection === 'announcements' && (
              <div key="announcements" className="section-transition">
                <AnnouncementsPanel
                  user={user}
                  announcements={announcements}
                  loading={loading}
                  onCreateAnnouncement={(body) =>
                    runMutation(
                      () => qmsApi.createAnnouncement(body),
                      (res) => ({
                        title: `${res?.data?.announcementNumber || 'Announcement'} Broadcasted`,
                        message: `"${res?.data?.title || body.title}" published to selected roles.`,
                      }),
                      true
                    )
                  }
                  onUpdateAnnouncement={(id, body) =>
                    runMutation(
                      () => qmsApi.updateAnnouncement(id, body),
                      (res) => ({
                        title: `${res?.data?.announcementNumber || 'Announcement'} Updated`,
                        message: `"${res?.data?.title || body.title}" changes saved.`,
                      }),
                      true
                    )
                  }
                  onAcknowledgeAnnouncement={(annId) =>
                    runMutation(
                      () => qmsApi.acknowledgeAnnouncement(annId),
                      (res) => ({
                        title: `${res?.data?.announcementNumber || 'Announcement'} Acknowledged`,
                        message: 'Saved acknowledgement receipt.',
                      }),
                      true
                    )
                  }
                  onToggleStatus={(item) =>
                    runMutation(
                      () => qmsApi.toggleAnnouncementStatus(item._id, { active: !item.active }),
                      (res) => ({
                        title: `${res?.data?.announcementNumber || 'Announcement'} · ${res?.data?.active ? 'Active' : 'Archived'
                          }`,
                        message: res?.data?.active
                          ? 'Announcement reactivated.'
                          : 'Announcement moved to archive.',
                      }),
                      true
                    )
                  }
                  onDeleteAnnouncement={(item) => {
                    setConfirmState({
                      title: 'Delete Announcement',
                      message: `Delete ${item.announcementNumber} ("${item.title}")? This cannot be undone.`,
                      confirmLabel: 'Delete Announcement',
                      danger: true,
                      onConfirm: () =>
                        runMutation(() => qmsApi.deleteAnnouncement(item._id), {
                          title: 'Announcement Deleted',
                          message: `Removed ${item.announcementNumber}.`,
                        }),
                    });
                  }}
                />
              </div>
            )}

            {currentSection === 'support' && (
              <div key="support" className="section-transition">
                <SupportPanel
                  user={user}
                  tickets={supportTickets}
                  loading={loading}
                  onCreateTicket={(body) =>
                    runMutation(
                      () => qmsApi.createSupportTicket(body),
                      (res) => ({
                        title: 'Support Ticket Submitted',
                        message: `${res?.data?.ticketNumber || 'Ticket'} sent to ${res?.data?.audience || body.audience
                          } Support.`,
                      }),
                      true
                    )
                  }
                  onReplyTicket={(id, body) =>
                    runMutation(
                      () => qmsApi.replySupportTicket(id, body),
                      {
                        title: 'Reply Sent',
                        message: 'Your response was added to the support thread.',
                      },
                      true
                    )
                  }
                  onUpdateStatus={(id, body) =>
                    runMutation(
                      () => qmsApi.updateSupportTicketStatus(id, body),
                      (res) => ({
                        title: `${res?.data?.ticketNumber || 'Ticket'} · ${res?.data?.status || body.status}`,
                        message: `Ticket status updated to ${res?.data?.status || body.status}.`,
                      }),
                      true
                    )
                  }
                />
              </div>
            )}

            {currentSection === 'profile' && (
              <div key="profile" className="section-transition">
                <section className="panel" aria-label="My Account">
                  <div className="panel-header">
                    <div>
                      <h2>My Account</h2>
                      <p className="panel-subtitle">
                        Your active Qualiflow profile, assigned RBAC role, and login methods.
                      </p>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      {loading && <SyncStatusBadge label="Syncing profile..." />}
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={loading}
                        onClick={() => setShowPasswordModal(true)}
                      >
                        {user.hasPassword ? 'Update Password' : 'Set Password'}
                      </button>
                    </div>
                  </div>

                  {loading ? (
                    <ProfileSkeletonCards />
                  ) : (
                    <>
                      <div className="kpi-grid" style={{ marginBottom: 18 }}>
                        <div className="kpi-card">
                          <div className="kpi-label">User Name</div>
                          <div className="kpi-value" style={{ fontSize: '1.2rem' }}>{user.name}</div>
                          <div className="kpi-sub">{user.email}</div>
                        </div>
                        <div className="kpi-card">
                          <div className="kpi-label">Assigned Role</div>
                          <div className="kpi-value" style={{ fontSize: '1.2rem' }}>{user.role}</div>
                          <div className="kpi-sub">{user.designation || 'Quality Team'}</div>
                        </div>
                        <div className="kpi-card">
                          <div className="kpi-label">Login Access</div>
                          <div className="kpi-value" style={{ fontSize: '1.2rem' }}>
                            {user.hasPassword ? 'Email + Google' : 'Google OAuth'}
                          </div>
                          <div className="kpi-sub">
                            {user.dateOfJoining
                              ? `Joined ${String(user.dateOfJoining).slice(0, 10)}`
                              : 'Dual login supported'}
                          </div>
                        </div>
                      </div>

                      <div className="pwa-account-card">
                        <div className="pwa-account-meta">
                          <div className="pwa-account-title-row">
                            <h3>IKIN QMS App (PWA)</h3>
                            <span
                              className={`pwa-mode-badge ${
                                pwa.isStandalone ? 'is-installed' : 'is-browser'
                              }`}
                            >
                              {pwa.isStandalone ? 'Installed App · Standalone' : 'Browser Session'}
                            </span>
                          </div>
                          <p>
                            {`Version v${pwa.appVersion} (${pwa.appCommit}) · `}
                            {pwa.isOnline
                              ? pwa.needRefresh
                                ? 'New version ready to activate.'
                                : 'Connected with live real-time sync.'
                              : 'Currently offline — live data sync is paused.'}
                          </p>
                        </div>

                        <div className="pwa-account-actions">
                          {!pwa.isStandalone && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={handleInstallAppClick}
                            >
                              Install App
                            </button>
                          )}

                          {pwa.needRefresh ? (
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => applyPwaUpdate()}
                            >
                              Reload to Update
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn"
                              disabled={pwa.checkingUpdate || !pwa.isOnline}
                              onClick={async () => {
                                const hasUpdate = await checkForPwaUpdate();
                                if (!hasUpdate) {
                                  pushToast({
                                    type: 'info',
                                    title: 'Up to Date',
                                    message: `IKIN QMS v${pwa.appVersion} is the latest version.`,
                                  });
                                }
                              }}
                            >
                              {pwa.checkingUpdate ? 'Checking...' : 'Check for Updates'}
                            </button>
                          )}

                          <button
                            type="button"
                            className="btn"
                            onClick={() => setShowPwaModal(true)}
                          >
                            Android &amp; Windows Guide
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </section>
              </div>
            )}
            </Suspense>
        </WorkspaceShell>

        {showPwaModal && (
          <PwaInstallModal pwa={pwa} onClose={() => setShowPwaModal(false)} />
        )}

        {showPasswordModal && (
          <PasswordModal
            user={user}
            onSave={handleSavePassword}
            onClose={() => setShowPasswordModal(false)}
          />
        )}

        {confirmState && (
          <ConfirmModal
            title={confirmState.title}
            message={confirmState.message}
            confirmLabel={confirmState.confirmLabel}
            busy={confirmBusy}
            onConfirm={handleConfirmAction}
            onCancel={() => setConfirmState(null)}
          />
        )}
          <ConfirmDialog />
        </div>
      </>
    );
  }

  return (
    <>
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      <PdfPreviewModal />
      {viewContent}
      {loginFlow && (
        <LoginWorkspaceLoader
          loginFlow={loginFlow}
          user={user}
          profileSynced={loginProfileSynced}
          workspaceSynced={loginWorkspaceSynced}
          stats={{
            tasksCount: tasks.length,
            ncrsCount: ncrs.length,
            complaintsCount: complaints.length,
            canViewTasks,
            realtimeConnected,
          }}
          onComplete={handleLoginTransitionComplete}
        />
      )}
    </>
  );
}
