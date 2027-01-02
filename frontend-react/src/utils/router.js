export const ROUTE_PATHS = {
  login: '/login',
  dashboard: '/dashboard',
  tasks: '/tasks',
  approvals: '/approvals',
  traceability: '/traceability',
  reports: '/reports',
  ncrs: '/ncrs',
  drns: '/drns',
  iirs: '/iirs',
  firs: '/firs',
  virs: '/virs',
  grns: '/grns',
  dispatches: '/dispatches',
  dirs: '/dirs',
  masters: '/masters',
  automation: '/automation',
  'ai-integrations': '/ai-integrations',
  complaints: '/complaints',
  users: '/users',
  rbac: '/users/roles',
  'db-backup': '/admin/database-backup',
  'db-flush': '/admin/database-flush',
  announcements: '/announcements',
  support: '/support',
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
  'Tester',
  'Customer Support Manager (CSM)',
  'Current Product Support Manager (CPSM)',
]);

export function parseAppRoute(
  pathname = window.location.pathname,
  search = window.location.search
) {
  const rawPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const cleanPath = rawPath.toLowerCase();
  const params = new URLSearchParams(search || '');

  let section = 'not-found';
  let taskId = '';
  let ncrId = '';
  let complaintId = '';
  const iirMatch = rawPath.match(/^\/tasks\/([^/]+)\/iir$/i);
  const ncrReviewMatch = rawPath.match(/^\/ncrs\/([^/]+)\/review$/i);
  const drnReviewMatch = rawPath.match(/^\/drns\/([^/]+)\/review$/i);
  const complaintMatch = rawPath.match(/^\/complaints\/([^/]+)$/i);

  if (cleanPath === '/' || cleanPath === '/index.html') section = 'default';
  else if (cleanPath === '/login') section = 'login';
  else if (iirMatch) {
    section = 'task-iir';
    taskId = decodeURIComponent(iirMatch[1]);
  } else if (ncrReviewMatch) {
    section = 'ncr-review';
    ncrId = decodeURIComponent(ncrReviewMatch[1]);
  } else if (drnReviewMatch) {
    section = 'drn-review';
    ncrId = decodeURIComponent(drnReviewMatch[1]);
  } else if (cleanPath === '/complaints/new') {
    section = 'complaint-register';
  } else if (complaintMatch) {
    section = 'complaint-detail';
    complaintId = decodeURIComponent(complaintMatch[1]);
  } else if (cleanPath === '/dashboard' || cleanPath === '/home') section = 'dashboard';
  else if (cleanPath === '/tasks' || cleanPath === '/task-manager') section = 'tasks';
  else if (cleanPath === '/approvals') section = 'approvals';
  else if (cleanPath === '/traceability') section = 'traceability';
  else if (cleanPath === '/reports') section = 'reports';
  else if (cleanPath === '/ncrs') section = 'ncrs';
  else if (cleanPath === '/drns') section = 'drns';
  else if (cleanPath === '/iirs') section = 'iirs';
  else if (cleanPath === '/firs') section = 'firs';
  else if (cleanPath === '/virs') section = 'virs';
  else if (cleanPath === '/grns') section = 'grns';
  else if (cleanPath === '/dispatches') section = 'dispatches';
  else if (cleanPath === '/dirs') section = 'dirs';
  else if (cleanPath === '/masters') section = 'masters';
  else if (cleanPath === '/automation') section = 'automation';
  else if (cleanPath === '/ai-integrations' || cleanPath === '/ai') section = 'ai-integrations';
  else if (cleanPath === '/complaints' || cleanPath === '/field-failures') section = 'complaints';
  else if (cleanPath === '/users') section = 'users';
  else if (cleanPath === '/users/roles' || cleanPath === '/rbac' || cleanPath === '/roles') section = 'rbac';
  else if (
    cleanPath === '/admin/database-backup' ||
    cleanPath === '/database-backup' ||
    cleanPath === '/backups'
  ) {
    section = 'db-backup';
  }
  else if (cleanPath === '/admin/database-flush' || cleanPath === '/database-flush') section = 'db-flush';
  else if (cleanPath === '/announcements') section = 'announcements';
  else if (cleanPath === '/support') section = 'support';
  else if (cleanPath === '/account' || cleanPath === '/profile') section = 'profile';
  else if (cleanPath === '/unauthorized' || cleanPath === '/401') section = 'unauthorized';
  else if (cleanPath === '/404') section = 'not-found';

  const rawCategory = params.get('category') || '';
  const taskCategory = VALID_TASK_CATEGORIES.has(rawCategory) ? rawCategory : '';

  const rawRole = params.get('role') || '';
  const userRole = VALID_ROLES.has(rawRole) ? rawRole : '';

  const rawPage = Number(params.get('page') || '1');
  const userPage = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  const query = params.get('q') || '';

  return { section, taskId, ncrId, complaintId, taskCategory, userRole, userPage, query };
}

export function buildAppUrl({
  section,
  taskId = '',
  ncrId = '',
  complaintId = '',
  taskCategory = '',
  userRole = '',
  userPage = 1,
  query = '',
}) {
  if (section === 'task-iir' && taskId) {
    return `/tasks/${encodeURIComponent(taskId)}/iir`;
  }
  if (section === 'ncr-review' && ncrId) {
    return `/ncrs/${encodeURIComponent(ncrId)}/review`;
  }
  if (section === 'drn-review' && ncrId) {
    return `/drns/${encodeURIComponent(ncrId)}/review`;
  }
  if (section === 'complaint-register') {
    return '/complaints/new';
  }
  if (section === 'complaint-detail' && complaintId) {
    return `/complaints/${encodeURIComponent(complaintId)}`;
  }

  if (section === 'not-found' || section === 'unauthorized') {
    return typeof window !== 'undefined' && window.location?.pathname
      ? window.location.pathname
      : section === 'unauthorized'
        ? '/unauthorized'
        : '/404';
  }

  const basePath = ROUTE_PATHS[section] || ROUTE_PATHS.dashboard;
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
    case 'not-found':
      return '404 · Page Not Found — ikin QMS';
    case 'unauthorized':
      return '401 · Unauthorized — ikin QMS';
    case 'dashboard':
      return 'Dashboard — ikin QMS';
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
    case 'reports':
      return 'Reports & Analytics — ikin QMS';
    case 'ncrs':
      return 'NCR Register — ikin QMS';
    case 'ncr-review':
      return 'NCR CAPA & Review — ikin QMS';
    case 'drns':
      return 'DRN Register — ikin QMS';
    case 'drn-review':
      return 'DRN Review — ikin QMS';
    case 'iirs':
      return 'IIR Register — ikin QMS';
    case 'firs':
      return 'FIR Register — ikin QMS';
    case 'virs':
      return 'VIR Register — ikin QMS';
    case 'grns':
      return 'GRN / Order Register — ikin QMS';
    case 'dispatches':
      return 'Dispatch Register — ikin QMS';
    case 'dirs':
      return 'Daily Work Log (DIR) — ikin QMS';
    case 'masters':
      return 'Masters & Formatting Variables — ikin QMS';
    case 'automation':
      return 'Automation Center — ikin QMS';
    case 'ai-integrations':
      return 'AI Integrations (MCP) — ikin QMS';
    case 'complaints':
      return 'Field Failure & Complaint Management — ikin QMS';
    case 'complaint-register':
      return 'Register Field Failure / Complaint — ikin QMS';
    case 'complaint-detail':
      return 'Complaint & Failure Case — ikin QMS';
    case 'users':
      return 'User Management — ikin QMS';
    case 'rbac':
      return 'Role Permissions — ikin QMS';
    case 'db-backup':
      return 'Backup & Restore — ikin QMS';
    case 'db-flush':
      return 'Database Flush — ikin QMS';
    case 'profile':
      return 'My Account — ikin QMS';
    case 'support':
      return 'Support Center — ikin QMS';
    case 'announcements':
      return 'Announcements — ikin QMS';
    default:
      return 'ikin QMS';
  }
}
