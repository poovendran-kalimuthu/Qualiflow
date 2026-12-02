import mongoose from 'mongoose';
import {
  IirCounter,
  Task,
  TASK_CATEGORIES,
  TASK_STATUSES,
  TASK_SUBCATEGORIES_BY_CATEGORY,
} from '../models/Task.js';
import { Ncr } from '../models/Ncr.js';
import { User } from '../models/User.js';
import { normalizeEmail, resolveUserRole } from '../config/rbac.js';
import { createOrUpdateNcrForTask } from './ncrController.js';

function getFinancialYearCode(date = new Date()) {
  const month = date.getMonth();
  const fullYear = date.getFullYear();
  const startYear = (month >= 3 ? fullYear : fullYear - 1) % 100;
  const endYear = (startYear + 1) % 100;
  return `${String(startYear).padStart(2, '0')}-${String(endYear).padStart(2, '0')}`;
}

async function generateNextIirNumber(date = new Date()) {
  const fy = getFinancialYearCode(date);
  const prefix = `IIR/${fy}`;

  const existingCounter = await IirCounter.findById(prefix);
  if (!existingCounter) {
    const existingTasks = await Task.find({
      iirNumber: new RegExp(`^${escapeRegExp(prefix)}/\\d+$`),
    }).select('iirNumber');
    let maxExisting = 0;
    for (const row of existingTasks) {
      const seqPart = Number(String(row.iirNumber || '').split('/').pop() || 0);
      if (Number.isFinite(seqPart) && seqPart > maxExisting) {
        maxExisting = seqPart;
      }
    }
    await IirCounter.findOneAndUpdate(
      { _id: prefix },
      { $setOnInsert: { seq: maxExisting } },
      { upsert: true }
    ).catch((err) => {
      if (err?.code !== 11000) throw err;
    });
  }

  const counter = await IirCounter.findByIdAndUpdate(
    prefix,
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  const nextSeq = String(counter?.seq || 1).padStart(4, '0');
  return `${prefix}/${nextSeq}`;
}

function escapeRegExp(str = '') {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isTaskAssigned(task) {
  const assigneeName = String(task?.assignedTo || '').trim().toLowerCase();
  return Boolean(task?.assignedToEmail) || (Boolean(assigneeName) && assigneeName !== 'unassigned');
}

function isTaskAssigner(task, user) {
  if (!task || !user) return false;
  const userEmail = normalizeEmail(user.email || '');
  const assignerEmail = normalizeEmail(task.assignedBy || task.createdBy || '');
  return Boolean(assignerEmail && userEmail && assignerEmail === userEmail);
}

function isTaskAssignee(task, user) {
  if (!task || !user || !isTaskAssigned(task)) return false;
  const userEmail = normalizeEmail(user.email || '');
  const userName = String(user.name || '').trim().toLowerCase();

  const assigneeEmail = normalizeEmail(task.assignedToEmail || '');
  const assigneeName = String(task.assignedTo || '').trim().toLowerCase();

  return (
    (Boolean(assigneeEmail) && Boolean(userEmail) && assigneeEmail === userEmail) ||
    (!assigneeEmail && Boolean(assigneeName) && Boolean(userName) && assigneeName === userName)
  );
}

function isTaskAccepted(task) {
  if (!task) return false;
  return Boolean(task.acceptedAt) || (Boolean(task.status) && task.status !== 'To Do');
}

function canUserWorkOnTask(task, user) {
  if (!task || !user) return false;
  if (task.status === 'Review') {
    return user.role === 'QC Manager' || user.role === 'Administration';
  }
  if (!isTaskAssigned(task)) return true;

  return isTaskAssignee(task, user) || isTaskAssigner(task, user);
}

async function resolveAssignee(rawName = '', rawEmail = '') {
  const cleanEmail = normalizeEmail(rawEmail || '');
  const cleanName = String(rawName || '').trim();

  if (cleanEmail) {
    const matchedByEmail = await User.findOne({ email: cleanEmail });
    if (matchedByEmail) {
      return {
        assignedTo: matchedByEmail.name,
        assignedToEmail: normalizeEmail(matchedByEmail.email),
      };
    }
    return {
      assignedTo: cleanName || cleanEmail,
      assignedToEmail: cleanEmail,
    };
  }

  if (!cleanName || cleanName.toLowerCase() === 'unassigned') {
    return { assignedTo: 'Unassigned', assignedToEmail: '' };
  }

  const matchedByName = await User.findOne({
    name: new RegExp(`^${escapeRegExp(cleanName)}$`, 'i'),
  });
  if (matchedByName) {
    return {
      assignedTo: matchedByName.name,
      assignedToEmail: normalizeEmail(matchedByName.email),
    };
  }

  return { assignedTo: cleanName, assignedToEmail: '' };
}

const CATEGORY_SCHEMA = {
  'Inward Inspection': [
    { key: 'supplierName', label: 'Supplier / Vendor Name', required: true },
    { key: 'poOrGrnNumber', label: 'PO / GRN Number', required: true },
    { key: 'lotNumber', label: 'Material / Lot Number', required: true },
    { key: 'sampleQty', label: 'Sample Quantity', required: false },
    { key: 'coaStatus', label: 'CoA Status', required: false },
  ],
  'Device Inspection': [
    { key: 'deviceModel', label: 'Device Model', required: true },
    { key: 'serialNumber', label: 'Serial / Unit Number', required: true },
    { key: 'firmwareVersion', label: 'Firmware / Build Version', required: false },
    { key: 'testRigId', label: 'Test Rig / Calibration ID', required: true },
    { key: 'inspectionStage', label: 'Device Stage', required: false },
  ],
  'Vendor-line Inspection': [
    { key: 'vendorName', label: 'Vendor Name', required: true },
    { key: 'productionLine', label: 'Production Line / Plant', required: true },
    { key: 'batchOrWorkOrder', label: 'Batch / Work Order #', required: true },
    { key: 'auditType', label: 'Inspection Type', required: false },
    { key: 'lineContact', label: 'Vendor Line Contact', required: false },
  ],
};

const INWARD_COMPONENT_FIELDS = [
  { key: 'partName', label: 'Part Name', required: true },
  { key: 'vendorName', label: 'Vendor Name', required: true },
  { key: 'partNumber', label: 'Part Number', required: false },
  { key: 'grnNumber', label: 'GRN', required: false },
  { key: 'receivedQty', label: 'Received Quantity', required: true },
];

const INWARD_SUBASSEMBLY_FIELDS = [
  { key: 'assemblyName', label: 'Assembly Name', required: true },
  { key: 'deviceName', label: 'Device Name', required: true },
  { key: 'vendorName', label: 'Vendor Name', required: true },
  { key: 'grnNumber', label: 'GRN', required: false },
  { key: 'receivedQty', label: 'Received Quantity', required: true },
];

const SUBCATEGORY_SCHEMA = {
  'Mechanical components Inward': INWARD_COMPONENT_FIELDS,
  'Electrical & Electronics components Inward': INWARD_COMPONENT_FIELDS,
  'Bought - out (Consumables)': INWARD_COMPONENT_FIELDS,
  'Sub - Assembly QC': INWARD_SUBASSEMBLY_FIELDS,
};

function sanitizeCategoryDetails(category, subCategory, rawDetails = {}) {
  const fields = SUBCATEGORY_SCHEMA[subCategory] || CATEGORY_SCHEMA[category] || [];
  const cleaned = {};
  for (const field of fields) {
    const val = rawDetails?.[field.key];
    const strVal = val === undefined || val === null ? '' : String(val).trim();
    if (field.required && !strVal) {
      return { error: `${field.label} is required for ${subCategory || category}.` };
    }
    if (field.key === 'receivedQty' && strVal) {
      const qty = Number(strVal);
      if (!Number.isFinite(qty) || qty <= 0) {
        return { error: 'Received Quantity must be greater than 0.' };
      }
    }
    if (strVal) {
      cleaned[field.key] = strVal;
    }
  }
  return { details: cleaned };
}

function validateSequentialTaskStatus(currentStatus, nextStatus) {
  if (!nextStatus || nextStatus === currentStatus) {
    return { valid: true };
  }
  const currentIdx = TASK_STATUSES.indexOf(currentStatus);
  const nextIdx = TASK_STATUSES.indexOf(nextStatus);
  if (nextIdx === -1) {
    return {
      valid: false,
      message: `Invalid status "${nextStatus}". Valid stages: ${TASK_STATUSES.join(' -> ')}.`,
    };
  }
  if (nextIdx !== currentIdx + 1) {
    const expected =
      currentIdx >= 0 && currentIdx < TASK_STATUSES.length - 1
        ? TASK_STATUSES[currentIdx + 1]
        : null;
    return {
      valid: false,
      message: expected
        ? `Sequential task flow requires moving from "${currentStatus}" to "${expected}".`
        : `"${currentStatus}" is the final stage.`,
    };
  }
  return { valid: true };
}

export async function listAssignees(req, res, next) {
  try {
    const users = await User.find({}).sort({ name: 1 });
    const data = users.map((u) => ({
      id: u._id.toString(),
      name: u.name,
      email: u.email,
      role: resolveUserRole(u.email, u.role),
      picture: u.picture || '',
    }));
    res.json({ data });
  } catch (error) {
    next(error);
  }
}

export async function listTasks(req, res, next) {
  try {
    const query = {};
    if (req.query.category) query.category = req.query.category;
    if (req.query.subCategory) query.subCategory = req.query.subCategory;
    if (req.query.status) query.status = req.query.status;
    if (req.query.priority) query.priority = req.query.priority;

    if (req.query.q) {
      const regex = new RegExp(escapeRegExp(req.query.q.trim()), 'i');
      query.$or = [
        { taskCode: regex },
        { iirNumber: regex },
        { title: regex },
        { subCategory: regex },
        { assignedTo: regex },
        { description: regex },
        { 'details.partName': regex },
        { 'details.partNumber': regex },
        { 'details.assemblyName': regex },
        { 'details.deviceName': regex },
        { 'details.vendorName': regex },
        { 'details.grnNumber': regex },
      ];
    }

    const tasks = await Task.find(query).sort({ createdAt: -1 });
    res.json({
      data: tasks,
      categories: TASK_CATEGORIES,
      subCategoriesByCategory: TASK_SUBCATEGORIES_BY_CATEGORY,
    });
  } catch (error) {
    next(error);
  }
}

export async function createTask(req, res, next) {
  try {
    const rawTitle = (req.body?.title || '').trim();
    const category = req.body?.category;
    const subCategory = (req.body?.subCategory || '').trim();
    const priority = req.body?.priority || 'Medium';
    const rawAssignedTo = (req.body?.assignedTo || '').trim();
    const rawAssignedToEmail = req.body?.assignedToEmail || '';
    const description = (req.body?.description || '').trim();
    const dueDate = req.body?.dueDate || null;

    if (!TASK_CATEGORIES.includes(category)) {
      return res.status(400).json({
        error: `Task category must be one of: ${TASK_CATEGORIES.join(', ')}.`,
      });
    }

    const validSubCategories = TASK_SUBCATEGORIES_BY_CATEGORY[category] || [];
    if (!validSubCategories.includes(subCategory)) {
      return res.status(400).json({
        error: `Sub-category for ${category} must be one of: ${validSubCategories.join(', ')}.`,
      });
    }

    const { details, error: detailsError } = sanitizeCategoryDetails(
      category,
      subCategory,
      req.body?.details || {}
    );
    if (detailsError) {
      return res.status(400).json({ error: detailsError });
    }

    const derivedTitle =
      rawTitle ||
      (details.assemblyName
        ? details.deviceName
          ? `${details.assemblyName} (${details.deviceName})`
          : details.assemblyName
        : details.partName
          ? details.partNumber
            ? `${details.partName} (${details.partNumber})`
            : details.partName
          : '');

    if (!derivedTitle) {
      return res.status(400).json({ error: 'Task title is required.' });
    }

    const { assignedTo, assignedToEmail } = await resolveAssignee(
      rawAssignedTo,
      rawAssignedToEmail
    );
    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();

    let parsedDueDate;
    if (dueDate) {
      parsedDueDate = new Date(dueDate);
      if (Number.isNaN(parsedDueDate.getTime())) {
        return res.status(400).json({ error: 'Invalid due date.' });
      }
    }

    const rawCode = (req.body?.taskCode || '').trim().toUpperCase();
    const generatedCode = `TSK-${Date.now().toString().slice(-5)}`;
    const taskCode = rawCode || generatedCode;

    const created = await Task.create({
      taskCode,
      title: derivedTitle,
      category,
      subCategory,
      priority,
      status: 'To Do',
      assignedTo,
      assignedToEmail,
      assignedBy: isTaskAssigned({ assignedTo, assignedToEmail }) ? actorEmail : '',
      assignedByName: isTaskAssigned({ assignedTo, assignedToEmail }) ? actorName : '',
      dueDate: parsedDueDate,
      description,
      details,
      createdBy: actorEmail,
    });

    res.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
}

export async function updateTask(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid task ID.' });
    }

    const existing = await Task.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    if (!canUserWorkOnTask(existing, req.user)) {
      return res.status(403).json({
        error: `Access denied: only ${existing.assignedTo || 'the assigned person'} and the task assigner can work on this task.`,
      });
    }

    const editKeys = [
      'title',
      'subCategory',
      'priority',
      'assignedTo',
      'assignedToEmail',
      'description',
      'dueDate',
      'details',
    ];
    const isEditRequest = editKeys.some((key) => req.body?.[key] !== undefined);
    if (isEditRequest && !isTaskAssigner(existing, req.user)) {
      return res.status(403).json({
        error: 'Access denied: only the task assigner can edit task details.',
      });
    }

    if (req.body?.status) {
      const check = validateSequentialTaskStatus(existing.status, req.body.status);
      if (!check.valid) {
        return res.status(400).json({ error: check.message });
      }
      existing.status = req.body.status;
    }

    if (req.body?.title !== undefined) existing.title = String(req.body.title).trim();
    if (req.body?.subCategory !== undefined) {
      const nextSub = String(req.body.subCategory).trim();
      const validSubs = TASK_SUBCATEGORIES_BY_CATEGORY[existing.category] || [];
      if (!validSubs.includes(nextSub)) {
        return res.status(400).json({
          error: `Sub-category for ${existing.category} must be one of: ${validSubs.join(', ')}.`,
        });
      }
      existing.subCategory = nextSub;
    }
    if (req.body?.priority !== undefined) existing.priority = req.body.priority;
    if (req.body?.assignedTo !== undefined || req.body?.assignedToEmail !== undefined) {
      const resolved = await resolveAssignee(req.body.assignedTo, req.body.assignedToEmail);
      existing.assignedTo = resolved.assignedTo;
      existing.assignedToEmail = resolved.assignedToEmail;
      if (isTaskAssigned(resolved)) {
        existing.assignedBy = normalizeEmail(req.user?.email || '');
        existing.assignedByName = String(req.user?.name || req.user?.email || '').trim();
      } else {
        existing.assignedBy = '';
        existing.assignedByName = '';
      }
    }
    if (req.body?.description !== undefined) {
      existing.description = String(req.body.description).trim();
    }
    if (req.body?.dueDate !== undefined) {
      if (req.body.dueDate) {
        const parsedDueDate = new Date(req.body.dueDate);
        if (Number.isNaN(parsedDueDate.getTime())) {
          return res.status(400).json({ error: 'Invalid due date.' });
        }
        existing.dueDate = parsedDueDate;
      } else {
        existing.dueDate = undefined;
      }
    }
    if (req.body?.details !== undefined) {
      const { details, error: detailsError } = sanitizeCategoryDetails(
        existing.category,
        existing.subCategory,
        req.body.details
      );
      if (detailsError) {
        return res.status(400).json({ error: detailsError });
      }
      existing.details = details;
    }

    await existing.save();
    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

export async function acceptTask(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid task ID.' });
    }

    const existing = await Task.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    if (isTaskAssigned(existing) && !isTaskAssignee(existing, req.user)) {
      return res.status(403).json({
        error: `Only the assigned person (${existing.assignedTo}) can accept this task.`,
      });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();

    if (!isTaskAssigned(existing)) {
      existing.assignedTo = actorName;
      existing.assignedToEmail = actorEmail;
    }

    if (!existing.acceptedAt) {
      existing.acceptedAt = new Date();
      existing.acceptedBy = actorEmail;
      existing.acceptedByName = actorName;
    }

    if (!existing.iirNumber) {
      existing.iirNumber = await generateNextIirNumber(existing.acceptedAt);
    }

    if (existing.status === 'To Do') {
      existing.status = 'In Progress';
    }

    await existing.save();
    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

export async function deleteTask(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid task ID.' });
    }

    const existing = await Task.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    if (!isTaskAssigner(existing, req.user)) {
      return res.status(403).json({
        error: 'Access denied: only the task assigner can delete a task.',
      });
    }

    if (isTaskAccepted(existing)) {
      return res.status(403).json({
        error: 'Cannot delete task: it has already been accepted by the assigned person.',
      });
    }

    await Task.findByIdAndDelete(req.params.id);
    return res.json({ data: existing, message: `Deleted task ${existing.taskCode}.` });
  } catch (error) {
    return next(error);
  }
}

const VALID_IIR_DISPOSITIONS = ['Accepted', 'Accepted with Deviation', 'Rejected / Hold'];
const VALID_CHECK_RESULTS = ['Pass', 'Fail', 'N/A'];

export async function submitTaskIir(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid task ID.' });
    }

    const existing = await Task.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    if (!canUserWorkOnTask(existing, req.user)) {
      return res.status(403).json({
        error: `Access denied: only ${existing.assignedTo || 'the assigned person'} and the task assigner can work on this IIR.`,
      });
    }

    if (existing.status === 'Complete') {
      return res.status(400).json({ error: 'This IIR has already been completed.' });
    }

    const action = ['draft', 'review', 'complete', 'return'].includes(req.body?.action)
      ? req.body.action
      : 'review';
    const isManagerOrAdmin = ['QC Manager', 'Administration'].includes(req.user?.role);
    const targetAction = action === 'complete' && !isManagerOrAdmin ? 'review' : action;

    if (targetAction === 'complete' && !isManagerOrAdmin) {
      return res.status(403).json({
        error: 'Only a QC Manager or Administrator can complete final IIR approval.',
      });
    }

    const inspectionDate = String(
      req.body?.inspectionDate || new Date().toISOString().slice(0, 10)
    ).trim();
    const rawSampledInput = req.body?.sampledQty;
    const rawAcceptedInput = req.body?.acceptedQty;
    const sampledQty =
      rawSampledInput === '' || rawSampledInput === undefined || rawSampledInput === null
        ? 0
        : Number(rawSampledInput);
    const acceptedQty =
      rawAcceptedInput === '' || rawAcceptedInput === undefined || rawAcceptedInput === null
        ? 0
        : Number(rawAcceptedInput);
    const disposition = VALID_IIR_DISPOSITIONS.includes(req.body?.disposition)
      ? req.body.disposition
      : 'Accepted';
    const ncrNumber = String(req.body?.ncrNumber || '').trim();
    const remarks = String(req.body?.remarks || '').trim();
    const managerReviewNotes = String(req.body?.managerReviewNotes || '').trim();

    if (
      !Number.isFinite(sampledQty) ||
      !Number.isFinite(acceptedQty) ||
      sampledQty < 0 ||
      acceptedQty < 0
    ) {
      return res.status(400).json({ error: 'Quantities must be valid non-negative numbers.' });
    }

    const rawReceived = Number(existing.details?.receivedQty || existing.details?.sampleQty || 0);
    const hasReceivedLot = Number.isFinite(rawReceived) && rawReceived > 0;
    const receivedQty = hasReceivedLot ? rawReceived : Math.max(0, sampledQty);
    const hasAcceptedEntry =
      rawAcceptedInput !== '' && rawAcceptedInput !== undefined && rawAcceptedInput !== null;
    const effectiveAcceptedQty = Math.max(0, acceptedQty);
    const effectiveRejectedQty = hasReceivedLot
      ? hasAcceptedEntry
        ? Math.max(0, rawReceived - effectiveAcceptedQty)
        : 0
      : hasAcceptedEntry
        ? Math.max(0, sampledQty - effectiveAcceptedQty)
        : 0;

    const rawRejections = Array.isArray(req.body?.rejections) ? req.body.rejections : [];
    const rejections = [];
    for (let i = 0; i < rawRejections.length; i += 1) {
      const item = rawRejections[i] || {};
      const rawQty = String(item?.qty ?? '').trim();
      const qtyNum = rawQty === '' ? 0 : Number(rawQty);
      const reason = String(item?.reason || '').trim();
      if (!Number.isFinite(qtyNum) || qtyNum < 0) {
        return res.status(400).json({
          error: `Rejection row ${i + 1} quantity must be a valid non-negative number.`,
        });
      }
      if (qtyNum > 0 || reason) {
        rejections.push({ qty: qtyNum, reason });
      }
    }

    const rejectionBreakdownTotal = rejections.reduce((sum, item) => sum + item.qty, 0);

    const rawSampleCount = Number(req.body?.sampleCount ?? 1);
    const sampleCount = Number.isFinite(rawSampleCount)
      ? Math.max(1, Math.min(20, Math.floor(rawSampleCount)))
      : 1;

    const rawChecks = Array.isArray(req.body?.checks) ? req.body.checks : [];
    const checks = rawChecks
      .map((item) => {
        const requestedRowCount = Number(
          item?.sampleCount || (Array.isArray(item?.samples) && item.samples.length) || sampleCount
        );
        const rowSampleCount = Number.isFinite(requestedRowCount)
          ? Math.max(1, Math.min(20, Math.floor(requestedRowCount)))
          : sampleCount;
        const rawSamples = Array.isArray(item?.samples)
          ? item.samples.slice(0, rowSampleCount).map((s) => String(s ?? '').trim())
          : item?.observed
            ? [String(item.observed).trim()]
            : [];
        while (rawSamples.length < rowSampleCount) {
          rawSamples.push('');
        }
        const observedSummary =
          rawSamples.filter(Boolean).join(', ') || String(item?.observed || '').trim();
        return {
          parameter: String(item?.parameter || '').trim(),
          specification: String(item?.specification || '').trim(),
          tolerancePlus: String(item?.tolerancePlus || '').trim(),
          toleranceMinus: String(item?.toleranceMinus || '').trim(),
          instrument: String(item?.instrument || '').trim(),
          uom: String(item?.uom || '').trim(),
          sampleCount: rowSampleCount,
          samples: rawSamples,
          observed: observedSummary,
          result: VALID_CHECK_RESULTS.includes(item?.result) ? item.result : 'Pass',
        };
      })
      .filter(
        (item) =>
          item.parameter ||
          item.specification ||
          item.tolerancePlus ||
          item.toleranceMinus ||
          item.instrument ||
          item.uom ||
          item.observed ||
          item.samples.some(Boolean)
      );

    if (targetAction === 'review' || targetAction === 'complete') {
      if (
        rawSampledInput === '' ||
        rawSampledInput === undefined ||
        rawSampledInput === null ||
        sampledQty <= 0
      ) {
        return res
          .status(400)
          .json({ error: 'Enter Sampled Qty manually (> 0) before submitting IIR.' });
      }
      if (!hasAcceptedEntry) {
        return res
          .status(400)
          .json({ error: 'Enter Accepted Qty manually before submitting IIR.' });
      }
      if (hasReceivedLot && sampledQty > rawReceived) {
        return res.status(400).json({
          error: `Sampled Qty (${sampledQty}) cannot exceed Received Qty (${rawReceived}).`,
        });
      }
      if (hasReceivedLot && effectiveAcceptedQty > rawReceived) {
        return res.status(400).json({
          error: `Accepted Qty (${effectiveAcceptedQty}) cannot exceed Received Qty (${rawReceived}).`,
        });
      }
      if (!hasReceivedLot && effectiveAcceptedQty > sampledQty) {
        return res.status(400).json({
          error: `Accepted Qty (${effectiveAcceptedQty}) cannot exceed Sampled Qty (${sampledQty}).`,
        });
      }
      for (let i = 0; i < rejections.length; i += 1) {
        const rejRow = rejections[i];
        if (rejRow.qty > 0 && !rejRow.reason) {
          return res.status(400).json({
            error: `Enter Reason for Rejection on rejection row ${i + 1} (Qty ${rejRow.qty}).`,
          });
        }
        if (rejRow.reason && rejRow.qty <= 0) {
          return res.status(400).json({
            error: `Enter a rejected quantity greater than 0 for "${rejRow.reason}".`,
          });
        }
      }
      if (effectiveRejectedQty > 0) {
        if (rejections.length === 0) {
          return res.status(400).json({
            error: `Enter the reason(s) for the ${effectiveRejectedQty} rejected quantity in the Summary before submitting.`,
          });
        }
        if (rejectionBreakdownTotal !== effectiveRejectedQty) {
          return res.status(400).json({
            error: `Rejection breakdown total (${rejectionBreakdownTotal}) must equal Rejected Qty (${effectiveRejectedQty}).`,
          });
        }
      }
      const isMechanical = existing.subCategory === 'Mechanical components Inward';
      const invalidCheck = checks.find((c) => {
        const expectedCount = c.sampleCount || sampleCount;
        const allSamplesFilled =
          c.samples.length >= expectedCount &&
          c.samples.slice(0, expectedCount).every((val) => val.length > 0);
        if (isMechanical) {
          return !c.parameter || !c.specification || !c.instrument || !c.uom || !allSamplesFilled;
        }
        return !c.parameter || !allSamplesFilled;
      });
      if (invalidCheck) {
        const expectedCount = invalidCheck.sampleCount || sampleCount;
        return res.status(400).json({
          error: isMechanical
            ? `For Mechanical IIR, fill Parameter, Required Specification, Instrument, UOM, and all ${expectedCount} sample reading(s).`
            : `Fill Parameter name and all ${expectedCount} sample reading(s) for every parameter row.`,
        });
      }
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();

    if (isTaskAssignee(existing, req.user) && !existing.acceptedAt) {
      existing.acceptedAt = new Date();
      existing.acceptedBy = actorEmail;
      existing.acceptedByName = actorName;
    }

    if (!existing.iirNumber) {
      existing.iirNumber = await generateNextIirNumber(existing.acceptedAt || new Date());
    }

    let createdNcr = null;
    let resolvedNcrNumber = ncrNumber || existing.iirReport?.ncrNumber || '';
    let resolvedNcrId = existing.iirReport?.ncrId || null;

    if (
      (targetAction === 'review' || targetAction === 'complete') &&
      effectiveRejectedQty > 0
    ) {
      createdNcr = await createOrUpdateNcrForTask({
        task: existing,
        receivedQty,
        sampledQty,
        acceptedQty: effectiveAcceptedQty,
        rejectedQty: effectiveRejectedQty,
        rejections,
        remarks,
        actorEmail,
        actorName,
      });
      resolvedNcrNumber = createdNcr.ncrNumber;
      resolvedNcrId = createdNcr._id;
    }

    const prevReport = existing.iirReport || {};
    existing.iirReport = {
      inspectionDate,
      sampleCount,
      receivedQty,
      sampledQty,
      acceptedQty: effectiveAcceptedQty,
      rejectedQty: effectiveRejectedQty,
      disposition,
      ncrNumber: resolvedNcrNumber,
      ncrId: resolvedNcrId,
      reviewAssignedRole:
        targetAction === 'review' ? 'QC Manager' : prevReport.reviewAssignedRole || '',
      submittedForReviewAt:
        targetAction === 'review' ? new Date() : prevReport.submittedForReviewAt || undefined,
      submittedForReviewBy:
        targetAction === 'review' ? actorEmail : prevReport.submittedForReviewBy || '',
      submittedForReviewByName:
        targetAction === 'review' ? actorName : prevReport.submittedForReviewByName || '',
      inspectorCompletedAt:
        targetAction === 'review'
          ? new Date()
          : prevReport.inspectorCompletedAt || (targetAction === 'complete' ? new Date() : undefined),
      inspectorCompletedBy:
        targetAction === 'review'
          ? actorEmail
          : prevReport.inspectorCompletedBy || (targetAction === 'complete' ? actorEmail : ''),
      inspectorCompletedByName:
        targetAction === 'review'
          ? actorName
          : prevReport.inspectorCompletedByName || (targetAction === 'complete' ? actorName : ''),
      managerReviewNotes:
        targetAction === 'complete' || targetAction === 'return'
          ? managerReviewNotes
          : prevReport.managerReviewNotes || '',
      reviewedAt:
        targetAction === 'complete' || targetAction === 'return'
          ? new Date()
          : prevReport.reviewedAt || undefined,
      reviewedBy:
        targetAction === 'complete' || targetAction === 'return'
          ? actorEmail
          : prevReport.reviewedBy || '',
      reviewedByName:
        targetAction === 'complete' || targetAction === 'return'
          ? actorName
          : prevReport.reviewedByName || '',
      rejections,
      checks,
      remarks,
      updatedAt: new Date(),
      ...(targetAction === 'complete'
        ? {
            completedAt: new Date(),
            completedBy: actorEmail,
            completedByName: actorName,
          }
        : {}),
    };

    if (targetAction === 'complete') {
      existing.status = 'Complete';
      await Ncr.updateMany(
        { taskId: existing._id, status: 'Review' },
        {
          $set: {
            status: 'Approved',
            reviewedAt: new Date(),
            reviewedBy: actorEmail,
            reviewedByName: actorName,
            ...(managerReviewNotes ? { managerNotes: managerReviewNotes } : {}),
          },
        }
      );
      if (createdNcr) {
        createdNcr.status = 'Approved';
      }
    } else if (targetAction === 'review') {
      existing.status = 'Review';
    } else if (targetAction === 'return') {
      existing.status = 'In Progress';
    } else if (existing.status === 'To Do') {
      existing.status = 'In Progress';
    }

    await existing.save();
    return res.json({ data: existing, ...(createdNcr ? { ncr: createdNcr } : {}) });
  } catch (error) {
    return next(error);
  }
}
