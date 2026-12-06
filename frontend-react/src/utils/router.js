export const ROUTE_PATHS = {
  login: '/login',
  tasks: '/tasks',
  approvals: '/approvals',
  traceability: '/traceability',
  ncrs: '/ncrs',
  drns: '/drns',
  users: '/users',
  rbac: '/users/roles',
  profile: '/account',
};

const VALID_TASK_CATEGORIES = new Set([
  'Inward Inspection',
  'Device Inspection',
  'Vendor-line Inspection',
]);

const VALID_ROLES = new Set([
  'Administration',
  'QC Manager',
  'QC Engineer',
  'QC Engineer Vendor Line',
  'QC Inspector',
]);

export function parseAppRoute(
  pathname = window.location.pathname,
  search = window.location.search
) {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');

  let section = 'default';
  let taskId = '';
  const iirMatch = cleanPath.match(/^\/tasks\/([^/]+)\/iir$/);

  if (cleanPath === '/login') section = 'login';
  else if (iirMatch) {
    section = 'task-iir';
    taskId = decodeURIComponent(iirMatch[1]);
  } else if (cleanPath === '/tasks') section = 'tasks';
  else if (cleanPath === '/approvals') section = 'approvals';
  else if (cleanPath === '/traceability') section = 'traceability';
  else if (cleanPath === '/ncrs') section = 'ncrs';
  else if (cleanPath === '/drns') section = 'drns';
  else if (cleanPath === '/users') section = 'users';
  else if (cleanPath === '/users/roles' || cleanPath === '/rbac') section = 'rbac';
  else if (cleanPath === '/account' || cleanPath === '/profile') section = 'profile';

  const rawCategory = params.get('category') || '';
  const taskCategory = VALID_TASK_CATEGORIES.has(rawCategory) ? rawCategory : '';

  const rawRole = params.get('role') || '';
  const userRole = VALID_ROLES.has(rawRole) ? rawRole : '';

  const rawPage = Number(params.get('page') || '1');
  const userPage = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  const query = params.get('q') || '';

  return { section, taskId, taskCategory, userRole, userPage, query };
}

export function buildAppUrl({
  section,
  taskId = '',
  taskCategory = '',
  userRole = '',
  userPage = 1,
  query = '',
}) {
  if (section === 'task-iir' && taskId) {
    return `/tasks/${encodeURIComponent(taskId)}/iir`;
  }

  const basePath = ROUTE_PATHS[section] || ROUTE_PATHS.tasks;
  const params = new URLSearchParams();

  if (section === 'tasks' && VALID_TASK_CATEGORIES.has(taskCategory)) {
    params.set('category', taskCategory);
  }
  if (section === 'users') {
    if (VALID_ROLES.has(userRole)) {
      params.set('role', userRole);
    }
    if (userPage > 1) {
      params.set('page', String(userPage));
    }
  }
  if ((section === 'tasks' || section === 'users') && query.trim()) {
    params.set('q', query.trim());
  }

  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function getPageTitle(section, taskCategory = '') {
  switch (section) {
    case 'login':
      return 'Log in — ikin QMS';
    case 'tasks':
      return taskCategory
        ? `${taskCategory} · Task Manager — ikin QMS`
        : 'Task Manager — ikin QMS';
    case 'task-iir':
      return 'Inspection Report (IIR) — ikin QMS';
    case 'approvals':
      return 'QC Manager Approvals — ikin QMS';
    case 'traceability':
      return 'Traceability — ikin QMS';
    case 'ncrs':
      return 'NCR Register — ikin QMS';
    case 'drns':
      return 'DRN Register — ikin QMS';
    case 'users':
      return 'User Management — ikin QMS';
    case 'rbac':
      return 'Role Permissions — ikin QMS';
    case 'profile':
      return 'My Account — ikin QMS';
    default:
      return 'ikin QMS';
  }
}
