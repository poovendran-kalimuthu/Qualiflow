import { recordApiMetric } from '../utils/perfMonitor.js';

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
  const reqStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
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
    if (networkErr?.name === 'AbortError' || options.signal?.aborted) {
      throw networkErr;
    }
    if (method === 'GET' && retryCount < 2) {
      await new Promise((resolve) =>
        setTimeout(resolve, OFFLINE_RETRY_DELAYS_MS[retryCount] || 1200)
      );
      if (options.signal?.aborted) throw networkErr;
      return request(path, options, retryCount + 1);
    }
    const dur = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - reqStart;
    recordApiMetric({ path, method, durationMs: dur, status: 0, ok: false });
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
    if (options.signal?.aborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    return request(path, options, retryCount + 1);
  }

  const dur = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - reqStart;
  const serverTimingHeader = response.headers.get('Server-Timing') || '';
  const serverDurMatch = /dur=([\d.]+)/.exec(serverTimingHeader);
  const serverDurationMs = serverDurMatch ? Number(serverDurMatch[1]) : null;
  recordApiMetric({
    path: path.split('?')[0],
    method,
    durationMs: dur,
    serverDurationMs,
    status: response.status,
    ok: response.ok,
  });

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
      !payload.maintenanceMode &&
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
    err.maintenanceMode = Boolean(payload.maintenanceMode);
    err.restoreId = payload.restoreId || '';
    throw err;
  }
  return payload;
}

export const qmsApi = {
  getHealth: (reqOpts = {}) => request('/health', reqOpts),
  getAuthConfig: (reqOpts = {}) => request('/auth/config', reqOpts),
  loginPassword: (body) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  loginGoogle: (payload) =>
    request('/auth/google', {
      method: 'POST',
      body: JSON.stringify(typeof payload === 'string' ? { credential: payload } : payload),
    }),
  setPassword: (newPassword) =>
    request('/auth/password', { method: 'POST', body: JSON.stringify({ newPassword }) }),
  getMe: (reqOpts = {}) => request('/auth/me', reqOpts),

  listUsers: (reqOpts = {}) => request('/users', reqOpts),
  createUser: (body) =>
    request('/users', { method: 'POST', body: JSON.stringify(body) }),
  updateUser: (id, body) =>
    request(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  updateUserRole: (id, role) =>
    request(`/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  deleteUser: (id) =>
    request(`/users/${id}`, { method: 'DELETE' }),

  getRbac: (reqOpts = {}) => request('/rbac', reqOpts),
  updateRbac: (permissions) =>
    request('/rbac', { method: 'PUT', body: JSON.stringify({ permissions }) }),
  resetRbac: () => request('/rbac/reset', { method: 'POST' }),

  listTasks: (params = {}, reqOpts = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/tasks${qs ? `?${qs}` : ''}`, reqOpts);
  },
  listMasterReferences: (reqOpts = {}) => request('/tasks/master-references', reqOpts),
  createMasterReference: (body) =>
    request('/tasks/master-references', { method: 'POST', body: JSON.stringify(body) }),
  importMasterReferencesExcel: (body) =>
    request('/tasks/master-references/import-excel', { method: 'POST', body: JSON.stringify(body) }),
  updateMasterReference: (id, body) =>
    request(`/tasks/master-references/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteMasterReference: (id) =>
    request(`/tasks/master-references/${id}`, { method: 'DELETE' }),
  updateMasterFormatVars: (body) =>
    request('/tasks/master-references/format-vars', { method: 'PUT', body: JSON.stringify(body) }),
  listAssignees: (reqOpts = {}) => request('/tasks/assignees', reqOpts),
  createTask: (body) =>
    request('/tasks', { method: 'POST', body: JSON.stringify(body) }),
  updateTask: (id, body) =>
    request(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  acceptTask: (id) =>
    request(`/tasks/${id}/accept`, { method: 'POST' }),
  saveTaskIir: (id, body) =>
    request(`/tasks/${id}/iir`, { method: 'PUT', body: JSON.stringify(body) }),
  approveVirPartDispatchStatus: (id, partKey, body = {}) =>
    request(`/tasks/${id}/vir-parts/${encodeURIComponent(partKey)}/dispatch-status`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteTask: (id) =>
    request(`/tasks/${id}`, { method: 'DELETE' }),
  forceDeleteTasks: (taskIds) =>
    request('/tasks/force-delete', {
      method: 'POST',
      body: JSON.stringify({ taskIds }),
    }),

  listNcrs: (params = {}, reqOpts = {}) => {
    const isSignalObj = params && ('signal' in params || 'headers' in params);
    const cleanParams = isSignalObj ? {} : params;
    const finalOpts = isSignalObj ? params : reqOpts;
    const qs = new URLSearchParams(cleanParams).toString();
    return request(`/ncrs${qs ? `?${qs}` : ''}`, finalOpts);
  },
  reviewNcr: (id, body) =>
    request(`/ncrs/${id}/review`, { method: 'PATCH', body: JSON.stringify(body) }),

  listDirs: (params = {}, reqOpts = {}) => {
    const isSignalObj = params && ('signal' in params || 'headers' in params);
    const rawParams = isSignalObj ? {} : params;
    const finalOpts = isSignalObj ? params : reqOpts;
    const clean = Object.fromEntries(
      Object.entries(rawParams).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    const qs = new URLSearchParams(clean).toString();
    return request(`/dirs${qs ? `?${qs}` : ''}`, finalOpts);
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
  updateAnnouncement: (id, body) =>
    request(`/announcements/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  acknowledgeAnnouncement: (id) =>
    request(`/announcements/${id}/acknowledge`, { method: 'POST' }),
  toggleAnnouncementStatus: (id, body) =>
    request(`/announcements/${id}/status`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteAnnouncement: (id) =>
    request(`/announcements/${id}`, { method: 'DELETE' }),
  getAutomationOverview: () => request('/automation/overview'),
  getAutomationSettings: () => request('/automation/settings'),
  updateAutomationSettings: (body) =>
    request('/automation/settings', { method: 'PUT', body: JSON.stringify(body) }),
  getDriveAuthUrl: () => request('/automation/drive/auth-url'),
  disconnectDrive: () => request('/automation/drive/disconnect', { method: 'POST' }),
  testDriveConnection: () => request('/automation/drive/test', { method: 'POST' }),
  listDriveFolders: (parentId = 'root') =>
    request(`/automation/drive/folders?parentId=${encodeURIComponent(parentId || 'root')}`),
  selectDriveRootFolder: (body) =>
    request('/automation/drive/folder', { method: 'PUT', body: JSON.stringify(body) }),
  runAutomationNow: (body = {}) =>
    request('/automation/run', { method: 'POST', body: JSON.stringify(body) }),
  runAutomationForDate: (reportDate, options = {}) =>
    request('/automation/run-date', {
      method: 'POST',
      body: JSON.stringify({ reportDate, ...options }),
    }),
  retryAutomationExecution: (id, body = {}) =>
    request(`/automation/executions/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  cancelAutomationExecution: (id) =>
    request(`/automation/executions/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    }),
  listAutomationExecutions: (params = {}) => {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.set(key, String(value));
      }
    });
    const qs = searchParams.toString();
    return request(`/automation/executions${qs ? `?${qs}` : ''}`);
  },
  getAutomationExecutionDetail: (id) =>
    request(`/automation/executions/${encodeURIComponent(id)}`),
  listAutomationReports: (params = {}) => {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.set(key, String(value));
      }
    });
    const qs = searchParams.toString();
    return request(`/automation/reports${qs ? `?${qs}` : ''}`);
  },
  getMcpOverview: () => request('/mcp/overview'),
  listMcpConnectors: () => request('/mcp/connectors'),
  revokeMcpConnector: (id, reason = '') =>
    request(`/mcp/connectors/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  toggleMcpTool: (name, enabled) =>
    request(`/mcp/tools/${encodeURIComponent(name)}/toggle`, {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    }),
  updateMcpRolePermissions: (rolePolicies) =>
    request('/mcp/permissions', {
      method: 'PUT',
      body: JSON.stringify({ rolePolicies }),
    }),
  listMcpAuditLogs: (params = {}) => {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.set(key, String(value));
      }
    });
    const qs = searchParams.toString();
    return request(`/mcp/logs${qs ? `?${qs}` : ''}`);
  },
  updateMcpSettings: (body) =>
    request('/mcp/settings', { method: 'PUT', body: JSON.stringify(body) }),

  getBackupOverview: () => request('/backups/overview'),
  getActiveBackup: () => request('/backups/active'),
  listBackups: (params = {}) => {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.set(key, String(value));
      }
    });
    const qs = searchParams.toString();
    return request(`/backups/list${qs ? `?${qs}` : ''}`);
  },
  triggerManualBackup: (body = {}) =>
    request('/backups/trigger', { method: 'POST', body: JSON.stringify(body) }),
  syncDriveBackups: () =>
    request('/backups/sync-drive', { method: 'POST' }),
  getBackupDriveAuthUrl: () => request('/backups/drive/auth-url'),
  recordBackupDriveOpenAudit: (id) =>
    request(`/backups/${encodeURIComponent(id)}/open-drive-audit`, { method: 'POST' }),
  downloadBackupArchive: async (id, fallbackFilename = 'QMS_Backup.gz') => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE}/backups/${encodeURIComponent(id)}/download`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!res.ok) {
      let msg = `Download failed (${res.status})`;
      try {
        const body = await res.json();
        if (body?.error) msg = body.error;
      } catch {
        // Ignore JSON parse fallback
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const disp = res.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="([^"]+)"/i);
    const filename = match?.[1] || fallbackFilename;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return filename;
  },
  initiateDatabaseRestore: (body) =>
    request('/backups/restore', { method: 'POST', body: JSON.stringify(body) }),
  getActiveRestoreStatus: () => request('/backups/restore/active'),
  getRestoreStatusById: (restoreId) =>
    request(`/backups/restore/${encodeURIComponent(restoreId)}/status`),
  rollbackDatabaseRestore: (restoreId, confirmPhrase = 'RESTORE') =>
    request(`/backups/restore/${encodeURIComponent(restoreId)}/rollback`, {
      method: 'POST',
      body: JSON.stringify({ confirmPhrase }),
    }),
  listRestoreHistory: (params = {}) => {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.set(key, String(value));
      }
    });
    const qs = searchParams.toString();
    return request(`/backups/restores${qs ? `?${qs}` : ''}`);
  },
  listBackupAuditLogs: (params = {}) => {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.set(key, String(value));
      }
    });
    const qs = searchParams.toString();
    return request(`/backups/audit-logs${qs ? `?${qs}` : ''}`);
  },
  disableMaintenanceMode: () =>
    request('/backups/maintenance/disable', { method: 'POST' }),
  clearStaleBackupLock: () =>
    request('/backups/lock/clear', { method: 'POST' }),
};
