import { useCallback, useEffect, useRef, useState } from 'react';
import { getEventsStreamUrl, getStoredToken, qmsApi, setStoredToken } from './api/client.js';
import { buildAppUrl, getPageTitle, parseAppRoute } from './utils/router.js';
import { canApproveSubmittedIir } from './utils/taskAccess.js';
import { subscribeToast } from './utils/toastBus.js';
import LoginScreen from './components/LoginScreen.jsx';
import PasswordModal from './components/PasswordModal.jsx';
import ConfirmModal from './components/ConfirmModal.jsx';
import ToastStack from './components/ToastStack.jsx';
import Navbar from './components/Navbar.jsx';
import Sidebar from './components/Sidebar.jsx';
import TasksPanel from './components/TasksPanel.jsx';
import TaskIirPage from './components/TaskIirPage.jsx';
import ApprovalsPanel from './components/ApprovalsPanel.jsx';
import TraceabilityPanel from './components/TraceabilityPanel.jsx';
import NcrPanel from './components/NcrPanel.jsx';
import DrnPanel from './components/DrnPanel.jsx';
import NcrReviewPage from './components/NcrReviewPage.jsx';
import IirRegisterPanel from './components/IirRegisterPanel.jsx';
import GrnRegisterPanel from './components/GrnRegisterPanel.jsx';
import DirPanel from './components/DirPanel.jsx';
import UsersPanel from './components/UsersPanel.jsx';
import RbacMatrixPanel from './components/RbacMatrixPanel.jsx';
import {
  DefaultLoader,
  ProfileSkeletonCards,
  SyncStatusBadge,
} from './components/SkeletonLoaders.jsx';

const DEFAULT_LOADER_MIN_MS = 1400;

async function waitRemainingTime(startedAt, minimumMs) {
  if (!minimumMs || minimumMs <= 0) return;
  const elapsed = Date.now() - startedAt;
  const remaining = minimumMs - elapsed;
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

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
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [confirmState, setConfirmState] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [activeSection, setActiveSection] = useState(
    initialRoute.current.section === 'default' || initialRoute.current.section === 'login'
      ? 'tasks'
      : initialRoute.current.section
  );
  const [selectedTaskCategory, setSelectedTaskCategory] = useState(
    initialRoute.current.taskCategory
  );
  const [selectedTaskId, setSelectedTaskId] = useState(initialRoute.current.taskId || '');
  const [selectedNcrId, setSelectedNcrId] = useState(initialRoute.current.ncrId || '');
  const [userFilterRole, setUserFilterRole] = useState(initialRoute.current.userRole);
  const [userPage, setUserPage] = useState(initialRoute.current.userPage);

  const [health, setHealth] = useState({ status: 'checking', database: 'unknown' });
  const [tasks, setTasks] = useState([]);
  const [ncrs, setNcrs] = useState([]);
  const [dirs, setDirs] = useState([]);
  const [users, setUsers] = useState([]);
  const [assignees, setAssignees] = useState([]);
  const [rbacConfig, setRbacConfig] = useState(null);
  const [error, setError] = useState('');
  const [toasts, setToasts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const timersRef = useRef(new Map());
  const lastToastRef = useRef({ key: '', at: 0 });
  const workspaceLoadIdRef = useRef(0);
  const lastSyncAtRef = useRef(0);
  const lastMutationAtRef = useRef(0);
  const silentSyncInFlightRef = useRef(false);
  const silentSyncTimerRef = useRef(null);

  const userId = user?.id || '';
  const canViewUsers = Boolean(user?.permissions?.users?.view);
  const canManageUsers = Boolean(user?.permissions?.users?.manage);
  const canManageRbac = Boolean(
    user?.permissions?.rbac?.manage || user?.permissions?.rbac?.view
  );
  const canCreateTasks = Boolean(user?.permissions?.tasks?.create);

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

  const resolveLandingRoute = useCallback((authedUser) => {
    const canViewUsersRole = Boolean(authedUser?.permissions?.users?.view);
    const canRbacRole = Boolean(
      authedUser?.permissions?.rbac?.manage || authedUser?.permissions?.rbac?.view
    );
    const intended = intendedRouteRef.current;
    intendedRouteRef.current = null;

    if (intended && intended.section !== 'login' && intended.section !== 'default') {
      const allowedSection =
        (!canViewUsersRole && intended.section === 'users') ||
        (!canRbacRole && intended.section === 'rbac')
          ? 'tasks'
          : intended.section;
      return {
        section: allowedSection,
        taskId: intended.taskId || '',
        taskCategory: intended.taskCategory || '',
        userRole: intended.userRole || '',
        userPage: intended.userPage || 1,
      };
    }

    return {
      section: canViewUsersRole ? 'users' : 'tasks',
      taskId: '',
      taskCategory: '',
      userRole: '',
      userPage: 1,
    };
  }, []);

  const loadWorkspace = useCallback(
    async (
      showRefreshToast = false,
      { minimumMs = DEFAULT_LOADER_MIN_MS, silent = false } = {}
    ) => {
      if (!userId) return;

      const loadId = ++workspaceLoadIdRef.current;
      const startedAt = Date.now();
      setError('');
      if (!silent) {
        setLoading(true);
      }

      try {
        let healthRes = await qmsApi.getHealth();
        if (workspaceLoadIdRef.current !== loadId) return;
        if (healthRes.database !== 'connected') {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          if (workspaceLoadIdRef.current !== loadId) return;
          healthRes = await qmsApi.getHealth();
          if (workspaceLoadIdRef.current !== loadId) return;
        }
        setHealth(healthRes);

        let tasksRes = null;
        let ncrsRes = null;
        let dirsRes = null;
        let usersRes = null;
        let assigneesRes = null;
        let rbacRes = null;
        let meRes = null;
        if (healthRes.database === 'connected') {
          const taskReq = qmsApi.listTasks();
          const ncrReq = qmsApi.listNcrs().catch(() => ({ data: [] }));
          const dirReq = qmsApi.listDirs().catch(() => ({ data: [] }));
          const meReq = qmsApi.getMe().catch(() => null);
          const peopleReq = canViewUsers
            ? qmsApi.listUsers()
            : canCreateTasks
              ? qmsApi.listAssignees()
              : Promise.resolve(null);
          const rbacReq = canManageRbac ? qmsApi.getRbac().catch(() => null) : Promise.resolve(null);
          const [tRes, nRes, dRes, pRes, rRes, mRes] = await Promise.all([
            taskReq,
            ncrReq,
            dirReq,
            peopleReq,
            rbacReq,
            meReq,
          ]);
          tasksRes = tRes;
          ncrsRes = nRes;
          dirsRes = dRes;
          rbacRes = rRes;
          meRes = mRes;
          if (canViewUsers) {
            usersRes = pRes;
          } else if (canCreateTasks) {
            assigneesRes = pRes;
          }
          if (workspaceLoadIdRef.current !== loadId) return;
        }

        if (!silent && minimumMs > 0) {
          await waitRemainingTime(startedAt, minimumMs);
          if (workspaceLoadIdRef.current !== loadId) return;
        }

        if (meRes?.data?.user) {
          const latestUser = meRes.data.user;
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
        }
        if (tasksRes) {
          setTasks(tasksRes.data || []);
        }
        if (ncrsRes) {
          setNcrs(ncrsRes.data || []);
        }
        if (dirsRes) {
          setDirs(dirsRes.data || []);
        }
        if (usersRes) {
          setUsers(usersRes.data || []);
        }
        if (assigneesRes) {
          setAssignees(assigneesRes.data || []);
        }
        if (rbacRes?.data) {
          setRbacConfig(rbacRes.data);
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
        if (workspaceLoadIdRef.current !== loadId) return;
        if (err.status === 401) {
          setUser(null);
          return;
        }
        if (!silent && minimumMs > 0) {
          await waitRemainingTime(startedAt, minimumMs);
          if (workspaceLoadIdRef.current !== loadId) return;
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
      } finally {
        if (workspaceLoadIdRef.current === loadId && !silent) {
          setLoading(false);
        }
      }
    },
    [userId, canViewUsers, canManageRbac, canCreateTasks, pushToast]
  );

  useEffect(() => {
    if (!userId || loading) return;
    if (health.status === 'checking' || health.database === 'connected') return;
    const retryTimer = setTimeout(() => {
      loadWorkspace(false, { minimumMs: 0, silent: true });
    }, 4000);
    return () => clearTimeout(retryTimer);
  }, [userId, loading, health.status, health.database, loadWorkspace]);

  const triggerSilentSync = useCallback(async () => {
    if (!userId || silentSyncInFlightRef.current) return;
    silentSyncInFlightRef.current = true;
    try {
      await loadWorkspace(false, { minimumMs: 0, silent: true });
    } finally {
      silentSyncInFlightRef.current = false;
    }
  }, [userId, loadWorkspace]);

  // Realtime SSE stream + automatic reconnect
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
    const markConnected = () => setRealtimeConnected(true);
    const handleQmsUpdate = () => {
      if (Date.now() - lastMutationAtRef.current < 450) return;
      if (silentSyncTimerRef.current) {
        clearTimeout(silentSyncTimerRef.current);
      }
      silentSyncTimerRef.current = setTimeout(() => {
        silentSyncTimerRef.current = null;
        triggerSilentSync();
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

  // Focus / visibility refresh + 10s fallback polling when tab is active
  useEffect(() => {
    if (!userId) return undefined;

    function syncOnReturn() {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncAtRef.current > 1500) {
        triggerSilentSync();
      }
    }

    window.addEventListener('focus', syncOnReturn);
    document.addEventListener('visibilitychange', syncOnReturn);
    const fallbackPoll = setInterval(() => {
      if (document.visibilityState === 'visible') {
        triggerSilentSync();
      }
    }, 10000);

    return () => {
      window.removeEventListener('focus', syncOnReturn);
      document.removeEventListener('visibilitychange', syncOnReturn);
      clearInterval(fallbackPoll);
    };
  }, [userId, triggerSilentSync]);

  const syncRouteState = useCallback(
    (nextState, { replace = false } = {}) => {
      const targetSection =
        !canManageUsers && (nextState.section === 'users' || nextState.section === 'rbac')
          ? 'tasks'
          : nextState.section;

      const resolved = {
        section: targetSection,
        taskId: nextState.taskId ?? '',
        ncrId: nextState.ncrId ?? '',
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
          resolved.ncrId !== selectedNcrId);

      setActiveSection(resolved.section);
      setSelectedTaskId(resolved.taskId);
      setSelectedNcrId(resolved.ncrId);
      setSelectedTaskCategory(resolved.taskCategory);
      setUserFilterRole(resolved.userRole);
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

      if (
        isSectionChange &&
        userId &&
        resolved.section !== 'task-iir' &&
        resolved.section !== 'ncr-review' &&
        resolved.section !== 'drn-review'
      ) {
        loadWorkspace(false, { minimumMs: 500 });
      }
    },
    [
      canManageUsers,
      activeSection,
      selectedTaskCategory,
      selectedTaskId,
      selectedNcrId,
      userId,
      loadWorkspace,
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
        nextSection = canViewUsers ? 'users' : 'tasks';
      }
      if (
        (!canViewUsers && nextSection === 'users') ||
        (!canManageRbac && nextSection === 'rbac')
      ) {
        nextSection = 'tasks';
      }

      setActiveSection(nextSection);
      setSelectedTaskId(parsed.taskId || '');
      setSelectedTaskCategory(parsed.taskCategory);
      setUserFilterRole(parsed.userRole);
      setUserPage(parsed.userPage);
      document.title = getPageTitle(nextSection, parsed.taskCategory);
      loadWorkspace(false, { minimumMs: DEFAULT_LOADER_MIN_MS });
    }

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [user, canViewUsers, canManageRbac, loadWorkspace]);

  // Keep /login URL when unauthenticated after initial auth check
  useEffect(() => {
    if (authChecking) return;
    if (!user) {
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
      const startedAt = Date.now();
      let authed = false;
      try {
        const [healthRes, configRes] = await Promise.all([
          qmsApi.getHealth(),
          qmsApi.getAuthConfig(),
        ]);
        if (!active) return;
        setHealth(healthRes);
        setAuthConfig(configRes.data);

        if (getStoredToken()) {
          const meRes = await qmsApi.getMe();
          if (!active) return;
          const authedUser = meRes.data.user;
          authed = true;
          setUser(authedUser);

          const landing = resolveLandingRoute(authedUser);
          setActiveSection(landing.section);
          setSelectedTaskId(landing.taskId || '');
          setSelectedTaskCategory(landing.taskCategory);
          setUserFilterRole(landing.userRole);
          setUserPage(landing.userPage);
          const landingUrl = buildAppUrl(landing);
          if (`${window.location.pathname}${window.location.search}` !== landingUrl) {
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
        if (!authed) {
          await waitRemainingTime(startedAt, DEFAULT_LOADER_MIN_MS);
        }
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

  useEffect(() => {
    if (userId) {
      loadWorkspace(false, { minimumMs: DEFAULT_LOADER_MIN_MS });
    }
  }, [userId, loadWorkspace]);

  const applyAuthenticatedUser = useCallback(
    (authedUser) => {
      setLoading(true);
      setUser(authedUser);
      const landing = resolveLandingRoute(authedUser);
      setActiveSection(landing.section);
      setSelectedTaskId(landing.taskId || '');
      setSelectedTaskCategory(landing.taskCategory);
      setUserFilterRole(landing.userRole);
      setUserPage(landing.userPage);
      window.history.replaceState(landing, '', buildAppUrl(landing));
      document.title = getPageTitle(landing.section, landing.taskCategory);
    },
    [resolveLandingRoute]
  );

  const handleGoogleCredential = useCallback(
    async (googlePayload) => {
      setError('');
      setAuthSubmitting(true);
      try {
        const res = await qmsApi.loginGoogle(googlePayload);
        setStoredToken(res.data.token);
        applyAuthenticatedUser(res.data.user);
        pushToast({
          type: 'success',
          title: 'Signed in with Google',
          message: `Welcome, ${res.data.user.name}.`,
        });
      } catch (err) {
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
      try {
        const res = await qmsApi.loginPassword({ email, password });
        setStoredToken(res.data.token);
        applyAuthenticatedUser(res.data.user);
        pushToast({
          type: 'success',
          title: 'Logged in',
          message: `Welcome back, ${res.data.user.name}.`,
        });
      } catch (err) {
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

  function handleSignOut() {
    workspaceLoadIdRef.current += 1;
    setLoading(false);
    setStoredToken('');
    setUser(null);
    setTasks([]);
    setNcrs([]);
    setDirs([]);
    setUsers([]);
    setAssignees([]);
    setRbacConfig(null);
    setSelectedTaskId('');
    setSelectedTaskCategory('');
    setUserFilterRole('');
    setUserPage(1);
    setActiveSection('tasks');
    setShowPasswordModal(false);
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

  async function runMutation(action, toastMeta, rethrow = false) {
    setError('');
    try {
      const result = await action();
      lastMutationAtRef.current = Date.now();
      await loadWorkspace(false, { silent: true, minimumMs: 0 });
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

  if (authChecking) {
    return (
      <DefaultLoader
        label="Loading ikin QMS..."
        sublabel="Checking session and syncing workspace configuration"
      />
    );
  }

  if (!user) {
    return (
      <>
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
        <LoginScreen
          authConfig={authConfig}
          error={error}
          submitting={authSubmitting}
          onGoogleCredential={handleGoogleCredential}
          onPasswordSubmit={handlePasswordSubmit}
        />
      </>
    );
  }

  const dbConnected = health.database === 'connected';
  const canApprove = Boolean(
    user?.permissions?.approvals?.approve ??
      ['QC Manager', 'Administration'].includes(user?.role)
  );
  const canViewTraceability = Boolean(
    user?.permissions?.traceability?.view ?? canApprove
  );
  const currentUserEmail = String(user?.email || '').trim().toLowerCase();
  const ncrReviewCount = ncrs.filter((item) =>
    ['Review', 'Pending Approval'].includes(item.status)
  ).length;
  const drnCount = ncrs.filter(
    (item) => Boolean(item.drnNumber) || item.status === 'DRN Issued'
  ).length;
  const isInspectionRecord = (item) =>
    Boolean(item.iirNumber) ||
    Boolean(
      item.iirReport &&
        (item.iirReport.sampledQty > 0 || item.iirReport.checks?.length > 0)
    );
  const iirCount = tasks.filter(
    (item) => item.category === 'Inward Inspection' && isInspectionRecord(item)
  ).length;
  const firCount = tasks.filter(
    (item) => item.category === 'Device Inspection' && isInspectionRecord(item)
  ).length;
  const virCount = tasks.filter(
    (item) => item.category === 'Vendor-line Inspection' && isInspectionRecord(item)
  ).length;
  const totalInspectionCount = iirCount + firCount + virCount;
  const grnCount = tasks.filter((item) => {
    const d = item.details || {};
    const hasGrnRef = Boolean(String(d.grnNumber || d.poOrGrnNumber || '').trim());
    const grnClosed = Boolean(item.iirReport?.grnClosed);
    return (
      hasGrnRef ||
      grnClosed ||
      (item.category === 'Inward Inspection' && Boolean(item.iirNumber || item.iirReport))
    );
  }).length;
  const taskApprovalsPendingCount = tasks.filter(
    (item) =>
      Boolean(item.requiresTaskApproval) ||
      Boolean(!item.iirNumber && !item.iirReport && item.status === 'Review')
  ).length;
  const ncrByTaskIdMap = new Map(ncrs.filter((n) => n.taskId).map((n) => [n.taskId, n]));
  const iirToGrnPending = canApprove
    ? tasks.filter((item) => {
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
  const iirApprovalsPending = tasks.filter(
    (item) =>
      Boolean(item.iirNumber || item.iirReport) &&
      item.status === 'Review' &&
      canApproveSubmittedIir(item, user)
  ).length;
  const hasAssignedIirApprovals = iirApprovalsPending > 0;
  const canOpenApprovals = canApprove || hasAssignedIirApprovals;
  const openGrnNcrs = canApprove ? ncrs.filter((item) => !item.grnClosed).length : 0;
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
  const approvalsCount = canApprove
    ? taskApprovalsPendingCount +
      iirToGrnPending +
      iirApprovalsPending +
      openGrnNcrs +
      pendingDirApprovalsCount
    : iirApprovalsPending;

  function handleReviewDirMutation(dirId, body) {
    return runMutation(
      () => qmsApi.reviewDir(dirId, body),
      (res) => ({
        title: `${res?.data?.dirNumber || 'DIR'} · ${
          body.action === 'approve'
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
        title: `${res?.data?.ncrNumber || 'NCR'} · ${
          body.action === 'save_capa'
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
    (!canViewUsers && activeSection === 'users') ||
    (!canManageRbac && activeSection === 'rbac') ||
    (!canOpenApprovals && activeSection === 'approvals') ||
    (!canViewTraceability && activeSection === 'traceability')
      ? 'tasks'
      : activeSection;

  const navActiveSection =
    currentSection === 'task-iir'
      ? 'tasks'
      : currentSection === 'ncr-review'
        ? 'ncrs'
        : currentSection === 'drn-review'
          ? 'drns'
          : currentSection;

  return (
    <div className="app-frame">
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      <Navbar
        user={user}
        health={health}
        loading={loading}
        realtimeConnected={realtimeConnected}
        activeSection={navActiveSection}
        ncrReviewCount={ncrReviewCount}
        drnCount={drnCount}
        iirCount={iirCount}
        firCount={firCount}
        virCount={virCount}
        grnCount={grnCount}
        dirCount={dirs.length}
        dirPendingCount={dirPendingCount}
        approvalsCount={approvalsCount}
        canOpenApprovals={canOpenApprovals}
        onSelectSection={(sec) => syncRouteState({ section: sec })}
        onSelectTaskCategory={(cat) =>
          syncRouteState({ section: 'tasks', taskCategory: cat })
        }
        onRefresh={() => loadWorkspace(true)}
        onOpenPassword={() => setShowPasswordModal(true)}
        onSignOut={handleSignOut}
      />

      <div className="workspace-layout">
        <Sidebar
          user={user}
          loading={loading}
          activeSection={navActiveSection}
          onSelectSection={(sec) => syncRouteState({ section: sec })}
          onOpenPassword={() => setShowPasswordModal(true)}
          onSignOut={handleSignOut}
          usersCount={users.length}
          tasksCount={tasks.length}
          ncrReviewCount={ncrReviewCount}
          drnCount={drnCount}
          iirCount={iirCount}
          firCount={firCount}
          virCount={virCount}
          grnCount={grnCount}
          dirCount={dirs.length}
          dirPendingCount={dirPendingCount}
          approvalsCount={approvalsCount}
          canOpenApprovals={canOpenApprovals}
        />

        <main className="workspace-main">
          {error && (
            <div className="alert" role="alert">
              {error}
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

          {!loading && !dbConnected && (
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

          {currentSection === 'tasks' && (
            <div key="tasks" className="section-transition">
              <TasksPanel
                items={tasks}
                ncrs={ncrs}
                users={canViewUsers ? users : assignees}
                currentUser={user}
                loading={loading}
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
                onAccept={(taskItem) =>
                  runMutation(() => qmsApi.acceptTask(taskItem._id), (res) => ({
                    title: 'Task accepted',
                    message: res?.data?.iirNumber
                      ? `Accepted ${taskItem.taskCode} · Assigned ${res.data.iirNumber}.`
                      : `Accepted ${taskItem.taskCode}. You can now complete the IIR.`,
                  }))
                }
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
                          message: `Permanently force delete ${count} selected task${
                            count === 1 ? '' : 's'
                          } (${selectedCodes.join(', ')}${suffix}) regardless of status/acceptance, along with any linked NCR or DRN records? This cannot be undone.`,
                          confirmLabel: `Force Delete (${count})`,
                          danger: true,
                          onConfirm: async () => {
                            await runMutation(
                              () => qmsApi.forceDeleteTasks(selectedIds),
                              (res) => ({
                                title: `Force deleted ${res?.deletedCount || count} task${
                                  (res?.deletedCount || count) === 1 ? '' : 's'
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
                ncrs={ncrs}
                currentUser={user}
                permissions={user.permissions?.tasks}
                loading={loading}
                onBack={() =>
                  syncRouteState({ section: 'tasks', taskCategory: selectedTaskCategory })
                }
                onAccept={(taskItem) =>
                  runMutation(() => qmsApi.acceptTask(taskItem._id), (res) => ({
                    title: 'Task accepted',
                    message: res?.data?.iirNumber
                      ? `Accepted ${taskItem.taskCode} · Assigned ${res.data.iirNumber}.`
                      : `Accepted ${taskItem.taskCode}. You can now complete the IIR.`,
                  }))
                }
                onOpenNcrs={() => syncRouteState({ section: 'ncrs' })}
                onSaveIir={(taskId, body) =>
                  runMutation(
                    () => qmsApi.saveTaskIir(taskId, body),
                    (res) => {
                      const createdNcrNum = res?.ncr?.ncrNumber;
                      if (res?.data?.status === 'Complete') {
                        return {
                          title: 'IIR Approved & Completed',
                          message: createdNcrNum
                            ? `Completed IIR and approved ${createdNcrNum}.`
                            : 'Inspection report approved and marked Complete.',
                        };
                      }
                      if (res?.data?.status === 'Review') {
                        return {
                          title: createdNcrNum
                            ? `NCR ${createdNcrNum} Created · Sent to Review`
                            : 'Sent to QC Manager Review',
                          message: createdNcrNum
                            ? `Created ${createdNcrNum} for rejected qty and routed IIR + NCR to QC Manager review.`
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
                        title: 'IIR Draft Saved',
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
                items={ncrs}
                currentUser={user}
                loading={loading}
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
                items={ncrs}
                loading={loading}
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
                tasks={tasks}
                ncrs={ncrs}
                loading={loading}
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
                tasks={tasks}
                ncrs={ncrs}
                loading={loading}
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
                tasks={tasks}
                ncrs={ncrs}
                loading={loading}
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
                tasks={tasks}
                ncrs={ncrs}
                loading={loading}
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

          {currentSection === 'dirs' && (
            <div key="dirs" className="section-transition">
              <DirPanel
                dirs={dirs}
                users={canViewUsers ? users : assignees}
                currentUser={user}
                loading={loading}
                onSaveDir={(dirId, body) =>
                  runMutation(
                    () => (dirId ? qmsApi.updateDir(dirId, body) : qmsApi.createDir(body)),
                    (res) => ({
                      title: `${res?.data?.dirNumber || 'DIR'} · ${
                        body.action === 'submit' ? 'Submitted for Approval' : 'Draft Saved'
                      }`,
                      message:
                        body.action === 'submit'
                          ? `Submitted ${res?.data?.dirNumber || 'Daily Work Log'} for QC Manager approval.`
                          : `Saved Daily Work Log draft for ${body.reportDate}.`,
                    }),
                    true
                  )
                }
                onRequestEdit={(dirId, body) =>
                  runMutation(
                    () => qmsApi.requestDirEdit(dirId, body),
                    (res) => ({
                      title: `${res?.data?.dirNumber || 'DIR'} · Edit Requested`,
                      message: 'Edit permission request sent to QC Manager / Administration.',
                    }),
                    true
                  )
                }
                onReviewDir={handleReviewDirMutation}
                onDeleteDir={(dirDoc, onDone) => {
                  if (!dirDoc?._id) return;
                  const adminForce =
                    user?.role === 'Administration' && dirDoc.status !== 'Draft';
                  setConfirmState({
                    title: adminForce
                      ? `Force Delete ${dirDoc.dirNumber}`
                      : `Delete ${dirDoc.dirNumber}`,
                    message: adminForce
                      ? `Permanently force delete ${dirDoc.dirNumber} (${dirDoc.reportDate} · ${dirDoc.staffName}, status: ${dirDoc.status})? This cannot be undone.`
                      : `Delete Daily Inspection Report ${dirDoc.dirNumber} (${dirDoc.reportDate} · ${dirDoc.staffName})? This cannot be undone.`,
                    confirmLabel: adminForce ? 'Force Delete DIR' : 'Delete DIR',
                    danger: true,
                    onConfirm: async () => {
                      await runMutation(() => qmsApi.deleteDir(dirDoc._id), {
                        title: adminForce
                          ? `${dirDoc.dirNumber} Force Deleted`
                          : `${dirDoc.dirNumber} Deleted`,
                        message: `Removed Daily Work Log ${dirDoc.dirNumber}.`,
                      });
                      onDone?.();
                    },
                  });
                }}
                onForceDeleteDirs={
                  user?.role === 'Administration'
                    ? (selectedIds, onDone) => {
                        const count = Array.isArray(selectedIds) ? selectedIds.length : 0;
                        if (count === 0) return;
                        const selectedNumbers = dirs
                          .filter((d) => selectedIds.includes(d._id))
                          .map((d) => d.dirNumber)
                          .slice(0, 6);
                        const suffix = count > 6 ? `, +${count - 6} more` : '';
                        setConfirmState({
                          title: `Force Delete ${count} DIR${count === 1 ? '' : 's'}`,
                          message: `Permanently force delete ${count} selected Daily Inspection Report${
                            count === 1 ? '' : 's'
                          } (${selectedNumbers.join(', ')}${suffix}) regardless of approval status? This cannot be undone.`,
                          confirmLabel: `Force Delete ${count} DIR${count === 1 ? '' : 's'}`,
                          danger: true,
                          onConfirm: async () => {
                            await runMutation(
                              () => qmsApi.forceDeleteDirs(selectedIds),
                              (res) => ({
                                title: `Force deleted ${res?.deletedCount || count} DIR${
                                  (res?.deletedCount || count) === 1 ? '' : 's'
                                }`,
                                message:
                                  res?.message ||
                                  `Removed ${count} selected Daily Inspection Report${
                                    count === 1 ? '' : 's'
                                  }.`,
                              })
                            );
                            onDone?.();
                          },
                        });
                      }
                    : undefined
                }
              />
            </div>
          )}

          {currentSection === 'approvals' && canOpenApprovals && (
            <div key="approvals" className="section-transition">
              <ApprovalsPanel
                tasks={tasks}
                ncrs={ncrs}
                dirs={dirs}
                currentUser={user}
                loading={loading}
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
                  if (taskItem.requiresTaskApproval && taskItem.status !== 'Review') {
                    return runMutation(
                      () =>
                        qmsApi.updateTask(taskItem._id, {
                          taskApprovalDecision: 'approve',
                          taskApprovalNotes: managerReviewNotes || '',
                        }),
                      {
                        title: `${taskItem.taskCode} Task Approved`,
                        message: `Approved "${taskItem.title}" for execution.`,
                      }
                    );
                  }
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
                onReleaseGrn={(taskItem, managerReviewNotes) =>
                  runMutation(
                    () =>
                      qmsApi.saveTaskIir(taskItem._id, {
                        action: 'close_grn',
                        managerReviewNotes: managerReviewNotes || '',
                      }),
                    {
                      title: `${taskItem.iirNumber || taskItem.taskCode} · GRN Closed`,
                      message:
                        taskItem.splitGroup?.total > 1
                          ? `Closed GRN for split batch ${taskItem.splitGroup.batchId} (${taskItem.splitGroup.total} tasks).`
                          : 'Approved IIR and closed GRN successfully.',
                    }
                  )
                }
                onReviewNcr={handleReviewNcrMutation}
              />
            </div>
          )}

          {currentSection === 'traceability' && canViewTraceability && (
            <div key="traceability" className="section-transition">
              <TraceabilityPanel
                tasks={tasks}
                ncrs={ncrs}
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
                      if (res?.data) setRbacConfig(res.data);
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
                      if (res?.data) setRbacConfig(res.data);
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
                  <div className="kpi-grid" style={{ marginBottom: 0 }}>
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
                )}
              </section>
            </div>
          )}
        </main>
      </div>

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
    </div>
  );
}
