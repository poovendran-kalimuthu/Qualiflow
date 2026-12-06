import { getDBStatus } from '../config/db.js';
import {
  DEFAULT_ROLE_PERMISSIONS,
  EDITABLE_ROLES,
  getActiveRolePermissions,
  normalizeEmail,
  normalizeRolePermissionsMap,
  PERMISSION_CATALOG,
  resetActiveRolePermissions,
  ROLES,
  setActiveRolePermissions,
} from '../config/rbac.js';
import { RbacConfig } from '../models/RbacConfig.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';

let rbacHydrated = false;
let rbacLoadPromise = null;

export async function ensureRbacConfigLoaded(force = false) {
  if (getDBStatus() !== 'connected') {
    return getActiveRolePermissions();
  }
  if (rbacHydrated && !force) {
    return getActiveRolePermissions();
  }
  if (rbacLoadPromise && !force) {
    return rbacLoadPromise;
  }

  rbacLoadPromise = (async () => {
    try {
      const doc = await RbacConfig.findById('default').lean();
      if (doc?.rolePermissions) {
        setActiveRolePermissions(doc.rolePermissions);
      } else {
        resetActiveRolePermissions();
      }
      rbacHydrated = true;
    } catch (err) {
      console.warn(`[Qualiflow RBAC] Failed loading config: ${err.message}`);
    } finally {
      rbacLoadPromise = null;
    }
    return getActiveRolePermissions();
  })();

  return rbacLoadPromise;
}

export async function getRbacConfig(req, res, next) {
  try {
    await ensureRbacConfigLoaded(true);
    const doc = await RbacConfig.findById('default').lean();
    return res.json({
      data: {
        roles: ROLES,
        editableRoles: EDITABLE_ROLES,
        permissions: getActiveRolePermissions(),
        defaults: normalizeRolePermissionsMap(DEFAULT_ROLE_PERMISSIONS),
        catalog: PERMISSION_CATALOG,
        updatedAt: doc?.updatedAt || null,
        updatedBy: doc?.updatedBy || '',
        updatedByName: doc?.updatedByName || '',
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateRbacConfig(req, res, next) {
  try {
    if (req.user?.role !== 'Administration') {
      return res.status(403).json({
        error: 'Only Administration can modify access control permissions.',
      });
    }

    const incoming = req.body?.permissions;
    if (!incoming || typeof incoming !== 'object') {
      return res.status(400).json({ error: 'Valid permissions payload is required.' });
    }

    const current = getActiveRolePermissions();
    const mergedInput = {};
    for (const role of EDITABLE_ROLES) {
      mergedInput[role] = incoming[role] || current[role];
    }

    const normalized = normalizeRolePermissionsMap(mergedInput);
    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();

    const saved = await RbacConfig.findByIdAndUpdate(
      'default',
      {
        $set: {
          rolePermissions: normalized,
          updatedBy: actorEmail,
          updatedByName: actorName,
        },
      },
      { new: true, upsert: true }
    );

    const active = setActiveRolePermissions(saved.rolePermissions);
    rbacHydrated = true;

    publishQmsEvent({ scope: 'rbac', action: 'update', actorEmail });
    return res.json({
      data: {
        roles: ROLES,
        editableRoles: EDITABLE_ROLES,
        permissions: active,
        defaults: normalizeRolePermissionsMap(DEFAULT_ROLE_PERMISSIONS),
        catalog: PERMISSION_CATALOG,
        updatedAt: saved.updatedAt,
        updatedBy: saved.updatedBy,
        updatedByName: saved.updatedByName,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function resetRbacConfig(req, res, next) {
  try {
    if (req.user?.role !== 'Administration') {
      return res.status(403).json({
        error: 'Only Administration can reset access control permissions.',
      });
    }

    const defaults = normalizeRolePermissionsMap(DEFAULT_ROLE_PERMISSIONS);
    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();

    const saved = await RbacConfig.findByIdAndUpdate(
      'default',
      {
        $set: {
          rolePermissions: defaults,
          updatedBy: actorEmail,
          updatedByName: actorName,
        },
      },
      { new: true, upsert: true }
    );

    const active = setActiveRolePermissions(defaults);
    rbacHydrated = true;

    publishQmsEvent({ scope: 'rbac', action: 'reset', actorEmail });
    return res.json({
      data: {
        roles: ROLES,
        editableRoles: EDITABLE_ROLES,
        permissions: active,
        defaults,
        catalog: PERMISSION_CATALOG,
        updatedAt: saved.updatedAt,
        updatedBy: saved.updatedBy,
        updatedByName: saved.updatedByName,
      },
    });
  } catch (error) {
    return next(error);
  }
}
