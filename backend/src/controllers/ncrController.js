import mongoose from 'mongoose';
import { DrnCounter, Ncr, NcrCounter, NCR_STATUSES } from '../models/Ncr.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { normalizeEmail } from '../config/rbac.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';
import {
  buildSplitGrnBlockerMessage,
  closeBatchGrnRecords,
  getSplitBatchGrn,
  getSplitBatchStatus,
} from '../utils/splitBatchGrn.js';

async function resolveReleaseRefStatus(linkedTask, ncr) {
  const subCategory = linkedTask?.subCategory || ncr?.subCategory || '';
  const category = linkedTask?.category || ncr?.category || '';
  if (subCategory === 'Sub - Assembly QC') {
    const workOrder = String(
      linkedTask?.details?.workOrderNumber ||
        linkedTask?.details?.productionOrderNumber ||
        ncr?.grnNumber ||
        ''
    ).trim();
    if (!workOrder) {
      return {
        hasRef: false,
        refLabel: 'Work Order No',
        error:
          'Production Order / Work Order No is mandatory before approving or closing this Sub - Assembly Work Order.',
      };
    }
    return { hasRef: true, refLabel: 'Work Order No', error: '' };
  }
  if (category === 'Inward Inspection') {
    const grnRef =
      String(
        linkedTask?.details?.grnNumber ||
          linkedTask?.details?.poOrGrnNumber ||
          ncr?.grnNumber ||
          ''
      ).trim() || (linkedTask ? await getSplitBatchGrn(linkedTask) : '');
    if (!grnRef) {
      return {
        hasRef: false,
        refLabel: 'GRN Number',
        error: 'GRN Number is mandatory before approving or closing this GRN.',
      };
    }
    return { hasRef: true, refLabel: 'GRN Number', error: '' };
  }
  return { hasRef: true, refLabel: '', error: '' };
}

function getFinancialYearCode(date = new Date()) {
  const month = date.getMonth();
  const fullYear = date.getFullYear();
  const startYear = (month >= 3 ? fullYear : fullYear - 1) % 100;
  const endYear = (startYear + 1) % 100;
  return `${String(startYear).padStart(2, '0')}-${String(endYear).padStart(2, '0')}`;
}

async function generateNextPrefixedNumber(CounterModel, DocModel, fieldName, docPrefix, date = new Date()) {
  const fy = getFinancialYearCode(date);
  const prefix = `${docPrefix}/${fy}`;

  const existingCounter = await CounterModel.findById(prefix);
  if (!existingCounter) {
    const existingDocs = await DocModel.find({
      [fieldName]: new RegExp(`^${docPrefix}/${fy}/\\d+$`),
    }).select(fieldName);
    let maxExisting = 0;
    for (const row of existingDocs) {
      const seqPart = Number(String(row[fieldName] || '').split('/').pop() || 0);
      if (Number.isFinite(seqPart) && seqPart > maxExisting) {
        maxExisting = seqPart;
      }
    }
    await CounterModel.findOneAndUpdate(
      { _id: prefix },
      { $setOnInsert: { seq: maxExisting } },
      { upsert: true }
    ).catch((err) => {
      if (err?.code !== 11000) throw err;
    });
  }

  const counter = await CounterModel.findByIdAndUpdate(
    prefix,
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  const nextSeq = String(counter?.seq || 1).padStart(4, '0');
  return `${prefix}/${nextSeq}`;
}

export function generateNextNcrNumber(date = new Date()) {
  return generateNextPrefixedNumber(NcrCounter, Ncr, 'ncrNumber', 'NCR', date);
}

export function generateNextDrnNumber(date = new Date()) {
  return generateNextPrefixedNumber(DrnCounter, Ncr, 'drnNumber', 'DRN', date);
}

/**
 * Resolve original inspector baseline metrics and build updated post-NCR logs
 * without mutating the inspector's original IIR disposition.
 */
function buildPostNcrTrackingUpdate({
  ncr,
  linkedTask,
  type,
  label,
  qty = 0,
  docNumber = '',
  postNcrDisposition = '',
  actorEmail = '',
  actorName = '',
  actedAt = new Date(),
  notes = '',
}) {
  const origNcrAccepted =
    ncr.inspectorAcceptedQty !== null && ncr.inspectorAcceptedQty !== undefined
      ? Number(ncr.inspectorAcceptedQty)
      : Number(ncr.acceptedQty || 0);
  const origNcrRejected =
    ncr.inspectorRejectedQty !== null && ncr.inspectorRejectedQty !== undefined
      ? Number(ncr.inspectorRejectedQty)
      : Number(ncr.rejectedQty || 0);

  const taskReport = linkedTask?.iirReport || {};
  const origIirAccepted =
    taskReport.inspectorAcceptedQty !== null && taskReport.inspectorAcceptedQty !== undefined
      ? Number(taskReport.inspectorAcceptedQty)
      : Number(taskReport.acceptedQty ?? ncr.acceptedQty ?? 0);
  const origIirRejected =
    taskReport.inspectorRejectedQty !== null && taskReport.inspectorRejectedQty !== undefined
      ? Number(taskReport.inspectorRejectedQty)
      : Number(taskReport.rejectedQty ?? ncr.rejectedQty ?? 0);
  const origDisposition =
    taskReport.inspectorDisposition || taskReport.disposition || 'Accepted';

  const actionEntry = {
    type,
    label,
    qty: Math.max(0, Number(qty || 0)),
    docNumber: String(docNumber || '').trim(),
    ncrNumber: String(ncr.ncrNumber || '').trim(),
    actorEmail,
    actorName,
    actedAt,
    notes: String(notes || '').trim(),
  };

  const nextNcrActions = [
    ...(Array.isArray(ncr.postNcrActions) ? ncr.postNcrActions : []),
    actionEntry,
  ];
  const nextTaskActions = [
    ...(Array.isArray(taskReport.postNcrActions) ? taskReport.postNcrActions : []),
    actionEntry,
  ];

  return {
    origNcrAccepted,
    origNcrRejected,
    origIirAccepted,
    origIirRejected,
    origDisposition,
    nextNcrActions,
    taskBaselineFields: {
      'iirReport.inspectorAcceptedQty': origIirAccepted,
      'iirReport.inspectorRejectedQty': origIirRejected,
      'iirReport.inspectorDisposition': origDisposition,
      'iirReport.postNcrDisposition': postNcrDisposition,
      'iirReport.postNcrActions': nextTaskActions,
    },
  };
}

export async function createOrUpdateNcrForTask({
  task,
  receivedQty,
  sampledQty,
  acceptedQty,
  rejectedQty,
  rejections,
  remarks,
  actorEmail,
  actorName,
}) {
  if (task?.category !== 'Inward Inspection') {
    return null;
  }
  const qcManager = await User.findOne({ role: 'QC Manager' }).sort({ createdAt: 1 });
  const details = task?.details || {};

  let ncrDoc = await Ncr.findOne({ taskId: task._id }).sort({ createdAt: -1 });
  const baseFields = {
    taskId: task._id,
    taskCode: task.taskCode || '',
    iirNumber: task.iirNumber || '',
    title: `NCR — ${task.title || task.subCategory || task.taskCode}`,
    category: task.category || '',
    subCategory: task.subCategory || '',
    partName: String(details.partName || details.assemblyName || details.deviceModel || '').trim(),
    partNumber: String(details.partNumber || details.serialNumber || '').trim(),
    vendorName: String(details.vendorName || details.supplierName || '').trim(),
    grnNumber:
      task?.subCategory === 'Sub - Assembly QC'
        ? String(details.workOrderNumber || details.lotNumber || '').trim()
        : task?.category === 'Device Inspection'
          ? String(
              details.productionOrderNumber || details.workOrderNumber || details.lotNumber || ''
            ).trim()
          : String(details.grnNumber || details.poOrGrnNumber || details.lotNumber || '').trim(),
    receivedQty,
    sampledQty,
    acceptedQty,
    rejectedQty,
    rejections,
    remarks: remarks || '',
    status: 'Review',
    assignedToRole: 'QC Manager',
    assignedToEmail: qcManager ? normalizeEmail(qcManager.email) : '',
    assignedToName: qcManager ? qcManager.name : 'QC Manager',
  };

  if (ncrDoc) {
    Object.assign(ncrDoc, baseFields);
    await ncrDoc.save();
    return ncrDoc;
  }

  const ncrNumber = await generateNextNcrNumber(new Date());
  ncrDoc = await Ncr.create({
    ncrNumber,
    ...baseFields,
    createdBy: normalizeEmail(actorEmail),
    createdByName: String(actorName || actorEmail).trim(),
  });
  return ncrDoc;
}

export async function listNcrs(req, res, next) {
  try {
    const query = {};
    if (req.query.status && NCR_STATUSES.includes(req.query.status)) {
      query.status = req.query.status;
    }
    const limitNum = Number(req.query.limit || 0);
    const hasLimit = Number.isFinite(limitNum) && limitNum > 0;
    const clampedLimit = hasLimit ? Math.min(200, Math.max(1, Math.floor(limitNum))) : 0;
    if (req.query.cursor) {
      const cursorDate = new Date(req.query.cursor);
      if (!Number.isNaN(cursorDate.getTime())) {
        query.createdAt = { $lt: cursorDate };
      }
    }
    let ncrQuery = Ncr.find(query).sort({ createdAt: -1 });
    if (hasLimit) {
      ncrQuery = ncrQuery.limit(clampedLimit + 1);
    }
    const rawItems = await ncrQuery.lean();
    const hasMore = hasLimit && rawItems.length > clampedLimit;
    const items = hasMore ? rawItems.slice(0, clampedLimit) : rawItems;
    const nextCursor =
      hasMore && items.length > 0 ? items[items.length - 1].createdAt?.toISOString?.() || null : null;
    return res.json({ data: items, ...(hasLimit ? { nextCursor, hasMore } : {}) });
  } catch (error) {
    return next(error);
  }
}

export async function reviewNcr(req, res, next) {
  try {
    const role = req.user?.role;
    const isManagerOrAdmin =
      req.user?.permissions?.approvals?.approve !== undefined
        ? Boolean(req.user.permissions.approvals.approve)
        : role === 'QC Manager' || role === 'Administration';
    const canWorkNcr =
      req.user?.permissions?.ncrs?.work !== undefined
        ? Boolean(req.user.permissions.ncrs.work) || isManagerOrAdmin
        : isManagerOrAdmin || role === 'QC Engineer' || role === 'QC Engineer Vendor Line';
    if (!canWorkNcr) {
      return res.status(403).json({
        error: 'Access denied: your role cannot work on NCR records.',
      });
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid NCR ID.' });
    }

    const ncr = await Ncr.findById(req.params.id);
    if (!ncr) {
      return res.status(404).json({ error: 'NCR record not found.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const rawAction = String(req.body?.action || '').trim();
    const managerNotes = String(req.body?.managerNotes ?? '').trim();
    const deviationRef = String(req.body?.deviationRef ?? '').trim();

    if (rawAction === 'close_grn' && role !== 'QC Manager') {
      return res.status(403).json({
        error: 'Access denied: GRN approval and closure can only be performed by a QC Manager.',
      });
    }

    if (
      !isManagerOrAdmin &&
      ['approve_ncr', 'approve_drn', 'update_drn', 'return_to_engineer'].includes(
        rawAction
      )
    ) {
      return res.status(403).json({
        error:
          'Only a QC Manager or Administrator can approve NCRs, approve or edit DRNs.',
      });
    }

    const ACTION_TO_PROPOSAL = {
      move_to_drn: 'DRN',
      approve_to_iir: 'Move to IIR',
      conditionally_approved: 'Conditionally Approved',
      accept_with_deviation: 'Accepted with Deviation',
    };
    const PROPOSAL_TO_ACTION = {
      DRN: 'move_to_drn',
      'Move to IIR': 'approve_to_iir',
      'Conditionally Approved': 'conditionally_approved',
      'Accepted with Deviation': 'accept_with_deviation',
    };

    const action =
      rawAction === 'approve_ncr'
        ? PROPOSAL_TO_ACTION[req.body?.proposedDisposition || ncr.proposedDisposition] ||
          'approve_to_iir'
        : !isManagerOrAdmin && ACTION_TO_PROPOSAL[rawAction]
          ? 'submit_for_approval'
          : rawAction;

    if (action === 'update_details') {
      const nextPartName = String(req.body?.partName ?? '').trim();
      const nextPartNumber = String(req.body?.partNumber ?? '').trim();
      const nextVendorName = String(req.body?.vendorName ?? '').trim();
      if (!nextPartName || !nextVendorName) {
        return res.status(400).json({
          error: 'Part Name and Vendor Name are required.',
        });
      }
      ncr.partName = nextPartName;
      ncr.partNumber = nextPartNumber;
      ncr.vendorName = nextVendorName;
      ncr.title = nextPartNumber
        ? `NCR — ${nextPartName} (${nextPartNumber})`
        : `NCR — ${nextPartName}`;
      await ncr.save();

      if (ncr.taskId) {
        const linkedTask = await Task.findById(ncr.taskId);
        if (linkedTask) {
          const prevDetails =
            linkedTask.details && typeof linkedTask.details === 'object' ? linkedTask.details : {};
          const detailKeyName =
            prevDetails.assemblyName && !prevDetails.partName ? 'assemblyName' : 'partName';
          const vendorKeyName =
            prevDetails.supplierName && !prevDetails.vendorName ? 'supplierName' : 'vendorName';
          linkedTask.details = {
            ...prevDetails,
            [detailKeyName]: nextPartName,
            ...(nextPartNumber || prevDetails.partNumber !== undefined
              ? { partNumber: nextPartNumber }
              : {}),
            [vendorKeyName]: nextVendorName,
          };
          linkedTask.title = nextPartNumber
            ? `${nextPartName} (${nextPartNumber})`
            : nextPartName;
          if (typeof linkedTask.markModified === 'function') {
            linkedTask.markModified('details');
          }
          await linkedTask.save();
        }
      }

      publishQmsEvent({ scope: 'ncrs', action: 'update_details', entityId: ncr._id, actorEmail });
      if (ncr.taskId) {
        publishQmsEvent({ scope: 'tasks', action: 'update', entityId: ncr.taskId, actorEmail });
      }
      return res.json({ data: ncr });
    }

    const now = new Date();
    const hasIncomingActivities = Array.isArray(req.body?.capaActivities);
    if (hasIncomingActivities) {
      const normalizedActivities = req.body.capaActivities
        .map((entry) => ({
          rejectionReason: String(entry?.rejectionReason ?? '').trim(),
          rootCause: String(entry?.rootCause ?? '').trim(),
          correctiveAction: String(entry?.correctiveAction ?? '').trim(),
          preventiveAction: String(entry?.preventiveAction ?? '').trim(),
          addedBy: actorEmail,
          addedByName: actorName,
          addedAt: now,
        }))
        .filter(
          (item) => item.rootCause || item.correctiveAction || item.preventiveAction
        );

      ncr.capaActivities = normalizedActivities;
      const primary = normalizedActivities[0] || {};
      ncr.capa = {
        rootCause: normalizedActivities
          .map((a) => a.rootCause)
          .filter(Boolean)
          .join(' | '),
        correctiveAction: normalizedActivities
          .map((a) => a.correctiveAction)
          .filter(Boolean)
          .join(' | '),
        preventiveAction: normalizedActivities
          .map((a) => a.preventiveAction)
          .filter(Boolean)
          .join(' | '),
        addedBy: normalizedActivities.length > 0 ? primary.addedBy || actorEmail : '',
        addedByName: normalizedActivities.length > 0 ? primary.addedByName || actorName : '',
        addedAt: normalizedActivities.length > 0 ? now : undefined,
      };
    } else if (req.body?.capa && typeof req.body.capa === 'object') {
      const rootCause = String(req.body.capa.rootCause ?? ncr.capa?.rootCause ?? '').trim();
      const correctiveAction = String(
        req.body.capa.correctiveAction ?? ncr.capa?.correctiveAction ?? ''
      ).trim();
      const preventiveAction = String(
        req.body.capa.preventiveAction ?? ncr.capa?.preventiveAction ?? ''
      ).trim();
      ncr.capa = {
        rootCause,
        correctiveAction,
        preventiveAction,
        addedBy: actorEmail,
        addedByName: actorName,
        addedAt: now,
      };
      if (rootCause || correctiveAction || preventiveAction) {
        ncr.capaActivities = [
          {
            rejectionReason: String(req.body.capa.rejectionReason ?? '').trim(),
            rootCause,
            correctiveAction,
            preventiveAction,
            addedBy: actorEmail,
            addedByName: actorName,
            addedAt: now,
          },
        ];
      } else {
        ncr.capaActivities = [];
      }
    }

    if (req.body?.managerNotes !== undefined) {
      ncr.managerNotes = managerNotes;
    }

    const hasCapaDetails = Boolean(
      (Array.isArray(ncr.capaActivities) &&
        ncr.capaActivities.some(
          (a) => a?.rootCause?.trim() || a?.correctiveAction?.trim() || a?.preventiveAction?.trim()
        )) ||
        ncr.capa?.rootCause?.trim() ||
        ncr.capa?.correctiveAction?.trim() ||
        ncr.capa?.preventiveAction?.trim()
    );

    if (action === 'submit_for_approval') {
      if (!hasCapaDetails) {
        return res.status(400).json({
          error: 'Please enter CAPA details before submitting this NCR for approval.',
        });
      }
      const chosenProposal =
        ACTION_TO_PROPOSAL[rawAction] ||
        (PROPOSAL_TO_ACTION[req.body?.proposedDisposition] ? req.body.proposedDisposition : '') ||
        ncr.proposedDisposition ||
        'Move to IIR';

      let proposedCondQty = 0;
      if (chosenProposal === 'Conditionally Approved') {
        const currentRej = Math.max(0, Number(ncr.rejectedQty || 0));
        const rawCond = req.body?.conditionalQty ?? ncr.proposedConditionalQty;
        const parsedCond =
          rawCond !== undefined && rawCond !== null && String(rawCond).trim() !== ''
            ? Number(rawCond)
            : currentRej;
        if (!Number.isFinite(parsedCond) || parsedCond <= 0) {
          return res.status(400).json({
            error: 'Enter a valid Conditionally Approved quantity greater than 0.',
          });
        }
        if (currentRej > 0 && parsedCond > currentRej) {
          return res.status(400).json({
            error: `Conditionally Approved Qty (${parsedCond}) cannot exceed Rejected Qty (${currentRej}).`,
          });
        }
        proposedCondQty = parsedCond;
      }

      ncr.status = 'Pending Approval';
      ncr.proposedDisposition = chosenProposal;
      ncr.proposedConditionalQty = proposedCondQty;
      if (deviationRef) ncr.deviationRef = deviationRef;
      if (managerNotes) ncr.engineerNotes = managerNotes;
      ncr.submittedForApprovalAt = new Date();
      ncr.submittedForApprovalBy = actorEmail;
      ncr.submittedForApprovalByName = actorName;
      ncr.grnClosed = false;
      ncr.grnClosedAt = null;
      ncr.managerDecision = `Engineer Completed (${chosenProposal}) — Pending QC Manager Approval`;
      await ncr.save();

      publishQmsEvent({
        scope: 'ncrs',
        action: 'submit_for_approval',
        entityId: ncr._id,
        actorEmail,
      });
      return res.json({ data: ncr });
    }

    if (action === 'return_to_engineer') {
      ncr.status = 'Review';
      ncr.reviewedAt = new Date();
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;
      ncr.managerDecision = 'Returned to QC Engineer for revision';
      await ncr.save();
      publishQmsEvent({
        scope: 'ncrs',
        action: 'return_to_engineer',
        entityId: ncr._id,
        actorEmail,
      });
      return res.json({ data: ncr });
    }

    if (action === 'save_capa') {
      const isClosedOrDrnIssued =
        Boolean(ncr.grnClosed) ||
        Boolean(ncr.drnNumber) ||
        ncr.status === 'DRN Issued' ||
        Number(ncr.rejectedQty || 0) <= 0;
      if (isClosedOrDrnIssued && role !== 'QC Manager') {
        return res.status(403).json({
          error: 'Only a QC Manager can edit CAPA after NCR disposition, DRN issue, or GRN closure.',
        });
      }
      if (!hasCapaDetails) {
        return res.status(400).json({
          error: 'Enter at least Root Cause, Corrective Action, or Preventive Action to save CAPA.',
        });
      }
      await ncr.save();
      publishQmsEvent({ scope: 'ncrs', action: 'save_capa', entityId: ncr._id, actorEmail });
      return res.json({ data: ncr });
    }

    if (action === 'move_to_drn') {
      if (ncr.category && ncr.category !== 'Inward Inspection') {
        return res.status(400).json({
          error: 'DRN cycle is only eligible for Inward Inspection NCR records, not FIR or VIR.',
        });
      }
      if (!hasCapaDetails) {
        return res.status(400).json({
          error: 'Please enter CAPA details before rejecting and moving to DRN.',
        });
      }
      const remainingToReject = Math.max(0, Number(ncr.rejectedQty || 0));
      if (remainingToReject <= 0 && !ncr.drnNumber) {
        return res.status(400).json({
          error: 'No remaining rejected quantity to move to DRN.',
        });
      }
      if (!ncr.drnNumber) {
        ncr.drnNumber = await generateNextDrnNumber(new Date());
      }
      const reviewedAt = new Date();
      const linkedTaskForDrn = ncr.taskId ? await Task.findById(ncr.taskId) : null;
      const priorCondApproved = Math.max(0, Number(ncr.conditionallyApprovedQty || 0));
      const postNcrDisposition =
        priorCondApproved > 0 ? 'Conditionally Approved + DRN Issued' : 'DRN Issued';
      const tracking = buildPostNcrTrackingUpdate({
        ncr,
        linkedTask: linkedTaskForDrn,
        type: 'move_to_drn',
        label: 'Rejected & Moved to DRN',
        qty: remainingToReject,
        docNumber: ncr.drnNumber,
        postNcrDisposition,
        actorEmail,
        actorName,
        actedAt: reviewedAt,
        notes: ncr.managerNotes || '',
      });

      ncr.inspectorAcceptedQty = tracking.origNcrAccepted;
      ncr.inspectorRejectedQty = tracking.origNcrRejected;
      ncr.rejectedToDrnQty = remainingToReject;
      ncr.postNcrActions = tracking.nextNcrActions;
      ncr.status = 'DRN Issued';
      ncr.drnStatus = 'Pending Approval';
      ncr.drnApprovedAt = null;
      ncr.drnApprovedBy = '';
      ncr.drnApprovedByName = '';
      ncr.dispositionPath = 'DRN';
      ncr.proposedDisposition = '';
      ncr.proposedConditionalQty = 0;
      ncr.managerDecision =
        priorCondApproved > 0
          ? `Rejected ${remainingToReject} pcs & Moved to DRN (${ncr.drnNumber}) (+${priorCondApproved} pcs Conditionally Approved) — Pending QC Manager DRN Approval`
          : `Rejected & Moved to DRN (${ncr.drnNumber}) — Pending QC Manager DRN Approval`;
      ncr.grnClosed = false;
      ncr.grnClosedAt = null;
      ncr.reviewedAt = reviewedAt;
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;

      await ncr.save();

      const nextTaskStatusForDrn =
        linkedTaskForDrn?.status === 'Complete' ? 'Complete' : 'Review';

      await Task.updateOne(
        { _id: ncr.taskId },
        {
          $set: {
            status: nextTaskStatusForDrn,
            ...tracking.taskBaselineFields,
            'iirReport.drnNumber': ncr.drnNumber,
            'iirReport.rejectedToDrnQty': remainingToReject,
            'iirReport.grnClosed': false,
            'iirReport.grnClosedAt': null,
            'iirReport.reviewedAt': reviewedAt,
            'iirReport.reviewedBy': actorEmail,
            'iirReport.reviewedByName': actorName,
            ...(ncr.managerNotes
              ? { 'iirReport.managerReviewNotes': ncr.managerNotes }
              : { 'iirReport.managerReviewNotes': ncr.managerDecision }),
          },
        }
      );

      publishQmsEvent({ scope: 'ncrs', action: 'move_to_drn', entityId: ncr._id, actorEmail });
      publishQmsEvent({ scope: 'tasks', action: 'update', entityId: ncr.taskId, actorEmail });
      return res.json({ data: ncr });
    }

    if (action === 'accept_with_deviation') {
      if (!hasCapaDetails) {
        return res.status(400).json({
          error: 'Please enter CAPA details before accepting with deviation.',
        });
      }
      const linkedTask = ncr.taskId ? await Task.findById(ncr.taskId) : null;
      const splitStatus = await getSplitBatchStatus(linkedTask, {
        overrideCompletedTaskId: linkedTask?._id,
        ignoreNcrId: ncr._id,
      });
      const releaseRef = await resolveReleaseRefStatus(linkedTask, ncr);
      const canCloseNow = splitStatus.canCloseGrn && releaseRef.hasRef;
      const reviewedAt = new Date();
      const remainingDevQty = Math.max(0, Number(ncr.rejectedQty || 0));
      const tracking = buildPostNcrTrackingUpdate({
        ncr,
        linkedTask,
        type: 'accept_with_deviation',
        label: deviationRef
          ? `Accepted with Deviation (${deviationRef})`
          : 'Accepted with Deviation',
        qty: remainingDevQty,
        docNumber: deviationRef || ncr.ncrNumber || '',
        postNcrDisposition: 'Accepted with Deviation',
        actorEmail,
        actorName,
        actedAt: reviewedAt,
        notes: ncr.managerNotes || '',
      });
      const devClearedAccepted = Math.max(
        tracking.origIirAccepted + Number(ncr.conditionallyApprovedQty || 0) + remainingDevQty,
        Number(linkedTask?.iirReport?.acceptedQty ?? ncr.acceptedQty ?? 0)
      );

      ncr.inspectorAcceptedQty = tracking.origNcrAccepted;
      ncr.inspectorRejectedQty = tracking.origNcrRejected;
      ncr.postNcrActions = tracking.nextNcrActions;
      ncr.status = 'Accepted with Deviation';
      ncr.dispositionPath = 'Accepted with Deviation';
      if (deviationRef) ncr.deviationRef = deviationRef;
      ncr.managerDecision = canCloseNow
        ? deviationRef
          ? `Accepted with Deviation (${deviationRef}) & GRN Closed`
          : 'Accepted with Deviation & GRN Closed'
        : !releaseRef.hasRef
          ? `${deviationRef ? `Accepted with Deviation (${deviationRef})` : 'Accepted with Deviation'} — Pending ${releaseRef.refLabel}`
          : `${deviationRef ? `Accepted with Deviation (${deviationRef})` : 'Accepted with Deviation'} — Pending Split Batch (${splitStatus.completedCount}/${splitStatus.totalCount} complete)`;
      ncr.grnClosed = canCloseNow;
      ncr.grnClosedAt = canCloseNow ? reviewedAt : null;
      ncr.reviewedAt = reviewedAt;
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;

      await ncr.save();

      await Task.updateOne(
        { _id: ncr.taskId },
        {
          $set: {
            status: releaseRef.hasRef ? 'Complete' : 'Review',
            ...tracking.taskBaselineFields,
            'iirReport.acceptedQty': devClearedAccepted,
            'iirReport.rejectedQty': 0,
            ...(deviationRef ? { 'iirReport.deviationRef': deviationRef } : {}),
            'iirReport.grnClosed': canCloseNow,
            'iirReport.grnClosedAt': canCloseNow ? reviewedAt : null,
            'iirReport.reviewedAt': reviewedAt,
            'iirReport.reviewedBy': actorEmail,
            'iirReport.reviewedByName': actorName,
            ...(ncr.managerNotes
              ? { 'iirReport.managerReviewNotes': ncr.managerNotes }
              : {
                  'iirReport.managerReviewNotes':
                    ncr.managerDecision || 'Accepted with Deviation',
                }),
            'iirReport.completedAt': reviewedAt,
            'iirReport.completedBy': actorEmail,
            'iirReport.completedByName': actorName,
          },
        }
      );

      if (canCloseNow && splitStatus.isSplit) {
        await closeBatchGrnRecords({
          taskIds: splitStatus.siblingIds,
          actorEmail,
          actorName,
          closedAt: reviewedAt,
          managerNotes: ncr.managerNotes || '',
        });
      }

      publishQmsEvent({ scope: 'ncrs', action: 'accept_with_deviation', entityId: ncr._id, actorEmail });
      publishQmsEvent({ scope: 'tasks', action: 'update', entityId: ncr.taskId, actorEmail });
      return res.json({ data: ncr });
    }

    if (action === 'approve_to_iir') {
      if (!hasCapaDetails) {
        return res.status(400).json({
          error: 'Please enter CAPA details before moving this NCR to IIR.',
        });
      }
      const clearedLotQty =
        Number(ncr.receivedQty || 0) > 0
          ? Number(ncr.receivedQty)
          : Number(ncr.acceptedQty || 0) + Number(ncr.rejectedQty || 0);
      const reviewedAt = new Date();
      const movedBackQty = Math.max(0, Number(ncr.rejectedQty || 0));
      const linkedTaskForIir = ncr.taskId ? await Task.findById(ncr.taskId) : null;
      const tracking = buildPostNcrTrackingUpdate({
        ncr,
        linkedTask: linkedTaskForIir,
        type: 'approve_to_iir',
        label: 'Moved to IIR (All Accepted)',
        qty: movedBackQty,
        docNumber: ncr.iirNumber || 'IIR',
        postNcrDisposition: 'Moved to IIR (Accepted)',
        actorEmail,
        actorName,
        actedAt: reviewedAt,
        notes: ncr.managerNotes || '',
      });

      ncr.inspectorAcceptedQty = tracking.origNcrAccepted;
      ncr.inspectorRejectedQty = tracking.origNcrRejected;
      ncr.postNcrActions = tracking.nextNcrActions;
      ncr.status = 'Approved';
      ncr.dispositionPath = 'Approved';
      ncr.managerDecision = `Moved to IIR (${ncr.iirNumber || 'IIR'}) — Pending GRN Approval`;
      ncr.grnClosed = false;
      ncr.grnClosedAt = null;
      ncr.reviewedAt = reviewedAt;
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;

      await ncr.save();

      const nextTaskStatusForIir =
        linkedTaskForIir?.status === 'Complete' ? 'Complete' : 'Review';

      await Task.updateOne(
        { _id: ncr.taskId },
        {
          $set: {
            status: nextTaskStatusForIir,
            ...tracking.taskBaselineFields,
            'iirReport.acceptedQty': clearedLotQty,
            'iirReport.rejectedQty': 0,
            'iirReport.grnClosed': false,
            'iirReport.grnClosedAt': null,
            'iirReport.reviewedAt': reviewedAt,
            'iirReport.reviewedBy': actorEmail,
            'iirReport.reviewedByName': actorName,
            ...(ncr.managerNotes
              ? { 'iirReport.managerReviewNotes': ncr.managerNotes }
              : { 'iirReport.managerReviewNotes': ncr.managerDecision }),
          },
        }
      );

      publishQmsEvent({ scope: 'ncrs', action: 'approve_to_iir', entityId: ncr._id, actorEmail });
      publishQmsEvent({ scope: 'tasks', action: 'update', entityId: ncr.taskId, actorEmail });
      return res.json({ data: ncr });
    }

    if (action === 'approve_drn') {
      if (ncr.category && ncr.category !== 'Inward Inspection') {
        return res.status(400).json({
          error: 'DRN approval is only eligible for Inward Inspection NCR records, not FIR or VIR.',
        });
      }
      if (ncr.status !== 'DRN Issued' && !ncr.drnNumber) {
        return res.status(400).json({
          error: 'Issue a DRN from rejected NCR quantities before approving DRN.',
        });
      }
      const confirmedPartName = String(req.body?.partName ?? '').trim();
      const confirmedPartNumber = String(req.body?.partNumber ?? '').trim();
      const confirmedVendorName = String(req.body?.vendorName ?? '').trim();
      const confirmedRejectionReason = String(req.body?.rejectionReason ?? '').trim();
      const confirmedInvoiceNumber = String(req.body?.invoiceNumber ?? '').trim();
      const confirmedPoNumber = String(req.body?.poNumber ?? '').trim();
      const detailsConfirmed = req.body?.detailsConfirmed === true;

      if (
        !confirmedPartName ||
        !confirmedPartNumber ||
        !confirmedVendorName ||
        !confirmedRejectionReason ||
        !confirmedInvoiceNumber ||
        !confirmedPoNumber ||
        !detailsConfirmed
      ) {
        return res.status(400).json({
          error:
            'QC Manager must confirm the correct Part Name, Part No, Vendor Name, Rejection Reason, Invoice Number, and PO Number before approving this DRN.',
        });
      }

      const approvedAt = new Date();
      ncr.partName = confirmedPartName;
      ncr.partNumber = confirmedPartNumber;
      ncr.vendorName = confirmedVendorName;
      ncr.invoiceNumber = confirmedInvoiceNumber;
      ncr.poNumber = confirmedPoNumber;
      ncr.title = `NCR — ${confirmedPartName} (${confirmedPartNumber})`;
      if (!Array.isArray(ncr.rejections) || ncr.rejections.length === 0) {
        ncr.rejections = [
          {
            qty: Math.max(0, Number(ncr.rejectedToDrnQty || ncr.rejectedQty || 0)),
            reason: confirmedRejectionReason,
            observedMeasurement: '',
          },
        ];
      } else if (ncr.rejections.length === 1) {
        ncr.rejections[0].reason = confirmedRejectionReason;
      }

      ncr.drnStatus = 'Approved';
      ncr.drnApprovedAt = approvedAt;
      ncr.drnApprovedBy = actorEmail;
      ncr.drnApprovedByName = actorName;
      ncr.drnApprovalConfirmation = {
        partName: confirmedPartName,
        partNumber: confirmedPartNumber,
        vendorName: confirmedVendorName,
        rejectionReason: confirmedRejectionReason,
        invoiceNumber: confirmedInvoiceNumber,
        poNumber: confirmedPoNumber,
        confirmedBy: actorEmail,
        confirmedByName: actorName,
        confirmedAt: approvedAt,
      };
      ncr.reviewedAt = approvedAt;
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;

      const linkedTask = ncr.taskId ? await Task.findById(ncr.taskId) : null;
      if (linkedTask) {
        const prevDetails =
          linkedTask.details && typeof linkedTask.details === 'object' ? linkedTask.details : {};
        const detailKeyName =
          prevDetails.assemblyName && !prevDetails.partName ? 'assemblyName' : 'partName';
        const vendorKeyName =
          prevDetails.supplierName && !prevDetails.vendorName ? 'supplierName' : 'vendorName';
        linkedTask.details = {
          ...prevDetails,
          [detailKeyName]: confirmedPartName,
          partNumber: confirmedPartNumber,
          [vendorKeyName]: confirmedVendorName,
          invoiceNumber: confirmedInvoiceNumber,
          poNumber: confirmedPoNumber,
        };
        linkedTask.title = `${confirmedPartName} (${confirmedPartNumber})`;
        if (typeof linkedTask.markModified === 'function') {
          linkedTask.markModified('details');
        }
        await linkedTask.save();
      }

      ncr.grnClosed = false;
      ncr.grnClosedAt = null;
      ncr.managerDecision = `DRN Approved (${ncr.drnNumber}) · Confirmed ${confirmedPartName} (${confirmedPartNumber}) / ${confirmedVendorName} · Pending GRN Verification & Approval`;

      await ncr.save();

      if (ncr.taskId) {
        await Task.updateOne(
          { _id: ncr.taskId },
          {
            $set: {
              status: 'Complete',
              'iirReport.grnClosed': false,
              'iirReport.grnClosedAt': null,
              'iirReport.reviewedAt': approvedAt,
              'iirReport.reviewedBy': actorEmail,
              'iirReport.reviewedByName': actorName,
              'iirReport.completedAt': approvedAt,
              'iirReport.completedBy': actorEmail,
              'iirReport.completedByName': actorName,
              ...(ncr.managerNotes ? { 'iirReport.managerReviewNotes': ncr.managerNotes } : {}),
            },
          }
        );
      }

      publishQmsEvent({ scope: 'ncrs', action: 'approve_drn', entityId: ncr._id, actorEmail });
      publishQmsEvent({ scope: 'tasks', action: 'update', entityId: ncr.taskId, actorEmail });
      return res.json({ data: ncr });
    }

    if (action === 'update_drn') {
      if (ncr.category && ncr.category !== 'Inward Inspection') {
        return res.status(400).json({
          error: 'DRN editing is only eligible for Inward Inspection NCR records, not FIR or VIR.',
        });
      }
      if (ncr.status !== 'DRN Issued' && !ncr.drnNumber) {
        return res.status(400).json({
          error: 'Issue a DRN from rejected NCR quantities before editing DRN.',
        });
      }

      const nextPartName = String(req.body?.partName ?? '').trim();
      const nextPartNumber = String(req.body?.partNumber ?? '').trim();
      const nextVendorName = String(req.body?.vendorName ?? '').trim();
      const nextRejectionReason = String(req.body?.rejectionReason ?? '').trim();
      const hasGrnNumber = req.body?.grnNumber !== undefined;
      const nextGrnNumber = hasGrnNumber ? String(req.body.grnNumber ?? '').trim() : ncr.grnNumber;
      const hasInvoiceNumber = req.body?.invoiceNumber !== undefined;
      const nextInvoiceNumber = hasInvoiceNumber
        ? String(req.body.invoiceNumber ?? '').trim()
        : ncr.invoiceNumber || ncr.drnApprovalConfirmation?.invoiceNumber || '';
      const hasPoNumber = req.body?.poNumber !== undefined;
      const nextPoNumber = hasPoNumber
        ? String(req.body.poNumber ?? '').trim()
        : ncr.poNumber || ncr.drnApprovalConfirmation?.poNumber || '';

      if (!nextPartName || !nextPartNumber || !nextVendorName || !nextRejectionReason) {
        return res.status(400).json({
          error:
            'Part Name, Part No, Vendor Name, and Rejection Reason are required when saving a DRN.',
        });
      }

      const updatedAt = new Date();
      ncr.partName = nextPartName;
      ncr.partNumber = nextPartNumber;
      ncr.vendorName = nextVendorName;
      if (hasGrnNumber) {
        ncr.grnNumber = nextGrnNumber;
      }
      if (hasInvoiceNumber) {
        ncr.invoiceNumber = nextInvoiceNumber;
      }
      if (hasPoNumber) {
        ncr.poNumber = nextPoNumber;
      }
      ncr.title = `NCR — ${nextPartName} (${nextPartNumber})`;
      if (!Array.isArray(ncr.rejections) || ncr.rejections.length === 0) {
        ncr.rejections = [
          {
            qty: Math.max(0, Number(ncr.rejectedToDrnQty || ncr.rejectedQty || 0)),
            reason: nextRejectionReason,
            observedMeasurement: '',
          },
        ];
      } else if (ncr.rejections.length === 1) {
        ncr.rejections[0].reason = nextRejectionReason;
      }

      if (ncr.drnStatus === 'Approved' || ncr.drnApprovalConfirmation?.confirmedAt) {
        ncr.drnApprovalConfirmation = {
          partName: nextPartName,
          partNumber: nextPartNumber,
          vendorName: nextVendorName,
          rejectionReason: nextRejectionReason,
          invoiceNumber: nextInvoiceNumber,
          poNumber: nextPoNumber,
          confirmedBy: actorEmail,
          confirmedByName: actorName,
          confirmedAt: ncr.drnApprovalConfirmation?.confirmedAt || ncr.drnApprovedAt || updatedAt,
        };
        ncr.managerDecision = ncr.grnClosed
          ? `DRN Approved (${ncr.drnNumber}) · Confirmed ${nextPartName} (${nextPartNumber}) / ${nextVendorName} & GRN Closed`
          : `DRN Approved (${ncr.drnNumber}) · Confirmed ${nextPartName} (${nextPartNumber}) / ${nextVendorName} · Pending GRN Verification & Approval`;
      }

      ncr.reviewedAt = updatedAt;
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;

      await ncr.save();

      if (ncr.taskId) {
        const linkedTask = await Task.findById(ncr.taskId);
        if (linkedTask) {
          const prevDetails =
            linkedTask.details && typeof linkedTask.details === 'object' ? linkedTask.details : {};
          const detailKeyName =
            prevDetails.assemblyName && !prevDetails.partName ? 'assemblyName' : 'partName';
          const vendorKeyName =
            prevDetails.supplierName && !prevDetails.vendorName ? 'supplierName' : 'vendorName';
          const grnKeyName =
            prevDetails.poOrGrnNumber && !prevDetails.grnNumber ? 'poOrGrnNumber' : 'grnNumber';
          linkedTask.details = {
            ...prevDetails,
            [detailKeyName]: nextPartName,
            partNumber: nextPartNumber,
            [vendorKeyName]: nextVendorName,
            ...(hasGrnNumber ? { [grnKeyName]: nextGrnNumber } : {}),
            ...(hasInvoiceNumber ? { invoiceNumber: nextInvoiceNumber } : {}),
            ...(hasPoNumber ? { poNumber: nextPoNumber } : {}),
          };
          linkedTask.title = `${nextPartName} (${nextPartNumber})`;
          if (typeof linkedTask.markModified === 'function') {
            linkedTask.markModified('details');
          }
          if (linkedTask.iirReport && typeof linkedTask.iirReport === 'object') {
            linkedTask.iirReport.reviewedAt = updatedAt;
            linkedTask.iirReport.reviewedBy = actorEmail;
            linkedTask.iirReport.reviewedByName = actorName;
            if (ncr.managerNotes) {
              linkedTask.iirReport.managerReviewNotes = ncr.managerNotes;
            }
          }
          await linkedTask.save();
        }
      }

      publishQmsEvent({ scope: 'ncrs', action: 'update_drn', entityId: ncr._id, actorEmail });
      if (ncr.taskId) {
        publishQmsEvent({ scope: 'tasks', action: 'update', entityId: ncr.taskId, actorEmail });
      }
      return res.json({ data: ncr });
    }

    if (action === 'close_grn') {
      if (['Review', 'Pending Approval'].includes(ncr.status)) {
        return res.status(400).json({
          error:
            ncr.status === 'Pending Approval'
              ? 'Approve or return the Engineer-submitted NCR before closing GRN.'
              : 'Register DRN or Move to IIR (or another disposition) before closing GRN.',
        });
      }
      if (
        (ncr.status === 'DRN Issued' || Boolean(ncr.drnNumber)) &&
        ncr.drnStatus !== 'Approved'
      ) {
        const confirmedPartName = String(req.body?.partName ?? '').trim();
        const confirmedPartNumber = String(req.body?.partNumber ?? '').trim();
        const confirmedVendorName = String(req.body?.vendorName ?? '').trim();
        const confirmedRejectionReason = String(req.body?.rejectionReason ?? '').trim();
        const detailsConfirmed = req.body?.detailsConfirmed === true;
        if (
          !confirmedPartName ||
          !confirmedPartNumber ||
          !confirmedVendorName ||
          !confirmedRejectionReason ||
          !detailsConfirmed
        ) {
          return res.status(400).json({
            error:
              'QC Manager must confirm the correct Part Name, Part No, Vendor Name, and Rejection Reason before approving this DRN and closing GRN.',
          });
        }
        const approvedAt = new Date();
        ncr.partName = confirmedPartName;
        ncr.partNumber = confirmedPartNumber;
        ncr.vendorName = confirmedVendorName;
        ncr.title = `NCR — ${confirmedPartName} (${confirmedPartNumber})`;
        ncr.drnStatus = 'Approved';
        ncr.drnApprovedAt = approvedAt;
        ncr.drnApprovedBy = actorEmail;
        ncr.drnApprovedByName = actorName;
        ncr.drnApprovalConfirmation = {
          partName: confirmedPartName,
          partNumber: confirmedPartNumber,
          vendorName: confirmedVendorName,
          rejectionReason: confirmedRejectionReason,
          confirmedBy: actorEmail,
          confirmedByName: actorName,
          confirmedAt: approvedAt,
        };
      }
      const linkedTask = ncr.taskId ? await Task.findById(ncr.taskId) : null;
      if (linkedTask && ncr.drnApprovalConfirmation?.confirmedAt) {
        const prevDetails =
          linkedTask.details && typeof linkedTask.details === 'object' ? linkedTask.details : {};
        const detailKeyName =
          prevDetails.assemblyName && !prevDetails.partName ? 'assemblyName' : 'partName';
        const vendorKeyName =
          prevDetails.supplierName && !prevDetails.vendorName ? 'supplierName' : 'vendorName';
        linkedTask.details = {
          ...prevDetails,
          [detailKeyName]: ncr.partName,
          partNumber: ncr.partNumber,
          [vendorKeyName]: ncr.vendorName,
        };
        linkedTask.title = ncr.partNumber ? `${ncr.partName} (${ncr.partNumber})` : ncr.partName;
        if (typeof linkedTask.markModified === 'function') {
          linkedTask.markModified('details');
        }
        await linkedTask.save();
      }
      const splitStatus = await getSplitBatchStatus(linkedTask, {
        overrideCompletedTaskId: linkedTask?._id,
        ignoreNcrId: ncr._id,
      });
      if (!splitStatus.canCloseGrn) {
        return res.status(400).json({
          error: buildSplitGrnBlockerMessage(splitStatus),
        });
      }
      const releaseRef = await resolveReleaseRefStatus(linkedTask, ncr);
      if (!releaseRef.hasRef) {
        return res.status(400).json({ error: releaseRef.error });
      }
      const closedAt = new Date();
      ncr.grnClosed = true;
      ncr.grnClosedAt = closedAt;
      ncr.reviewedAt = closedAt;
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;
      ncr.managerDecision =
        ncr.status === 'DRN Issued'
          ? `DRN Approved (${ncr.drnNumber}) & GRN Closed`
          : ncr.status === 'Approved'
            ? `Moved to IIR (${ncr.iirNumber || 'IIR'}) & GRN Closed`
            : ncr.managerDecision || `${ncr.status} & GRN Closed`;

      await ncr.save();

      await Task.updateOne(
        { _id: ncr.taskId },
        {
          $set: {
            status: 'Complete',
            'iirReport.grnClosed': true,
            'iirReport.grnClosedAt': closedAt,
            'iirReport.reviewedAt': closedAt,
            'iirReport.reviewedBy': actorEmail,
            'iirReport.reviewedByName': actorName,
            'iirReport.completedAt': closedAt,
            'iirReport.completedBy': actorEmail,
            'iirReport.completedByName': actorName,
            ...(ncr.managerNotes ? { 'iirReport.managerReviewNotes': ncr.managerNotes } : {}),
          },
        }
      );

      if (splitStatus.isSplit) {
        await closeBatchGrnRecords({
          taskIds: splitStatus.siblingIds,
          actorEmail,
          actorName,
          closedAt,
          managerNotes: ncr.managerNotes || '',
        });
      }

      publishQmsEvent({ scope: 'ncrs', action: 'close_grn', entityId: ncr._id, actorEmail });
      publishQmsEvent({ scope: 'tasks', action: 'close_grn', entityId: ncr.taskId, actorEmail });
      return res.json({ data: ncr });
    }

    if (action === 'conditionally_approved') {
      if (!hasCapaDetails) {
        return res.status(400).json({
          error: 'Please enter CAPA details before marking Conditionally Approved.',
        });
      }
      if (ncr.status === 'DRN Issued' || Boolean(ncr.drnNumber)) {
        return res.status(400).json({
          error: `DRN ${ncr.drnNumber || ''} is already issued; approve and close GRN from DRN instead.`,
        });
      }

      const currentRejected = Math.max(0, Number(ncr.rejectedQty || 0));
      if (currentRejected <= 0) {
        return res.status(400).json({
          error: 'All rejected quantities on this NCR have already been resolved.',
        });
      }
      const rawCondInput =
        req.body?.conditionalQty !== undefined &&
        req.body?.conditionalQty !== null &&
        String(req.body.conditionalQty).trim() !== ''
          ? req.body.conditionalQty
          : rawAction === 'approve_ncr' && ncr.proposedConditionalQty > 0
            ? ncr.proposedConditionalQty
            : undefined;
      const qtyToApprove =
        rawCondInput !== undefined ? Number(rawCondInput) : currentRejected;

      if (!Number.isFinite(qtyToApprove) || qtyToApprove <= 0) {
        return res.status(400).json({
          error: 'Enter a valid Conditionally Approved quantity greater than 0.',
        });
      }
      if (currentRejected > 0 && qtyToApprove > currentRejected) {
        return res.status(400).json({
          error: `Conditionally Approved Qty (${qtyToApprove}) cannot exceed Rejected Qty (${currentRejected}).`,
        });
      }

      const linkedTask = await Task.findById(ncr.taskId);
      const baseIirAccepted = Number(
        linkedTask?.iirReport?.acceptedQty ?? ncr.acceptedQty ?? 0
      );
      const updatedIirAccepted = baseIirAccepted + qtyToApprove;
      const remainingRejected = Math.max(0, currentRejected - qtyToApprove);
      const totalConditionallyApproved =
        Number(ncr.conditionallyApprovedQty || 0) + qtyToApprove;
      const reviewedAt = new Date();
      const condNote = ncr.managerNotes || '';
      const tracking = buildPostNcrTrackingUpdate({
        ncr,
        linkedTask,
        type: 'conditional_approve',
        label: 'Conditionally Approved',
        qty: qtyToApprove,
        docNumber: ncr.iirNumber || ncr.ncrNumber || '',
        postNcrDisposition: 'Conditionally Approved',
        actorEmail,
        actorName,
        actedAt: reviewedAt,
        notes: condNote,
      });
      const ncrCondEntry = {
        qty: qtyToApprove,
        approvedBy: actorEmail,
        approvedByName: actorName,
        approvedAt: reviewedAt,
        notes: condNote,
      };
      const iirCondEntry = {
        ...ncrCondEntry,
        ncrNumber: ncr.ncrNumber || '',
      };
      const nextNcrApprovals = [
        ...(Array.isArray(ncr.conditionalApprovals) ? ncr.conditionalApprovals : []),
        ncrCondEntry,
      ];
      const nextIirApprovals = [
        ...(Array.isArray(linkedTask?.iirReport?.conditionalApprovals)
          ? linkedTask.iirReport.conditionalApprovals
          : []),
        iirCondEntry,
      ];

      ncr.inspectorAcceptedQty = tracking.origNcrAccepted;
      ncr.inspectorRejectedQty = tracking.origNcrRejected;
      ncr.acceptedQty = Number(ncr.acceptedQty || 0) + qtyToApprove;
      ncr.rejectedQty = remainingRejected;
      ncr.conditionallyApprovedQty = totalConditionallyApproved;
      ncr.conditionalApprovals = nextNcrApprovals;
      ncr.postNcrActions = tracking.nextNcrActions;
      ncr.dispositionPath = 'Conditionally Approved';
      ncr.proposedConditionalQty = 0;
      ncr.reviewedAt = reviewedAt;
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;

      if (remainingRejected === 0) {
        const splitStatus = await getSplitBatchStatus(linkedTask, {
          overrideCompletedTaskId: linkedTask?._id,
          ignoreNcrId: ncr._id,
        });
        const releaseRef = await resolveReleaseRefStatus(linkedTask, ncr);
        const canCloseNow = splitStatus.canCloseGrn && releaseRef.hasRef;
        ncr.status = 'Conditionally Approved';
        ncr.managerDecision = canCloseNow
          ? `Conditionally Approved (+${qtyToApprove} pcs added to ${ncr.iirNumber || 'IIR'}) & GRN Closed`
          : !releaseRef.hasRef
            ? `Conditionally Approved (+${qtyToApprove} pcs added to ${ncr.iirNumber || 'IIR'}) — Pending ${releaseRef.refLabel}`
            : `Conditionally Approved (+${qtyToApprove} pcs added to ${ncr.iirNumber || 'IIR'}) — Pending Split Batch (${splitStatus.completedCount}/${splitStatus.totalCount} complete)`;
        ncr.grnClosed = canCloseNow;
        ncr.grnClosedAt = canCloseNow ? reviewedAt : null;

        await ncr.save();

        const taskUpdateFields = {
          ...tracking.taskBaselineFields,
          'iirReport.acceptedQty': updatedIirAccepted,
          'iirReport.rejectedQty': remainingRejected,
          'iirReport.conditionallyApprovedQty': totalConditionallyApproved,
          'iirReport.conditionalApprovals': nextIirApprovals,
          'iirReport.reviewedAt': reviewedAt,
          'iirReport.reviewedBy': actorEmail,
          'iirReport.reviewedByName': actorName,
          'iirReport.managerReviewNotes': ncr.managerNotes || ncr.managerDecision,
          status: releaseRef.hasRef ? 'Complete' : 'Review',
          'iirReport.grnClosed': canCloseNow,
          'iirReport.grnClosedAt': canCloseNow ? reviewedAt : null,
          ...(releaseRef.hasRef
            ? {
                'iirReport.completedAt': reviewedAt,
                'iirReport.completedBy': actorEmail,
                'iirReport.completedByName': actorName,
              }
            : {}),
        };

        await Task.updateOne({ _id: ncr.taskId }, { $set: taskUpdateFields });

        if (canCloseNow && splitStatus.isSplit) {
          await closeBatchGrnRecords({
            taskIds: splitStatus.siblingIds,
            actorEmail,
            actorName,
            closedAt: reviewedAt,
            managerNotes: ncr.managerNotes || '',
          });
        }
      } else {
        ncr.status = 'Review';
        ncr.proposedDisposition = '';
        ncr.managerDecision = `Conditionally Approved (+${qtyToApprove} pcs added to ${ncr.iirNumber || 'IIR'}; ${remainingRejected} pcs remaining)`;

        await ncr.save();

        await Task.updateOne(
          { _id: ncr.taskId },
          {
            $set: {
              ...tracking.taskBaselineFields,
              'iirReport.acceptedQty': updatedIirAccepted,
              'iirReport.rejectedQty': remainingRejected,
              'iirReport.conditionallyApprovedQty': totalConditionallyApproved,
              'iirReport.conditionalApprovals': nextIirApprovals,
              'iirReport.reviewedAt': reviewedAt,
              'iirReport.reviewedBy': actorEmail,
              'iirReport.reviewedByName': actorName,
              'iirReport.managerReviewNotes': ncr.managerNotes || ncr.managerDecision,
            },
          }
        );
      }

      publishQmsEvent({
        scope: 'ncrs',
        action: 'conditionally_approved',
        entityId: ncr._id,
        actorEmail,
      });
      publishQmsEvent({
        scope: 'tasks',
        action: 'update',
        entityId: ncr.taskId,
        actorEmail,
      });
      return res.json({ data: ncr });
    }

    const nextStatus = NCR_STATUSES.includes(req.body?.status) ? req.body.status : 'Approved';
    const managerDecision = String(req.body?.managerDecision || '').trim();
    const linkedTask = ncr.taskId ? await Task.findById(ncr.taskId) : null;
    const shouldTryClose = nextStatus !== 'Review' && nextStatus !== 'Pending Approval';
    const splitStatus = shouldTryClose
      ? await getSplitBatchStatus(linkedTask, {
          overrideCompletedTaskId:
            nextStatus === 'Approved' || nextStatus === 'Closed' ? linkedTask?._id : null,
          ignoreNcrId: ncr._id,
        })
      : { canCloseGrn: false, isSplit: false, siblingIds: [] };
    const releaseRef = shouldTryClose
      ? await resolveReleaseRefStatus(linkedTask, ncr)
      : { hasRef: false, refLabel: '', error: '' };
    const canCloseNow = shouldTryClose && splitStatus.canCloseGrn && releaseRef.hasRef;

    ncr.status = nextStatus;
    if (managerDecision) ncr.managerDecision = managerDecision;
    ncr.grnClosed = canCloseNow;
    if (ncr.grnClosed && !ncr.grnClosedAt) ncr.grnClosedAt = new Date();
    ncr.reviewedAt = new Date();
    ncr.reviewedBy = actorEmail;
    ncr.reviewedByName = actorName;

    await ncr.save();

    if ((nextStatus === 'Approved' || nextStatus === 'Closed') && releaseRef.hasRef) {
      await Task.updateOne(
        { _id: ncr.taskId, status: 'Review' },
        {
          $set: {
            status: 'Complete',
            'iirReport.grnClosed': canCloseNow,
            'iirReport.grnClosedAt': canCloseNow ? ncr.grnClosedAt : null,
            'iirReport.completedAt': new Date(),
            'iirReport.completedBy': actorEmail,
            'iirReport.completedByName': actorName,
          },
        }
      );
      if (canCloseNow && splitStatus.isSplit) {
        await closeBatchGrnRecords({
          taskIds: splitStatus.siblingIds,
          actorEmail,
          actorName,
          closedAt: ncr.grnClosedAt || new Date(),
          managerNotes: ncr.managerNotes || '',
        });
      }
    }

    publishQmsEvent({ scope: 'ncrs', action: 'review', entityId: ncr._id, actorEmail });
    return res.json({ data: ncr });
  } catch (error) {
    return next(error);
  }
}
