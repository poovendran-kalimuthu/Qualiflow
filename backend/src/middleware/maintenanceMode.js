const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let maintenanceState = {
  enabled: false,
  reason: '',
  restoreId: '',
  enabledBy: '',
  enabledAt: null,
};

export function setInMemoryMaintenanceMode(nextState = {}) {
  maintenanceState = {
    enabled: Boolean(nextState.enabled),
    reason: String(nextState.reason || ''),
    restoreId: String(nextState.restoreId || ''),
    enabledBy: String(nextState.enabledBy || ''),
    enabledAt: nextState.enabledAt || null,
  };
  return getInMemoryMaintenanceMode();
}

export function getInMemoryMaintenanceMode() {
  return { ...maintenanceState };
}

export function isMaintenanceActive() {
  return Boolean(maintenanceState.enabled);
}

function isAllowedDuringMaintenance(req) {
  const path = String(req.originalUrl || req.path || '').split('?')[0];
  const method = String(req.method || 'GET').toUpperCase();

  // Safe reads & health/events stay open for monitoring and Admin status polling
  if (!MUTATING_METHODS.has(method)) {
    return true;
  }

  // Allow Admin authentication + emergency maintenance/rollback recovery endpoints
  if (
    path.startsWith('/api/auth/login') ||
    path.startsWith('/api/auth/google') ||
    path.startsWith('/api/backups/maintenance/') ||
    /^\/api\/backups\/restore\/[^/]+\/rollback$/i.test(path)
  ) {
    return true;
  }

  return false;
}

export function enforceMaintenanceMode(req, res, next) {
  if (!maintenanceState.enabled) {
    return next();
  }

  if (isAllowedDuringMaintenance(req)) {
    return next();
  }

  return res.status(503).json({
    error:
      maintenanceState.reason ||
      'System is in Maintenance Mode during database restoration. Application writes are temporarily paused.',
    maintenanceMode: true,
    restoreId: maintenanceState.restoreId || '',
  });
}
