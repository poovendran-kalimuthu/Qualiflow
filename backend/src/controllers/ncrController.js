import mongoose from 'mongoose';
import { DrnCounter, Ncr, NcrCounter, NCR_STATUSES } from '../models/Ncr.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { normalizeEmail } from '../config/rbac.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';
import {
  buildSplitGrnBlockerMessage,
  closeBatchGrnRecords,
  getSplitBatchStatus,
} from '../utils/splitBatchGrn.js';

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
    grnNumber: String(details.grnNumber || details.poOrGrnNumber || details.lotNumber || '').trim(),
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
    const items = await Ncr.find(query).sort({ createdAt: -1 });
    return res.json({ data: items });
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

    if (
      !isManagerOrAdmin &&
      ['close_grn', 'approve_ncr', 'return_to_engineer'].includes(rawAction)
    ) {
      return res.status(403).json({
        error: 'Only a QC Manager or Administrator can approve NCRs or close GRN.',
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
      const priorCondApproved = Math.max(0, Number(ncr.conditionallyApprovedQty || 0));
      ncr.status = 'DRN Issued';
      ncr.dispositionPath = 'DRN';
      ncr.proposedDisposition = '';
      ncr.proposedConditionalQty = 0;
      ncr.managerDecision =
        priorCondApproved > 0
          ? `Rejected ${remainingToReject} pcs & Moved to DRN (${ncr.drnNumber}) (+${priorCondApproved} pcs Conditionally Approved) — Pending GRN Approval`
          : `Rejected & Moved to DRN (${ncr.drnNumber}) — Pending GRN Approval`;
      ncr.grnClosed = false;
      ncr.grnClosedAt = null;
      ncr.reviewedAt = new Date();
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;

      await ncr.save();

      const linkedTaskForDrn = ncr.taskId ? await Task.findById(ncr.taskId) : null;
      const nextTaskStatusForDrn =
        linkedTaskForDrn?.status === 'Complete' ? 'Complete' : 'Review';

      await Task.updateOne(
        { _id: ncr.taskId },
        {
          $set: {
            status: nextTaskStatusForDrn,
            'iirReport.drnNumber': ncr.drnNumber,
            'iirReport.grnClosed': false,
            'iirReport.grnClosedAt': null,
            'iirReport.disposition':
              priorCondApproved > 0 ? 'Conditionally Approved' : 'Rejected / Hold',
            'iirReport.reviewedAt': ncr.reviewedAt,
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
      const canCloseNow = splitStatus.canCloseGrn;
      const reviewedAt = new Date();
      ncr.status = 'Accepted with Deviation';
      ncr.dispositionPath = 'Accepted with Deviation';
      if (deviationRef) ncr.deviationRef = deviationRef;
      ncr.managerDecision = canCloseNow
        ? deviationRef
          ? `Accepted with Deviation (${deviationRef}) & GRN Closed`
          : 'Accepted with Deviation & GRN Closed'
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
            status: 'Complete',
            'iirReport.disposition': 'Accepted with Deviation',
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
      ncr.status = 'Approved';
      ncr.dispositionPath = 'Approved';
      ncr.managerDecision = `Moved to IIR (${ncr.iirNumber || 'IIR'}) — Pending GRN Approval`;
      ncr.grnClosed = false;
      ncr.grnClosedAt = null;
      ncr.reviewedAt = new Date();
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;

      await ncr.save();

      const linkedTaskForIir = ncr.taskId ? await Task.findById(ncr.taskId) : null;
      const nextTaskStatusForIir =
        linkedTaskForIir?.status === 'Complete' ? 'Complete' : 'Review';

      await Task.updateOne(
        { _id: ncr.taskId },
        {
          $set: {
            status: nextTaskStatusForIir,
            'iirReport.acceptedQty': clearedLotQty,
            'iirReport.rejectedQty': 0,
            'iirReport.disposition': 'Accepted',
            'iirReport.grnClosed': false,
            'iirReport.grnClosedAt': null,
            'iirReport.reviewedAt': ncr.reviewedAt,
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

    if (action === 'close_grn') {
      if (['Review', 'Pending Approval'].includes(ncr.status)) {
        return res.status(400).json({
          error:
            ncr.status === 'Pending Approval'
              ? 'Approve or return the Engineer-submitted NCR before closing GRN.'
              : 'Register DRN or Move to IIR (or another disposition) before closing GRN.',
        });
      }
      const linkedTask = ncr.taskId ? await Task.findById(ncr.taskId) : null;
      const splitStatus = await getSplitBatchStatus(linkedTask, {
        overrideCompletedTaskId: linkedTask?._id,
        ignoreNcrId: ncr._id,
      });
      if (!splitStatus.canCloseGrn) {
        return res.status(400).json({
          error: buildSplitGrnBlockerMessage(splitStatus),
        });
      }
      const closedAt = new Date();
      ncr.grnClosed = true;
      ncr.grnClosedAt = closedAt;
      ncr.reviewedAt = closedAt;
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;
      ncr.managerDecision =
        ncr.status === 'DRN Issued'
          ? `Registered DRN (${ncr.drnNumber}) & GRN Closed`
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
      const origNcrAccepted =
        ncr.inspectorAcceptedQty !== null && ncr.inspectorAcceptedQty !== undefined
          ? Number(ncr.inspectorAcceptedQty)
          : Number(ncr.acceptedQty || 0);
      const origNcrRejected =
        ncr.inspectorRejectedQty !== null && ncr.inspectorRejectedQty !== undefined
          ? Number(ncr.inspectorRejectedQty)
          : Number(ncr.rejectedQty || 0);
      const origIirAccepted =
        linkedTask?.iirReport?.inspectorAcceptedQty !== null &&
        linkedTask?.iirReport?.inspectorAcceptedQty !== undefined
          ? Number(linkedTask.iirReport.inspectorAcceptedQty)
          : Number(linkedTask?.iirReport?.acceptedQty ?? ncr.acceptedQty ?? 0);
      const origIirRejected =
        linkedTask?.iirReport?.inspectorRejectedQty !== null &&
        linkedTask?.iirReport?.inspectorRejectedQty !== undefined
          ? Number(linkedTask.iirReport.inspectorRejectedQty)
          : Number(linkedTask?.iirReport?.rejectedQty ?? ncr.rejectedQty ?? 0);

      const baseIirAccepted = Number(
        linkedTask?.iirReport?.acceptedQty ?? ncr.acceptedQty ?? 0
      );
      const updatedIirAccepted = baseIirAccepted + qtyToApprove;
      const remainingRejected = Math.max(0, currentRejected - qtyToApprove);
      const totalConditionallyApproved =
        Number(ncr.conditionallyApprovedQty || 0) + qtyToApprove;
      const reviewedAt = new Date();
      const condNote = ncr.managerNotes || '';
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

      ncr.inspectorAcceptedQty = origNcrAccepted;
      ncr.inspectorRejectedQty = origNcrRejected;
      ncr.acceptedQty = Number(ncr.acceptedQty || 0) + qtyToApprove;
      ncr.rejectedQty = remainingRejected;
      ncr.conditionallyApprovedQty = totalConditionallyApproved;
      ncr.conditionalApprovals = nextNcrApprovals;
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
        const canCloseNow = splitStatus.canCloseGrn;
        ncr.status = 'Conditionally Approved';
        ncr.managerDecision = canCloseNow
          ? `Conditionally Approved (+${qtyToApprove} pcs added to ${ncr.iirNumber || 'IIR'}) & GRN Closed`
          : `Conditionally Approved (+${qtyToApprove} pcs added to ${ncr.iirNumber || 'IIR'}) — Pending Split Batch (${splitStatus.completedCount}/${splitStatus.totalCount} complete)`;
        ncr.grnClosed = canCloseNow;
        ncr.grnClosedAt = canCloseNow ? reviewedAt : null;

        await ncr.save();

        const taskUpdateFields = {
          'iirReport.inspectorAcceptedQty': origIirAccepted,
          'iirReport.inspectorRejectedQty': origIirRejected,
          'iirReport.acceptedQty': updatedIirAccepted,
          'iirReport.rejectedQty': remainingRejected,
          'iirReport.conditionallyApprovedQty': totalConditionallyApproved,
          'iirReport.conditionalApprovals': nextIirApprovals,
          'iirReport.reviewedAt': reviewedAt,
          'iirReport.reviewedBy': actorEmail,
          'iirReport.reviewedByName': actorName,
          'iirReport.managerReviewNotes': ncr.managerNotes || ncr.managerDecision,
          status: 'Complete',
          'iirReport.disposition': 'Conditionally Approved',
          'iirReport.grnClosed': canCloseNow,
          'iirReport.grnClosedAt': canCloseNow ? reviewedAt : null,
          'iirReport.completedAt': reviewedAt,
          'iirReport.completedBy': actorEmail,
          'iirReport.completedByName': actorName,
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
              'iirReport.inspectorAcceptedQty': origIirAccepted,
              'iirReport.inspectorRejectedQty': origIirRejected,
              'iirReport.acceptedQty': updatedIirAccepted,
              'iirReport.rejectedQty': remainingRejected,
              'iirReport.conditionallyApprovedQty': totalConditionallyApproved,
              'iirReport.conditionalApprovals': nextIirApprovals,
              'iirReport.disposition': 'Conditionally Approved',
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
    const canCloseNow = shouldTryClose && splitStatus.canCloseGrn;

    ncr.status = nextStatus;
    if (managerDecision) ncr.managerDecision = managerDecision;
    ncr.grnClosed = canCloseNow;
    if (ncr.grnClosed && !ncr.grnClosedAt) ncr.grnClosedAt = new Date();
    ncr.reviewedAt = new Date();
    ncr.reviewedBy = actorEmail;
    ncr.reviewedByName = actorName;

    await ncr.save();

    if (nextStatus === 'Approved' || nextStatus === 'Closed') {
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
