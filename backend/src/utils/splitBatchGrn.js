import { Task } from '../models/Task.js';
import { Ncr } from '../models/Ncr.js';

function escapeRegExp(str = '') {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Resolves the canonical base Task ID for a split batch (e.g. "TSK-86354" from splitGroup.batchId
 * or from taskCode "TSK-86354-1").
 */
export function getSplitBatchKey(task) {
  const batchId = String(task?.splitGroup?.batchId || '').trim();
  if (batchId) return batchId;
  const splitTotal = Number(task?.splitGroup?.total || 0);
  if (splitTotal > 1) {
    const code = String(task?.taskCode || '').trim();
    const match = code.match(/^(.+)-\d+$/);
    if (match?.[1]) return match[1].trim();
  }
  return '';
}

export function isSplitTaskRecord(task) {
  const batchId = getSplitBatchKey(task);
  return Boolean(batchId) && Number(task?.splitGroup?.total || 0) > 1;
}

export function buildSplitSiblingsQuery(task) {
  const batchId = getSplitBatchKey(task);
  if (!batchId) return null;
  const codePrefixRegex = new RegExp(`^${escapeRegExp(batchId)}-\\d+$`, 'i');
  return {
    $or: [
      { 'splitGroup.batchId': batchId },
      { taskCode: codePrefixRegex },
    ],
  };
}

/**
 * Finds an existing GRN on a task or any sibling belonging to the same Task ID split batch.
 */
export async function getSplitBatchGrn(task) {
  const ownGrn = String(
    task?.details?.grnNumber || task?.details?.poOrGrnNumber || ''
  ).trim();
  if (ownGrn) return ownGrn;
  if (!isSplitTaskRecord(task)) return '';
  const query = buildSplitSiblingsQuery(task);
  if (!query) return '';
  const siblings = await Task.find(query).select('details');
  for (const sib of siblings) {
    const cand = String(
      sib?.details?.grnNumber || sib?.details?.poOrGrnNumber || ''
    ).trim();
    if (cand) return cand;
  }
  return '';
}

/**
 * Propagates a GRN entered on one split IIR across every sibling task in the same Task ID batch
 * (the entire lot) and their linked NCRs, without closing GRN early so the lot still awaits
 * final GRN Approval.
 */
export async function syncSplitBatchGrn({ task, grnNumber }) {
  const cleanGrn = String(grnNumber || '').trim();
  const batchId = getSplitBatchKey(task);
  if (!cleanGrn || !batchId || !isSplitTaskRecord(task)) {
    return { synced: false, batchId: '', syncedTaskCount: 0, siblingIds: [] };
  }

  const query = buildSplitSiblingsQuery(task);
  const siblings = await Task.find(query).select('_id subCategory details taskCode');
  if (!Array.isArray(siblings) || siblings.length === 0) {
    return { synced: false, batchId, syncedTaskCount: 0, siblingIds: [] };
  }

  const siblingIds = siblings.map((s) => s._id);
  const poOrGrnIds = siblings
    .filter(
      (s) =>
        s.subCategory === 'Bought - out (Consumables)' ||
        s.details?.poOrGrnNumber !== undefined
    )
    .map((s) => s._id);

  await Task.updateMany(
    { _id: { $in: siblingIds } },
    { $set: { 'details.grnNumber': cleanGrn } }
  );

  if (poOrGrnIds.length > 0) {
    await Task.updateMany(
      { _id: { $in: poOrGrnIds } },
      { $set: { 'details.poOrGrnNumber': cleanGrn } }
    );
  }

  await Ncr.updateMany(
    { taskId: { $in: siblingIds } },
    { $set: { grnNumber: cleanGrn } }
  );

  return {
    synced: true,
    batchId,
    syncedTaskCount: siblingIds.length,
    siblingIds,
  };
}

/**
 * Inspects whether a task (or its splitGroup siblings) has all split parts completed
 * and free of open NCRs before allowing GRN closure.
 */
export async function getSplitBatchStatus(
  task,
  { overrideCompletedTaskId = null, ignoreNcrId = null } = {}
) {
  if (!task) {
    return {
      isSplit: false,
      batchId: '',
      siblings: [],
      siblingIds: [],
      incompleteSiblings: [],
      openNcrs: [],
      canCloseGrn: true,
      completedCount: 0,
      totalCount: 0,
    };
  }

  const batchId = getSplitBatchKey(task);
  const isSplit = isSplitTaskRecord(task);
  const query = isSplit ? buildSplitSiblingsQuery(task) : null;

  const siblings =
    isSplit && query
      ? await Task.find(query).select('_id taskCode status splitGroup iirNumber')
      : [task];

  const siblingIds = siblings.map((s) => s._id);
  const overrideIdStr = overrideCompletedTaskId ? String(overrideCompletedTaskId) : '';
  const incompleteSiblings = siblings.filter(
    (s) => String(s._id) !== overrideIdStr && s.status !== 'Complete'
  );

  const openNcrQuery = {
    taskId: { $in: siblingIds },
    grnClosed: { $ne: true },
    $or: [
      { status: { $in: ['Review', 'Pending Approval'] } },
      { status: 'DRN Issued', drnStatus: { $ne: 'Approved' } },
    ],
  };
  if (ignoreNcrId) {
    openNcrQuery._id = { $ne: ignoreNcrId };
  }
  const openNcrs = await Ncr.find(openNcrQuery).select(
    '_id taskId ncrNumber drnNumber status drnStatus'
  );

  return {
    isSplit,
    batchId,
    siblings,
    siblingIds,
    incompleteSiblings,
    openNcrs,
    canCloseGrn: incompleteSiblings.length === 0 && openNcrs.length === 0,
    completedCount: siblings.length - incompleteSiblings.length,
    totalCount: siblings.length,
  };
}

export function buildSplitGrnBlockerMessage(splitStatus) {
  if (!splitStatus) return 'Cannot close GRN yet.';
  if (splitStatus.incompleteSiblings.length > 0) {
    const pendingCodes = splitStatus.incompleteSiblings
      .map((s) => s.taskCode)
      .filter(Boolean)
      .join(', ');
    return `Cannot close GRN until all split tasks complete (${splitStatus.completedCount}/${splitStatus.totalCount} complete; pending: ${pendingCodes || 'split tasks'}).`;
  }
  if (splitStatus.openNcrs.length > 0) {
    const unapprovedDrns = splitStatus.openNcrs.filter(
      (n) => n.status === 'DRN Issued' && n.drnStatus !== 'Approved'
    );
    if (unapprovedDrns.length > 0) {
      const drnCodes = unapprovedDrns
        .map((n) => n.drnNumber || n.ncrNumber)
        .filter(Boolean)
        .join(', ');
      return `Cannot close GRN yet: linked ${drnCodes || 'DRN'} requires QC Manager DRN Approval (confirming Part Name, Part No, Vendor Name & Rejection Reason) first.`;
    }
    const ncrCodes = splitStatus.openNcrs
      .map((n) => n.ncrNumber)
      .filter(Boolean)
      .join(', ');
    return `Cannot close GRN yet: linked ${ncrCodes || 'NCR'} requires NCR Approval first.`;
  }
  return '';
}

/**
 * Closes GRN across all tasks and resolved NCRs belonging to the given task IDs.
 */
export async function closeBatchGrnRecords({
  taskIds = [],
  actorEmail = '',
  actorName = '',
  closedAt = new Date(),
  managerNotes = '',
}) {
  if (!Array.isArray(taskIds) || taskIds.length === 0) return;

  await Task.updateMany(
    { _id: { $in: taskIds } },
    {
      $set: {
        'iirReport.grnClosed': true,
        'iirReport.grnClosedAt': closedAt,
        'iirReport.reviewedAt': closedAt,
        'iirReport.reviewedBy': actorEmail,
        'iirReport.reviewedByName': actorName,
        'iirReport.completedAt': closedAt,
        'iirReport.completedBy': actorEmail,
        'iirReport.completedByName': actorName,
        ...(managerNotes ? { 'iirReport.managerReviewNotes': managerNotes } : {}),
      },
    }
  );

  await Ncr.updateMany(
    { taskId: { $in: taskIds }, grnClosed: { $ne: true } },
    {
      $set: {
        grnClosed: true,
        grnClosedAt: closedAt,
        reviewedAt: closedAt,
        reviewedBy: actorEmail,
        reviewedByName: actorName,
      },
    }
  );
}
