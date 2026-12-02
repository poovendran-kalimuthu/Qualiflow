import mongoose from 'mongoose';
import { DrnCounter, Ncr, NcrCounter, NCR_STATUSES } from '../models/Ncr.js';
import { Task } from '../models/Task.js';
import { User } from '../models/User.js';
import { normalizeEmail } from '../config/rbac.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';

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
    if (role !== 'QC Manager' && role !== 'Administration') {
      return res.status(403).json({
        error: 'Only a QC Manager or Administrator can add CAPA, issue DRN, or close GRN.',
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
    const action = String(req.body?.action || '').trim();
    const managerNotes = String(req.body?.managerNotes ?? '').trim();
    const deviationRef = String(req.body?.deviationRef ?? '').trim();

    if (req.body?.capa && typeof req.body.capa === 'object') {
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
        addedAt: new Date(),
      };
    }

    if (req.body?.managerNotes !== undefined) {
      ncr.managerNotes = managerNotes;
    }

    const hasCapaDetails = Boolean(
      ncr.capa?.rootCause?.trim() ||
        ncr.capa?.correctiveAction?.trim() ||
        ncr.capa?.preventiveAction?.trim()
    );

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
          error: 'Please enter CAPA details before moving this NCR to DRN.',
        });
      }
      if (!ncr.drnNumber) {
        ncr.drnNumber = await generateNextDrnNumber(new Date());
      }
      ncr.status = 'DRN Issued';
      ncr.dispositionPath = 'DRN';
      ncr.managerDecision = `Moved to DRN (${ncr.drnNumber}) & GRN Closed`;
      ncr.grnClosed = true;
      ncr.grnClosedAt = new Date();
      ncr.reviewedAt = new Date();
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;

      await ncr.save();

      await Task.updateOne(
        { _id: ncr.taskId },
        {
          $set: {
            status: 'Complete',
            'iirReport.drnNumber': ncr.drnNumber,
            'iirReport.grnClosed': true,
            'iirReport.grnClosedAt': ncr.grnClosedAt,
            'iirReport.disposition': 'Rejected / Hold',
            'iirReport.reviewedAt': ncr.reviewedAt,
            'iirReport.reviewedBy': actorEmail,
            'iirReport.reviewedByName': actorName,
            ...(ncr.managerNotes ? { 'iirReport.managerReviewNotes': ncr.managerNotes } : {}),
            'iirReport.completedAt': ncr.reviewedAt,
            'iirReport.completedBy': actorEmail,
            'iirReport.completedByName': actorName,
          },
        }
      );

      publishQmsEvent({ scope: 'ncrs', action: 'move_to_drn', entityId: ncr._id, actorEmail });
      return res.json({ data: ncr });
    }

    if (action === 'accept_with_deviation') {
      if (!hasCapaDetails) {
        return res.status(400).json({
          error: 'Please enter CAPA details before accepting with deviation.',
        });
      }
      ncr.status = 'Accepted with Deviation';
      ncr.dispositionPath = 'Accepted with Deviation';
      if (deviationRef) ncr.deviationRef = deviationRef;
      ncr.managerDecision = deviationRef
        ? `Accepted with Deviation (${deviationRef}) & GRN Closed`
        : 'Accepted with Deviation & GRN Closed';
      ncr.grnClosed = true;
      ncr.grnClosedAt = new Date();
      ncr.reviewedAt = new Date();
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;

      await ncr.save();

      await Task.updateOne(
        { _id: ncr.taskId },
        {
          $set: {
            status: 'Complete',
            'iirReport.disposition': 'Accepted with Deviation',
            'iirReport.grnClosed': true,
            'iirReport.grnClosedAt': ncr.grnClosedAt,
            'iirReport.reviewedAt': ncr.reviewedAt,
            'iirReport.reviewedBy': actorEmail,
            'iirReport.reviewedByName': actorName,
            ...(ncr.managerNotes
              ? { 'iirReport.managerReviewNotes': ncr.managerNotes }
              : {
                  'iirReport.managerReviewNotes':
                    ncr.managerDecision || 'Accepted with Deviation',
                }),
            'iirReport.completedAt': ncr.reviewedAt,
            'iirReport.completedBy': actorEmail,
            'iirReport.completedByName': actorName,
          },
        }
      );

      publishQmsEvent({ scope: 'ncrs', action: 'accept_with_deviation', entityId: ncr._id, actorEmail });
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
      ncr.managerDecision = 'Approved to IIR & GRN Closed';
      ncr.grnClosed = true;
      ncr.grnClosedAt = new Date();
      ncr.reviewedAt = new Date();
      ncr.reviewedBy = actorEmail;
      ncr.reviewedByName = actorName;

      await ncr.save();

      await Task.updateOne(
        { _id: ncr.taskId },
        {
          $set: {
            status: 'Complete',
            'iirReport.acceptedQty': clearedLotQty,
            'iirReport.rejectedQty': 0,
            'iirReport.disposition': 'Accepted',
            'iirReport.grnClosed': true,
            'iirReport.grnClosedAt': ncr.grnClosedAt,
            'iirReport.reviewedAt': ncr.reviewedAt,
            'iirReport.reviewedBy': actorEmail,
            'iirReport.reviewedByName': actorName,
            ...(ncr.managerNotes
              ? { 'iirReport.managerReviewNotes': ncr.managerNotes }
              : { 'iirReport.managerReviewNotes': ncr.managerDecision }),
            'iirReport.completedAt': ncr.reviewedAt,
            'iirReport.completedBy': actorEmail,
            'iirReport.completedByName': actorName,
          },
        }
      );

      publishQmsEvent({ scope: 'ncrs', action: 'approve_to_iir', entityId: ncr._id, actorEmail });
      return res.json({ data: ncr });
    }

    const nextStatus = NCR_STATUSES.includes(req.body?.status) ? req.body.status : 'Approved';
    const managerDecision = String(req.body?.managerDecision || '').trim();

    ncr.status = nextStatus;
    if (managerDecision) ncr.managerDecision = managerDecision;
    ncr.grnClosed = nextStatus !== 'Review';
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
            'iirReport.grnClosed': true,
            'iirReport.grnClosedAt': ncr.grnClosedAt,
            'iirReport.completedAt': new Date(),
            'iirReport.completedBy': actorEmail,
            'iirReport.completedByName': actorName,
          },
        }
      );
    }

    publishQmsEvent({ scope: 'ncrs', action: 'review', entityId: ncr._id, actorEmail });
    return res.json({ data: ncr });
  } catch (error) {
    return next(error);
  }
}
