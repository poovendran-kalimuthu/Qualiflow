import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { BackupSystemState } from '../models/BackupSystemState.js';
import { getDBStatus } from '../config/db.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';
import { setInMemoryMaintenanceMode } from '../middleware/maintenanceMode.js';

const DEFAULT_LOCK_TTL_MS = 10 * 60 * 1000;
const PROCESS_LOCK_FILE = path.join(os.tmpdir(), 'qms-backup-restore-op.lock.json');

// Fast in-process mutual exclusion guard (checked before async DB calls)
let localOperationLock = null;

function isExpired(expiresAt) {
  if (!expiresAt) return true;
  const ts = new Date(expiresAt).getTime();
  return !Number.isFinite(ts) || ts <= Date.now();
}

export function getInProcessOperationLock() {
  if (localOperationLock && isExpired(localOperationLock.expiresAt)) {
    localOperationLock = null;
  }
  return localOperationLock;
}

export async function ensureSystemStateDoc(organizationId = 'default') {
  return BackupSystemState.findOneAndUpdate(
    { organizationId },
    { $setOnInsert: { organizationId } },
    { new: true, upsert: true }
  );
}

export async function acquireOperationLock({
  organizationId = 'default',
  operationType,
  operationId,
  initiatedBy = 'system',
  ttlMs = DEFAULT_LOCK_TTL_MS,
} = {}) {
  const existingLocal = getInProcessOperationLock();
  if (existingLocal) {
    const err = new Error(
      `Another ${existingLocal.operationType} operation (${existingLocal.operationId}) is already in progress.`
    );
    err.status = 409;
    err.code = 'CONCURRENT_OPERATION_LOCKED';
    throw err;
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);
  const lockOwner = crypto.randomUUID();
  const nextLock = {
    operationType,
    operationId,
    lockOwner,
    initiatedBy,
    startedAt: now,
    expiresAt,
  };

  // Synchronous in-process reservation before awaiting DB/FS I/O
  localOperationLock = nextLock;

  try {
    if (getDBStatus() === 'connected' && mongoose.connection.readyState === 1) {
      await ensureSystemStateDoc(organizationId);
      const updated = await BackupSystemState.findOneAndUpdate(
        {
          organizationId,
          $or: [
            { 'activeOperation.lockOwner': '' },
            { 'activeOperation.lockOwner': { $exists: false } },
            { 'activeOperation.expiresAt': null },
            { 'activeOperation.expiresAt': { $lte: now } },
          ],
        },
        { $set: { activeOperation: nextLock } },
        { new: true }
      );

      if (!updated || updated.activeOperation?.lockOwner !== lockOwner) {
        const current = await BackupSystemState.findOne({ organizationId }).lean();
        const op = current?.activeOperation || {};
        localOperationLock = null;
        const err = new Error(
          `Concurrent operation blocked: ${op.operationType || 'database'} (${op.operationId || 'active'}) started by ${op.initiatedBy || 'another process'} is currently running.`
        );
        err.status = 409;
        err.code = 'CONCURRENT_OPERATION_LOCKED';
        throw err;
      }
    }

    await fsp.writeFile(PROCESS_LOCK_FILE, JSON.stringify(nextLock), 'utf8').catch(() => {});
    return nextLock;
  } catch (err) {
    if (localOperationLock?.lockOwner === lockOwner) {
      localOperationLock = null;
    }
    throw err;
  }
}

export async function refreshOperationLock({
  organizationId = 'default',
  lockOwner,
  ttlMs = DEFAULT_LOCK_TTL_MS,
} = {}) {
  const nextExpiry = new Date(Date.now() + ttlMs);
  if (localOperationLock && localOperationLock.lockOwner === lockOwner) {
    localOperationLock.expiresAt = nextExpiry;
  }
  if (getDBStatus() === 'connected' && mongoose.connection.readyState === 1 && lockOwner) {
    await BackupSystemState.updateOne(
      { organizationId, 'activeOperation.lockOwner': lockOwner },
      { $set: { 'activeOperation.expiresAt': nextExpiry } }
    ).catch(() => {});
  }
}

export async function releaseOperationLock({
  organizationId = 'default',
  lockOwner,
  force = false,
} = {}) {
  if (force || (localOperationLock && localOperationLock.lockOwner === lockOwner)) {
    localOperationLock = null;
  }
  if (fs.existsSync(PROCESS_LOCK_FILE)) {
    try {
      const content = JSON.parse(await fsp.readFile(PROCESS_LOCK_FILE, 'utf8'));
      if (force || content?.lockOwner === lockOwner) {
        await fsp.rm(PROCESS_LOCK_FILE, { force: true });
      }
    } catch {
      await fsp.rm(PROCESS_LOCK_FILE, { force: true }).catch(() => {});
    }
  }
  if (getDBStatus() === 'connected' && mongoose.connection.readyState === 1) {
    const query = force
      ? { organizationId }
      : { organizationId, 'activeOperation.lockOwner': lockOwner };
    await BackupSystemState.updateOne(query, {
      $set: {
        activeOperation: {
          operationType: '',
          operationId: '',
          lockOwner: '',
          initiatedBy: '',
          startedAt: null,
          expiresAt: null,
        },
      },
    }).catch(() => {});
  }
}

export async function getSystemOperationState(organizationId = 'default') {
  const local = getInProcessOperationLock();
  if (getDBStatus() !== 'connected' || mongoose.connection.readyState !== 1) {
    return {
      activeOperation: local || { operationType: '', operationId: '', lockOwner: '' },
      maintenanceMode: { enabled: false },
    };
  }
  const doc = await BackupSystemState.findOne({ organizationId }).lean();
  const dbOp = doc?.activeOperation;
  const validDbOp = dbOp?.lockOwner && !isExpired(dbOp.expiresAt) ? dbOp : null;
  return {
    activeOperation: validDbOp || local || { operationType: '', operationId: '', lockOwner: '' },
    maintenanceMode: doc?.maintenanceMode || { enabled: false },
    schedule: doc?.schedule || null,
  };
}

export async function setMaintenanceMode({
  organizationId = 'default',
  enabled,
  reason = '',
  restoreId = '',
  actorEmail = 'system',
} = {}) {
  const state = enabled
    ? {
        enabled: true,
        reason: reason || 'Database restoration in progress. Application writes are temporarily paused.',
        restoreId: String(restoreId || ''),
        enabledBy: String(actorEmail || 'system'),
        enabledAt: new Date(),
      }
    : {
        enabled: false,
        reason: '',
        restoreId: '',
        enabledBy: '',
        enabledAt: null,
      };

  setInMemoryMaintenanceMode(state);

  if (getDBStatus() === 'connected' && mongoose.connection.readyState === 1) {
    await ensureSystemStateDoc(organizationId);
    await BackupSystemState.updateOne({ organizationId }, { $set: { maintenanceMode: state } });
  }

  publishQmsEvent({
    scope: 'maintenance',
    action: enabled ? 'enabled' : 'disabled',
    actorEmail,
    data: state,
  });

  return state;
}

export async function syncMaintenanceStateFromDb(organizationId = 'default') {
  try {
    if (getDBStatus() !== 'connected') return;
    const doc = await BackupSystemState.findOne({ organizationId }).lean();
    if (doc?.maintenanceMode) {
      setInMemoryMaintenanceMode(doc.maintenanceMode);
    }
  } catch {
    // Non-fatal startup sync
  }
}
