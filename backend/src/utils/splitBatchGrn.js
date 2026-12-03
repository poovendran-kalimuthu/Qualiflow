import { Task } from '../models/Task.js';
import { Ncr } from '../models/Ncr.js';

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

  const batchId = String(task?.splitGroup?.batchId || '').trim();
  const splitTotal = Number(task?.splitGroup?.total || 0);
  const isSplit = Boolean(batchId) && splitTotal > 1;

  const siblings = isSplit
    ? await Task.find({ 'splitGroup.batchId': batchId }).select(
        '_id taskCode status splitGroup iirNumber'
      )
    : [task];

  const siblingIds = siblings.map((s) => s._id);
  const overrideIdStr = overrideCompletedTaskId ? String(overrideCompletedTaskId) : '';
  const incompleteSiblings = siblings.filter(
    (s) => String(s._id) !== overrideIdStr && s.status !== 'Complete'
  );

  const openNcrQuery = {
    taskId: { $in: siblingIds },
    status: { $in: ['Review', 'Pending Approval'] },
    grnClosed: { $ne: true },
  };
  if (ignoreNcrId) {
    openNcrQuery._id = { $ne: ignoreNcrId };
  }
  const openNcrs = await Ncr.find(openNcrQuery).select('_id taskId ncrNumber status');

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
