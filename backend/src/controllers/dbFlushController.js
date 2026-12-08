import mongoose from 'mongoose';
import { getDBStatus } from '../config/db.js';
import { normalizeEmail, ROLES } from '../config/rbac.js';
import { Dir, DirCounter } from '../models/Dir.js';
import { DrnCounter, Ncr, NcrCounter } from '../models/Ncr.js';
import { RbacConfig } from '../models/RbacConfig.js';
import { IirCounter, Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';
import { verifyPassword } from './authController.js';
import { ensureRbacConfigLoaded } from './rbacController.js';

export const FLUSH_CONFIRM_PHRASE = 'FLUSH DATABASE';

export const VALID_FLUSH_MODES = new Set([
  'all_operational',
  'selective',
  'counters_only',
  'rbac_reset',
]);

export const VALID_FLUSH_SCOPES = new Set(['all', 'closed_only', 'older_than_days']);

export const VALID_FLUSH_TARGETS = new Set([
  'tasks',
  'ncrs',
  'drns',
  'dirs',
  'counters',
  'rbac',
  'legacy',
  'users',
]);

export const VALID_USER_FLUSH_POLICIES = new Set([
  'non_admin',
  'all_except_self',
  'by_role',
]);

const KNOWN_CORE_COLLECTIONS = new Set([
  'users',
  'tasks',
  'ncrs',
  'dirs',
  'iircounters',
  'ncrcounters',
  'drncounters',
  'dircounters',
  'rbacconfigs',
]);

const LEGACY_OPERATIONAL_COLLECTIONS = [
  'audits',
  'nonconformances',
  'qualitydocuments',
];

function isAdminUser(user) {
  return user?.role === 'Administration';
}

async function listLegacyCollectionCounts() {
  if (getDBStatus() !== 'connected' || !mongoose.connection.db) {
    return { total: 0, collections: [] };
  }

  const allCols = await mongoose.connection.db.listCollections().toArray();
  const candidates = allCols
    .map((c) => c.name)
    .filter((name) => {
      if (!name || name.startsWith('system.') || KNOWN_CORE_COLLECTIONS.has(name)) {
        return false;
      }
      return LEGACY_OPERATIONAL_COLLECTIONS.includes(name);
    });

  const collections = [];
  let total = 0;
  for (const name of candidates) {
    const count = await mongoose.connection.db.collection(name).countDocuments({});
    collections.push({ name, count });
    total += count;
  }

  return { total, collections };
}

export function buildFlushDateFilter(scope, olderThanDays) {
  if (scope !== 'older_than_days') {
    return {};
  }
  const days = Number(olderThanDays);
  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    const err = new Error('Older-than days must be a whole number between 1 and 3650.');
    err.status = 400;
    throw err;
  }
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return { createdAt: { $lt: cutoff } };
}

export function buildUserDeleteFilter({
  adminId,
  userFlushPolicy = 'non_admin',
  userRoles = [],
  scope = 'all',
  olderThanDays,
} = {}) {
  if (!adminId) {
    const err = new Error('Active administrator identity is required when deleting users.');
    err.status = 403;
    throw err;
  }

  const policy = VALID_USER_FLUSH_POLICIES.has(userFlushPolicy)
    ? userFlushPolicy
    : 'non_admin';

  const base = { _id: { $ne: adminId } };
  if (policy === 'non_admin') {
    base.role = { $ne: 'Administration' };
  } else if (policy === 'by_role') {
    const validRoles = Array.isArray(userRoles)
      ? Array.from(new Set(userRoles.map((r) => String(r).trim()).filter((r) => ROLES.includes(r))))
      : [];
    if (validRoles.length === 0) {
      const err = new Error('Select at least one role when using Role-based User Deletion.');
      err.status = 400;
      throw err;
    }
    base.role = { $in: validRoles };
  }

  if (scope === 'older_than_days') {
    return { ...base, ...buildFlushDateFilter(scope, olderThanDays) };
  }
  return base;
}

export function normalizeFlushRequest(body = {}) {
  const mode = VALID_FLUSH_MODES.has(body.mode) ? body.mode : 'selective';
  const scope = VALID_FLUSH_SCOPES.has(body.scope) ? body.scope : 'all';
  const olderThanDays = body.olderThanDays;
  const resetCounters = Boolean(body.resetCounters);
  const userFlushPolicy = VALID_USER_FLUSH_POLICIES.has(body.userFlushPolicy)
    ? body.userFlushPolicy
    : 'non_admin';
  const userRoles = Array.isArray(body.userRoles)
    ? Array.from(
        new Set(body.userRoles.map((r) => String(r).trim()).filter((r) => ROLES.includes(r)))
      )
    : [];

  let targets = Array.isArray(body.targets)
    ? Array.from(
        new Set(body.targets.map((t) => String(t).trim()).filter((t) => VALID_FLUSH_TARGETS.has(t)))
      )
    : [];

  if (mode === 'all_operational') {
    targets = ['tasks', 'ncrs', 'drns', 'dirs', 'counters', 'legacy'];
    if (body.includeUsers === true) {
      targets.push('users');
    }
  } else if (mode === 'counters_only') {
    targets = ['counters'];
  } else if (mode === 'rbac_reset') {
    targets = ['rbac'];
  } else if (resetCounters && !targets.includes('counters')) {
    targets.push('counters');
  }

  return {
    mode,
    scope: mode === 'counters_only' || mode === 'rbac_reset' ? 'all' : scope,
    olderThanDays,
    targets,
    resetCounters: mode === 'all_operational' || mode === 'counters_only' || resetCounters,
    userFlushPolicy,
    userRoles,
    confirmUserDeletion: Boolean(body.confirmUserDeletion),
  };
}

export async function verifyAdminFlushCredentials({
  adminDoc,
  password,
  verifyEmail,
  confirmPhrase,
}) {
  if (!adminDoc || !isAdminUser(adminDoc)) {
    const err = new Error('Only active Administration accounts can execute a database flush.');
    err.status = 403;
    throw err;
  }

  const normalizedPhrase = String(confirmPhrase || '').trim();
  if (normalizedPhrase !== FLUSH_CONFIRM_PHRASE) {
    const err = new Error(
      `Confirmation phrase mismatch. Type "${FLUSH_CONFIRM_PHRASE}" exactly to confirm.`
    );
    err.status = 400;
    throw err;
  }

  const hasPassword = Boolean(adminDoc.passwordHash);
  if (hasPassword) {
    const rawPassword = String(password || '');
    if (!rawPassword) {
      const err = new Error('Administrator password is required to flush database records.');
      err.status = 400;
      throw err;
    }
    if (!verifyPassword(rawPassword, adminDoc.passwordHash)) {
      const err = new Error('Incorrect administrator password. Database flush aborted.');
      err.status = 401;
      throw err;
    }
    return { verificationMethod: 'password' };
  }

  const expectedEmail = normalizeEmail(adminDoc.email);
  const enteredEmail = normalizeEmail(verifyEmail);
  if (!enteredEmail || enteredEmail !== expectedEmail) {
    const err = new Error(
      'Enter your exact Administrator email address to verify this Google-linked session (or set an account password in Password Settings).'
    );
    err.status = 401;
    throw err;
  }

  return { verificationMethod: 'oauth-email-match' };
}

export async function getAdminFlushSummary(req, res, next) {
  try {
    if (!isAdminUser(req.user)) {
      return res.status(403).json({
        error: 'Only Administration users can access Database Flush tools.',
      });
    }

    const [
      adminDoc,
      usersCount,
      usersAdminCount,
      usersRoleCountsRaw,
      tasksTotal,
      tasksClosed,
      ncrsTotal,
      drnsOnlyCount,
      ncrsClosedCount,
      drnsApprovedCount,
      dirsTotal,
      dirsApprovedCount,
      iirCounterCount,
      ncrCounterCount,
      drnCounterCount,
      dirCounterCount,
      rbacConfigCount,
      legacySummary,
    ] = await Promise.all([
      User.findById(req.user.id).select('+passwordHash').lean(),
      User.countDocuments({}),
      User.countDocuments({ role: 'Administration' }),
      User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
      Task.countDocuments({}),
      Task.countDocuments({
        $or: [{ status: 'Complete' }, { grnClosed: true }, { approvalStatus: 'Approved' }],
      }),
      Ncr.countDocuments({}),
      Ncr.countDocuments({ drnNumber: { $type: 'string', $ne: '' } }),
      Ncr.countDocuments({
        $and: [
          { $or: [{ drnNumber: { $exists: false } }, { drnNumber: '' }] },
          {
            $or: [
              { status: 'Closed' },
              { grnClosed: true },
              { managerDecision: 'Accept with Deviation' },
            ],
          },
        ],
      }),
      Ncr.countDocuments({
        drnNumber: { $type: 'string', $ne: '' },
        $or: [{ drnStatus: 'Approved' }, { status: 'Closed' }, { grnClosed: true }],
      }),
      Dir.countDocuments({}),
      Dir.countDocuments({ status: 'Approved' }),
      IirCounter.countDocuments({}),
      NcrCounter.countDocuments({}),
      DrnCounter.countDocuments({}),
      DirCounter.countDocuments({}),
      RbacConfig.countDocuments({}),
      listLegacyCollectionCounts(),
    ]);

    const ncrsOnlyCount = Math.max(0, ncrsTotal - drnsOnlyCount);
    const countersTotal =
      iirCounterCount + ncrCounterCount + drnCounterCount + dirCounterCount;
    const usersByRole = Object.fromEntries(ROLES.map((r) => [r, 0]));
    for (const entry of usersRoleCountsRaw || []) {
      if (entry?._id && Object.prototype.hasOwnProperty.call(usersByRole, entry._id)) {
        usersByRole[entry._id] = entry.count || 0;
      }
    }
    const usersNonAdminCount = Math.max(0, usersCount - usersAdminCount);

    return res.json({
      data: {
        confirmPhrase: FLUSH_CONFIRM_PHRASE,
        roles: ROLES,
        adminUser: {
          id: String(adminDoc?._id || req.user.id || ''),
          email: adminDoc?.email || req.user.email,
          name: adminDoc?.name || req.user.name,
          hasPassword: Boolean(adminDoc?.passwordHash),
        },
        preserved: {
          users: usersCount,
        },
        counts: {
          users: usersCount,
          usersAdmin: usersAdminCount,
          usersNonAdmin: usersNonAdminCount,
          usersDeletableExceptSelf: Math.max(0, usersCount - 1),
          usersByRole,
          tasks: tasksTotal,
          tasksClosed,
          tasksActive: Math.max(0, tasksTotal - tasksClosed),
          ncrs: ncrsOnlyCount,
          ncrsClosed: ncrsClosedCount,
          ncrsAllDocs: ncrsTotal,
          drns: drnsOnlyCount,
          drnsApproved: drnsApprovedCount,
          dirs: dirsTotal,
          dirsApproved: dirsApprovedCount,
          dirsPendingOrDraft: Math.max(0, dirsTotal - dirsApprovedCount),
          counters: countersTotal,
          countersDetail: {
            iir: iirCounterCount,
            ncr: ncrCounterCount,
            drn: drnCounterCount,
            dir: dirCounterCount,
          },
          rbacconfigs: rbacConfigCount,
          legacy: legacySummary.total,
          legacyCollections: legacySummary.collections,
        },
        operationalTotal:
          tasksTotal + ncrsTotal + dirsTotal + legacySummary.total,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function executeDatabaseFlush(req, res, next) {
  try {
    if (!isAdminUser(req.user)) {
      return res.status(403).json({
        error: 'Only Administration users can execute Database Flush.',
      });
    }

    const adminDoc = await User.findById(req.user.id).select('+passwordHash').lean();
    const verification = await verifyAdminFlushCredentials({
      adminDoc,
      password: req.body?.password,
      verifyEmail: req.body?.verifyEmail,
      confirmPhrase: req.body?.confirmPhrase,
    });

    const plan = normalizeFlushRequest(req.body);
    if (plan.targets.length === 0) {
      return res.status(400).json({
        error: 'Select at least one target collection or preset to flush.',
      });
    }

    if (plan.targets.includes('users') && !plan.confirmUserDeletion) {
      return res.status(400).json({
        error: 'Explicit acknowledgement is required before deleting user accounts.',
      });
    }

    const dateFilter = buildFlushDateFilter(plan.scope, plan.olderThanDays);
    const deletedCounts = {
      tasks: 0,
      ncrs: 0,
      drns: 0,
      dirs: 0,
      counters: 0,
      rbacconfigs: 0,
      legacy: 0,
      users: 0,
    };

    const scopesToPublish = new Set();

    if (plan.targets.includes('tasks')) {
      const taskQuery =
        plan.scope === 'closed_only'
          ? {
              $or: [
                { status: 'Complete' },
                { grnClosed: true },
                { approvalStatus: 'Approved' },
              ],
            }
          : { ...dateFilter };

      const taskRes = await Task.deleteMany(taskQuery);
      deletedCounts.tasks = taskRes.deletedCount || 0;
      scopesToPublish.add('tasks');
    }

    const flushNcrs = plan.targets.includes('ncrs');
    const flushDrns = plan.targets.includes('drns');

    if (flushNcrs || flushDrns) {
      if (flushNcrs && flushDrns) {
        const ncrQuery =
          plan.scope === 'closed_only'
            ? {
                $or: [
                  { status: 'Closed' },
                  { grnClosed: true },
                  { drnStatus: 'Approved' },
                  { managerDecision: 'Accept with Deviation' },
                ],
              }
            : { ...dateFilter };

        const bothRes = await Ncr.deleteMany(ncrQuery);
        deletedCounts.ncrs = bothRes.deletedCount || 0;
      } else if (flushNcrs) {
        const ncrOnlyBase = {
          $or: [{ drnNumber: { $exists: false } }, { drnNumber: '' }],
        };
        const ncrQuery =
          plan.scope === 'closed_only'
            ? {
                $and: [
                  ncrOnlyBase,
                  {
                    $or: [
                      { status: 'Closed' },
                      { grnClosed: true },
                      { managerDecision: 'Accept with Deviation' },
                    ],
                  },
                ],
              }
            : { ...ncrOnlyBase, ...dateFilter };
        const ncrRes = await Ncr.deleteMany(ncrQuery);
        deletedCounts.ncrs = ncrRes.deletedCount || 0;
      } else if (flushDrns) {
        const drnBase = { drnNumber: { $type: 'string', $ne: '' } };
        const drnQuery =
          plan.scope === 'closed_only'
            ? {
                ...drnBase,
                $or: [{ drnStatus: 'Approved' }, { status: 'Closed' }, { grnClosed: true }],
              }
            : { ...drnBase, ...dateFilter };
        const drnRes = await Ncr.deleteMany(drnQuery);
        deletedCounts.drns = drnRes.deletedCount || 0;
      }
      scopesToPublish.add('ncrs');
    }

    if (plan.targets.includes('dirs')) {
      const dirQuery =
        plan.scope === 'closed_only' ? { status: 'Approved' } : { ...dateFilter };
      const dirRes = await Dir.deleteMany(dirQuery);
      deletedCounts.dirs = dirRes.deletedCount || 0;
      scopesToPublish.add('dirs');
    }

    if (plan.targets.includes('counters')) {
      const [iirC, ncrC, drnC, dirC] = await Promise.all([
        IirCounter.deleteMany({}),
        NcrCounter.deleteMany({}),
        DrnCounter.deleteMany({}),
        DirCounter.deleteMany({}),
      ]);
      deletedCounts.counters =
        (iirC.deletedCount || 0) +
        (ncrC.deletedCount || 0) +
        (drnC.deletedCount || 0) +
        (dirC.deletedCount || 0);
    }

    if (plan.targets.includes('rbac')) {
      const rbacRes = await RbacConfig.deleteMany({});
      deletedCounts.rbacconfigs = rbacRes.deletedCount || 0;
      await ensureRbacConfigLoaded(true);
      scopesToPublish.add('rbac');
    }

    if (plan.targets.includes('legacy') && mongoose.connection.db) {
      const legacySummary = await listLegacyCollectionCounts();
      for (const col of legacySummary.collections) {
        const delRes = await mongoose.connection.db
          .collection(col.name)
          .deleteMany(plan.scope === 'older_than_days' ? { ...dateFilter } : {});
        deletedCounts.legacy += delRes.deletedCount || 0;
      }
    }

    if (plan.targets.includes('users')) {
      const userQuery = buildUserDeleteFilter({
        adminId: adminDoc._id,
        userFlushPolicy: plan.userFlushPolicy,
        userRoles: plan.userRoles,
        scope: plan.scope,
        olderThanDays: plan.olderThanDays,
      });
      const userRes = await User.deleteMany(userQuery);
      deletedCounts.users = userRes.deletedCount || 0;
      if (deletedCounts.users > 0) {
        scopesToPublish.add('users');
      }
    }

    const totalDeleted = Object.values(deletedCounts).reduce((sum, n) => sum + n, 0);
    const preservedUsersCount = await User.countDocuments({});
    const actorEmail = normalizeEmail(req.user?.email || '');

    for (const scope of scopesToPublish) {
      publishQmsEvent({ scope, action: 'flush', actorEmail });
    }

    return res.json({
      data: {
        mode: plan.mode,
        scope: plan.scope,
        olderThanDays: plan.scope === 'older_than_days' ? Number(plan.olderThanDays) : null,
        targets: plan.targets,
        verificationMethod: verification.verificationMethod,
        deletedCounts,
        totalDeleted,
        preservedUsersCount,
        executedBy: req.user?.email || '',
        executedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    return next(error);
  }
}
