function resolveApiBase(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '/api';
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

const API_BASE = resolveApiBase(import.meta.env.VITE_API_BASE_URL);
const TOKEN_KEY = 'qualiflow_auth_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function getEventsStreamUrl() {
  const token = getStoredToken();
  if (!token) return '';
  return `${API_BASE}/events?token=${encodeURIComponent(token)}`;
}

const RETRYABLE_GET_STATUSES = new Set([500, 502, 503, 504]);
const OFFLINE_RETRY_DELAYS_MS = [900, 1400, 2000];

async function request(path, options = {}, retryCount = 0) {
  const token = getStoredToken();
  const method = String(options.method || 'GET').toUpperCase();
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
      ...options,
    });
  } catch (networkErr) {
    if (method === 'GET' && retryCount < 2) {
      await new Promise((resolve) =>
        setTimeout(resolve, OFFLINE_RETRY_DELAYS_MS[retryCount] || 1200)
      );
      return request(path, options, retryCount + 1);
    }
    throw networkErr;
  }

  if (
    !response.ok &&
    method === 'GET' &&
    retryCount < 2 &&
    RETRYABLE_GET_STATUSES.has(response.status)
  ) {
    await new Promise((resolve) =>
      setTimeout(resolve, OFFLINE_RETRY_DELAYS_MS[retryCount] || 1200)
    );
    return request(path, options, retryCount + 1);
  }

  const rawText = await response.text().catch(() => '');
  let payload = {};
  if (rawText) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = {};
    }
  }

  if (!response.ok) {
    if (
      response.status === 503 &&
      (payload.apiOffline === true || payload.retryable === true) &&
      retryCount < OFFLINE_RETRY_DELAYS_MS.length
    ) {
      await new Promise((resolve) =>
        setTimeout(resolve, OFFLINE_RETRY_DELAYS_MS[retryCount] || 1400)
      );
      return request(path, options, retryCount + 1);
    }
    if (response.status === 401) {
      setStoredToken('');
    }
    const detail = Array.isArray(payload.details) ? ` (${payload.details.join(', ')})` : '';
    const err = new Error((payload.error || `Request failed (${response.status})`) + detail);
    err.status = response.status;
    err.apiOffline = Boolean(payload.apiOffline);
    throw err;
  }
  return payload;
}

export const qmsApi = {
  getHealth: () => request('/health'),
  getAuthConfig: () => request('/auth/config'),
  loginPassword: (body) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  loginGoogle: (payload) =>
    request('/auth/google', {
      method: 'POST',
      body: JSON.stringify(typeof payload === 'string' ? { credential: payload } : payload),
    }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  setPassword: (newPassword) =>
    request('/auth/password', { method: 'POST', body: JSON.stringify({ newPassword }) }),
  getMe: () => request('/auth/me'),

  listUsers: () => request('/users'),
  createUser: (body) =>
    request('/users', { method: 'POST', body: JSON.stringify(body) }),
  updateUser: (id, body) =>
    request(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  updateUserRole: (id, role) =>
    request(`/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  deleteUser: (id) =>
    request(`/users/${id}`, { method: 'DELETE' }),

  getRbac: () => request('/rbac'),
  updateRbac: (permissions) =>
    request('/rbac', { method: 'PUT', body: JSON.stringify({ permissions }) }),
  resetRbac: () => request('/rbac/reset', { method: 'POST' }),

  listTasks: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/tasks${qs ? `?${qs}` : ''}`);
  },
  listMasterReferences: () => request('/tasks/master-references'),
  listAssignees: () => request('/tasks/assignees'),
  createTask: (body) =>
    request('/tasks', { method: 'POST', body: JSON.stringify(body) }),
  updateTask: (id, body) =>
    request(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  acceptTask: (id) =>
    request(`/tasks/${id}/accept`, { method: 'POST' }),
  saveTaskIir: (id, body) =>
    request(`/tasks/${id}/iir`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteTask: (id) =>
    request(`/tasks/${id}`, { method: 'DELETE' }),
  forceDeleteTasks: (taskIds) =>
    request('/tasks/force-delete', {
      method: 'POST',
      body: JSON.stringify({ taskIds }),
    }),

  listNcrs: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/ncrs${qs ? `?${qs}` : ''}`);
  },
  reviewNcr: (id, body) =>
    request(`/ncrs/${id}/review`, { method: 'PATCH', body: JSON.stringify(body) }),

  listDirs: (params = {}) => {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    const qs = new URLSearchParams(clean).toString();
    return request(`/dirs${qs ? `?${qs}` : ''}`);
  },
  listDirEligibleTasks: (params = {}) => {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    const qs = new URLSearchParams(clean).toString();
    return request(`/dirs/eligible-tasks${qs ? `?${qs}` : ''}`);
  },
  getConsolidatedDirs: (params = {}) => {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    const qs = new URLSearchParams(clean).toString();
    return request(`/dirs/consolidated${qs ? `?${qs}` : ''}`);
  },
  createDir: (body) =>
    request('/dirs', { method: 'POST', body: JSON.stringify(body) }),
  updateDir: (id, body) =>
    request(`/dirs/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  requestDirEdit: (id, body) =>
    request(`/dirs/${id}/request-edit`, { method: 'POST', body: JSON.stringify(body) }),
  reviewDir: (id, body) =>
    request(`/dirs/${id}/review`, { method: 'POST', body: JSON.stringify(body) }),
  deleteDir: (id) =>
    request(`/dirs/${id}`, { method: 'DELETE' }),
  forceDeleteDirs: (dirIds) =>
    request('/dirs/force-delete', {
      method: 'POST',
      body: JSON.stringify({ dirIds }),
    }),
  getAdminFlushSummary: () => request('/admin/flush/summary'),
  executeAdminDbFlush: (body) =>
    request('/admin/flush', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listSupportTickets: () => request('/support'),
  createSupportTicket: (body) =>
    request('/support', { method: 'POST', body: JSON.stringify(body) }),
  replySupportTicket: (id, body) =>
    request(`/support/${id}/reply`, { method: 'POST', body: JSON.stringify(body) }),
  updateSupportTicketStatus: (id, body) =>
    request(`/support/${id}/status`, { method: 'PATCH', body: JSON.stringify(body) }),
  listComplaints: () => request('/complaints'),
  listComplaintProducts: () => request('/complaints/products'),
  createComplaintProduct: (body) =>
    request('/complaints/products', { method: 'POST', body: JSON.stringify(body) }),
  registerComplaint: (body) =>
    request('/complaints', { method: 'POST', body: JSON.stringify(body) }),
  updateComplaint: (id, body) =>
    request(`/complaints/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  updateComplaintStatus: (id, body) =>
    request(`/complaints/${id}/status`, { method: 'PATCH', body: JSON.stringify(body) }),
  routeComplaintDepartment: (id, body) =>
    request(`/complaints/${id}/department-route`, { method: 'POST', body: JSON.stringify(body) }),
  submitComplaintDepartmentReport: (id, body) =>
    request(`/complaints/${id}/department-report`, { method: 'POST', body: JSON.stringify(body) }),
  deleteComplaint: (id) =>
    request(`/complaints/${id}`, { method: 'DELETE' }),
  listAnnouncements: () => request('/announcements'),
  createAnnouncement: (body) =>
    request('/announcements', { method: 'POST', body: JSON.stringify(body) }),
  acknowledgeAnnouncement: (id) =>
    request(`/announcements/${id}/acknowledge`, { method: 'POST' }),
  toggleAnnouncementStatus: (id, body) =>
    request(`/announcements/${id}/status`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteAnnouncement: (id) =>
    request(`/announcements/${id}`, { method: 'DELETE' }),
  listAuditLogs: (params = {}) => {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    const qs = new URLSearchParams(clean).toString();
    return request(`/audit-logs${qs ? `?${qs}` : ''}`);
  },
};
