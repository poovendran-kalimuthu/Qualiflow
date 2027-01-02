import { QueryClient } from '@tanstack/react-query';
import { qmsApi } from '../api/client.js';
import { recordCacheEvent } from '../utils/perfMonitor.js';

export const STALE_TIMES = {
  // P0: Auth, health, RBAC
  health: 30_000,
  me: 60_000,
  rbac: 120_000,
  // P1: Critical operational data
  tasks: 20_000,
  ncrs: 20_000,
  masterReferences: 20_000,
  // P2: Registers, complaints, announcements
  dirs: 30_000,
  complaints: 30_000,
  announcements: 45_000,
  // P3/P4: Secondary & reference lists
  support: 45_000,
  users: 60_000,
  assignees: 60_000,
  complaintProducts: 120_000,
};

export const GC_TIMES = {
  default: 10 * 60_000,
  reference: 15 * 60_000,
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 25_000,
      gcTime: GC_TIMES.default,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      retry(failureCount, error) {
        if (error?.name === 'AbortError') return false;
        const status = Number(error?.status || 0);
        if (status >= 400 && status < 500) return false;
        return failureCount < 2;
      },
      retryDelay(attemptIndex) {
        return Math.min(1000 * 2 ** attemptIndex, 8000);
      },
    },
    mutations: {
      retry: 0,
    },
  },
});

export function getUserCacheScope(user) {
  if (!user) return 'anon';
  const id = String(user.id || user._id || user.email || 'user').trim();
  const role = String(user.role || '').trim();
  return `${id}:${role}`;
}

export function qmsQueryKey(userScope, resource, extra) {
  return extra !== undefined ? ['qms', userScope, resource, extra] : ['qms', userScope, resource];
}

export function invalidateBySseScope(client, userScope, scope = 'workspace') {
  if (!client || !userScope) return;
  const s = String(scope || 'workspace').toLowerCase();
  if (s === 'tasks' || s === 'masters') {
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'tasks') });
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'masterReferences') });
    return;
  }
  if (s === 'ncrs') {
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'ncrs') });
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'tasks') });
    return;
  }
  if (s === 'dirs') {
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'dirs') });
    return;
  }
  if (s === 'complaints') {
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'complaints') });
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'complaintProducts') });
    return;
  }
  if (s === 'announcements') {
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'announcements') });
    return;
  }
  if (s === 'support') {
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'support') });
    return;
  }
  if (s === 'users') {
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'users') });
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'assignees') });
    return;
  }
  if (s === 'rbac') {
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'rbac') });
    client.invalidateQueries({ queryKey: qmsQueryKey(userScope, 'me') });
    return;
  }
  client.invalidateQueries({ queryKey: ['qms', userScope] });
}

export function prefetchSectionQueries(client, userScope, section, flags = {}) {
  if (!client || !userScope || userScope === 'anon') return;
  const prefetchIfNeeded = (resource, fetcher, staleTime) => {
    const key = qmsQueryKey(userScope, resource);
    const state = client.getQueryState(key);
    if (state?.data !== undefined && !state.isInvalidated && Date.now() - (state.dataUpdatedAt || 0) < staleTime) {
      recordCacheEvent(true);
      return;
    }
    recordCacheEvent(false);
    client.prefetchQuery({
      queryKey: key,
      queryFn: ({ signal }) => fetcher({ signal }),
      staleTime,
    });
  };

  if (['dashboard', 'tasks', 'approvals', 'traceability', 'reports', 'iirs', 'firs', 'virs', 'grns', 'dispatches'].includes(section)) {
    if (flags.canViewTasks) {
      prefetchIfNeeded('tasks', (opts) => qmsApi.listTasks({}, opts), STALE_TIMES.tasks);
      prefetchIfNeeded('ncrs', (opts) => qmsApi.listNcrs(opts), STALE_TIMES.ncrs);
    }
  }
  if (['masters', 'tasks'].includes(section) && flags.canViewTasks) {
    prefetchIfNeeded(
      'masterReferences',
      (opts) => qmsApi.listMasterReferences(opts),
      STALE_TIMES.masterReferences
    );
  }
  if (['dirs', 'approvals', 'reports', 'dashboard'].includes(section) && flags.canViewTasks) {
    prefetchIfNeeded('dirs', (opts) => qmsApi.listDirs(opts), STALE_TIMES.dirs);
  }
  if (['complaints', 'dashboard'].includes(section)) {
    prefetchIfNeeded('complaints', (opts) => qmsApi.listComplaints(opts), STALE_TIMES.complaints);
  }
  if (section === 'users' && flags.canViewUsers) {
    prefetchIfNeeded('users', (opts) => qmsApi.listUsers(opts), STALE_TIMES.users);
  }
  if (section === 'support' && flags.canViewTasks) {
    prefetchIfNeeded('support', (opts) => qmsApi.listSupportTickets(opts), STALE_TIMES.support);
  }
}
