import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import {
  CHECKPOINT_SUBCATEGORIES,
  IirCounter,
  Task,
  TASK_CATEGORIES,
  TASK_STATUSES,
  TASK_SUBCATEGORIES_BY_CATEGORY,
} from '../models/Task.js';
import { Ncr } from '../models/Ncr.js';
import {
  DEFAULT_FORMAT_VARS,
  MASTER_REFERENCE_TYPES,
  MasterFormatConfig,
  MasterReference,
} from '../models/MasterReference.js';
import { User } from '../models/User.js';
import { normalizeEmail, resolveUserRole } from '../config/rbac.js';
import { createOrUpdateNcrForTask } from './ncrController.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';
import { getCachedValue, setCachedValue } from '../utils/memoryCache.js';
import {
  buildSplitGrnBlockerMessage,
  closeBatchGrnRecords,
  getSplitBatchGrn,
  getSplitBatchStatus,
  syncSplitBatchGrn,
} from '../utils/splitBatchGrn.js';

export const GRN_NUMBER_REGEX = /^GRN-\d{1,10}$/;

function normalizeGrnNumber(value = '') {
  return String(value || '').trim().toUpperCase();
}

function isValidGrnNumber(value = '') {
  return GRN_NUMBER_REGEX.test(normalizeGrnNumber(value));
}

function getFinancialYearCode(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  const validDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const month = validDate.getMonth();
  const fullYear = validDate.getFullYear();
  const startYear = (month >= 3 ? fullYear : fullYear - 1) % 100;
  const endYear = (startYear + 1) % 100;
  return `${String(startYear).padStart(2, '0')}-${String(endYear).padStart(2, '0')}`;
}

const INSPECTION_REF_PREFIX_BY_CATEGORY = {
  'Inward Inspection': 'IIR',
  'Device Inspection': 'FIR',
  'Vendor-line Inspection': 'VIR',
};

function getInspectionRefPrefix(category = '') {
  return INSPECTION_REF_PREFIX_BY_CATEGORY[category] || 'IIR';
}

async function generateNextIirNumber(date = new Date(), category = 'Inward Inspection') {
  const fy = getFinancialYearCode(date);
  const docPrefix = getInspectionRefPrefix(category);
  const prefix = `${docPrefix}/${fy}`;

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

function getAssignedInspectorsList(task) {
  if (Array.isArray(task?.assignedInspectors) && task.assignedInspectors.length > 0) {
    const seen = new Set();
    const list = [];
    for (const item of task.assignedInspectors) {
      const name = String(item?.name || item?.assignedTo || item?.email || '').trim();
      const email = normalizeEmail(item?.email || item?.assignedToEmail || '');
      if (!email && (!name || name.toLowerCase() === 'unassigned')) continue;
      const key = email || name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ name: name || email, email });
    }
    if (list.length > 0) return list;
  }

  const singleEmail = normalizeEmail(task?.assignedToEmail || '');
  const singleName = String(task?.assignedTo || '').trim();
  if (singleEmail || (singleName && singleName.toLowerCase() !== 'unassigned')) {
    return [{ name: singleName || singleEmail, email: singleEmail }];
  }
  return [];
}

function isTaskAssigned(task) {
  return getAssignedInspectorsList(task).length > 0;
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

  return getAssignedInspectorsList(task).some((assignee) => {
    const assigneeEmail = normalizeEmail(assignee.email || '');
    const assigneeName = String(assignee.name || '').trim().toLowerCase();
    return (
      (Boolean(assigneeEmail) && Boolean(userEmail) && assigneeEmail === userEmail) ||
      (!assigneeEmail && Boolean(assigneeName) && Boolean(userName) && assigneeName === userName)
    );
  });
}

function isTaskAccepted(task) {
  if (!task) return false;
  return Boolean(task.acceptedAt) || (Boolean(task.status) && task.status !== 'To Do');
}

function userHasApprovalAccess(user) {
  if (!user) return false;
  if (user.permissions?.approvals?.approve !== undefined) {
    return Boolean(user.permissions.approvals.approve);
  }
  return ['QC Manager', 'Administration'].includes(user.role);
}

function isTaskAcceptedByUser(task, user) {
  if (!task || !user) return false;
  const acceptedBy = normalizeEmail(task.acceptedBy || '');
  if (!acceptedBy) return false;
  return acceptedBy === normalizeEmail(user.email || '');
}

function canApproveSubmittedIir(task, user) {
  if (!task || !user) return false;
  const userRole = resolveUserRole(user.email, user.role);
  if (task.category === 'Device Inspection' || task.category === 'Vendor-line Inspection') {
    return ['QC Manager', 'Administration'].includes(userRole);
  }
  if (userRole === 'Administration') return true;

  const canApproveRole =
    Boolean(user.permissions?.approvals?.approve) ||
    ['QC Manager', 'QC Engineer', 'QC Engineer Vendor Line', 'Administration'].includes(
      user.role
    );
  if (!canApproveRole) return false;

  const assignerEmail = normalizeEmail(task.assignedBy || task.createdBy || '');
  const assignerIsInspector = ['QC Inspector', 'Tester'].includes(task.assignedByRole);
  const designatedApproverEmail = assignerIsInspector
    ? normalizeEmail(task.taskApprovedBy || '')
    : assignerEmail;

  if (designatedApproverEmail) {
    return normalizeEmail(user.email || '') === designatedApproverEmail;
  }

  return userHasApprovalAccess(user);
}

function buildTaskAccessDeniedError(task, actionLabel = 'work on this task') {
  if (task?.status === 'Review') {
    if (task.category === 'Device Inspection') {
      return `Access denied: Device Inspection FIR review and approval is restricted to QC Manager only.`;
    }
    if (task.category === 'Vendor-line Inspection') {
      return `Access denied: Vendor-line Inspection VIR review and approval is restricted to QC Manager only.`;
    }
    const approverLabel =
      (['QC Inspector', 'Tester'].includes(task.assignedByRole)
        ? task.taskApprovedByName || task.taskApprovedBy
        : task.assignedByName || task.assignedBy) || 'the assigned Manager/Engineer';
    return `Access denied: only ${approverLabel} or Administration can ${actionLabel}.`;
  }
  if (String(task?.acceptedBy || '').trim()) {
    return `Access denied: only ${task.acceptedByName || task.acceptedBy} (who accepted this task) can ${actionLabel}.`;
  }
  return `Access denied: only ${task?.assignedTo || 'the assigned person'} can ${actionLabel}.`;
}

function canUserWorkOnTask(task, user) {
  if (!task || !user) return false;
  if (task.status === 'Complete') return false;
  if (task.status === 'Review') {
    return canApproveSubmittedIir(task, user);
  }
  if (String(task.acceptedBy || '').trim()) {
    return isTaskAcceptedByUser(task, user);
  }
  if (!isTaskAssigned(task)) return true;

  return isTaskAssignee(task, user);
}

function shouldRequireTaskApproval() {
  // Self-assigned and engineer-created tasks go directly to Task Manager without task approval gating.
  return false;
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

async function resolveTaskAssignmentPayload(body = {}, { singleAssigneeOnly = false } = {}) {
  const rawList = Array.isArray(body?.assignedInspectors) ? body.assignedInspectors : null;
  if (rawList !== null && rawList.length > 0) {
    const seen = new Set();
    const assignees = [];
    for (const entry of rawList) {
      const rawName = typeof entry === 'string' ? entry : entry?.name || entry?.assignedTo || '';
      const rawEmail = typeof entry === 'string' ? '' : entry?.email || entry?.assignedToEmail || '';
      const resolved = await resolveAssignee(rawName, rawEmail);
      if (!resolved.assignedToEmail && resolved.assignedTo.toLowerCase() === 'unassigned') {
        continue;
      }
      const uniqueKey = resolved.assignedToEmail || resolved.assignedTo.toLowerCase();
      if (seen.has(uniqueKey)) continue;
      seen.add(uniqueKey);
      assignees.push({
        name: resolved.assignedTo,
        email: resolved.assignedToEmail,
      });
      if (singleAssigneeOnly) break;
    }
    if (assignees.length === 0) {
      return { assignedTo: 'Unassigned', assignedToEmail: '', assignedInspectors: [] };
    }
    return {
      assignedTo: assignees.map((a) => a.name).join(', '),
      assignedToEmail: assignees[0].email || '',
      assignedInspectors: assignees,
    };
  }

  const resolved = await resolveAssignee(body?.assignedTo || '', body?.assignedToEmail || '');
  const assigned =
    Boolean(resolved.assignedToEmail) || resolved.assignedTo.toLowerCase() !== 'unassigned';
  return {
    assignedTo: resolved.assignedTo,
    assignedToEmail: resolved.assignedToEmail,
    assignedInspectors: assigned
      ? [{ name: resolved.assignedTo, email: resolved.assignedToEmail }]
      : [],
  };
}

const DEVICE_INSPECTION_DESCRIPTIONS_BY_SUBCATEGORY = {
  'Intermediate QC': ['Assembly Line', 'Intermediate QC'],
  'Final QC': ['Final Inspection'],
  'Final Visual Inspection': ['Appearance Look'],
};

const SUBCATEGORY_REQUIRED_ASSIGNMENT = new Set(
  Object.keys(DEVICE_INSPECTION_DESCRIPTIONS_BY_SUBCATEGORY)
);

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
    { key: 'productionOrderNumber', label: 'Production Order No', required: false },
    { key: 'inspectionStage', label: 'Device Stage', required: false },
  ],
  'Vendor-line Inspection': [
    { key: 'vendorName', label: 'Vendor Name', required: true },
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
  { key: 'vendorName', label: 'Vendor Name', required: false },
  { key: 'workOrderNumber', label: 'Production Order / Work Order No', required: false },
  { key: 'receivedQty', label: 'Received Quantity', required: true },
];

const DEVICE_CATEGORIES = ['New', 'Refurbished'];

const DEVICE_STREAMLINED_FIELDS = [
  { key: 'deviceModel', label: 'Device / Model', required: true },
  { key: 'deviceCategory', label: 'Device Category', required: false, defaultValue: 'New' },
  { key: 'inspectionDescription', label: 'Inspection Description', required: true },
  { key: 'productionOrderNumber', label: 'Production Order No', required: false },
];

const SUBCATEGORY_SCHEMA = {
  'Mechanical components Inward': INWARD_COMPONENT_FIELDS,
  'Electrical & Electronics components Inward': INWARD_COMPONENT_FIELDS,
  'Bought - out (Consumables)': INWARD_COMPONENT_FIELDS,
  'Sub - Assembly QC': INWARD_SUBASSEMBLY_FIELDS,
  'Intermediate QC': DEVICE_STREAMLINED_FIELDS,
  'Final QC': DEVICE_STREAMLINED_FIELDS,
  'Final Visual Inspection': DEVICE_STREAMLINED_FIELDS,
};

function sanitizeCategoryDetails(category, subCategory, rawDetails = {}) {
  const fields = SUBCATEGORY_SCHEMA[subCategory] || CATEGORY_SCHEMA[category] || [];
  const cleaned = {};
  for (const field of fields) {
    const val = rawDetails?.[field.key];
    let strVal = val === undefined || val === null ? '' : String(val).trim();
    if (field.required && !strVal) {
      return { error: `${field.label} is required for ${subCategory || category}.` };
    }
    if (field.key === 'inspectionDescription' && strVal) {
      const allowedDescriptions =
        DEVICE_INSPECTION_DESCRIPTIONS_BY_SUBCATEGORY[subCategory] ||
        Object.values(DEVICE_INSPECTION_DESCRIPTIONS_BY_SUBCATEGORY).flat();
      const matchedDesc = allowedDescriptions.find(
        (opt) => opt.toLowerCase() === strVal.toLowerCase()
      );
      if (!matchedDesc) {
        return {
          error: `Inspection Description${
            subCategory ? ` for ${subCategory}` : ''
          } must be one of: ${allowedDescriptions.join(', ')}.`,
        };
      }
      strVal = matchedDesc;
    }
    if (field.key === 'deviceCategory') {
      const candidate = strVal || field.defaultValue || '';
      if (candidate) {
        const matchedCat = DEVICE_CATEGORIES.find(
          (opt) => opt.toLowerCase() === candidate.toLowerCase()
        );
        if (!matchedCat) {
          return {
            error: `Device Category must be one of: ${DEVICE_CATEGORIES.join(', ')}.`,
          };
        }
        strVal = matchedCat;
      }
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
    const cached = getCachedValue('assignees:all');
    if (cached) {
      return res.json({ data: cached });
    }
    const users = await User.find({})
      .select('_id name email role picture')
      .sort({ name: 1 })
      .lean();
    const data = users.map((u) => ({
      id: u._id.toString(),
      name: u.name,
      email: u.email,
      role: resolveUserRole(u.email, u.role),
      picture: u.picture || '',
    }));
    setCachedValue('assignees:all', data, 60000);
    return res.json({ data });
  } catch (error) {
    return next(error);
  }
}

async function resolveLockedPartNumberInDetails(details) {
  if (!details || typeof details !== 'object') return;
  const partName = String(details.partName || details.assemblyName || '').trim();
  if (!partName) return;
  try {
    const existingPart = await MasterReference.findOne({
      type: 'part',
      normalizedValue: partName.toLowerCase(),
    }).lean();
    const lockedNo = String(existingPart?.linkedValue || '').trim();
    if (lockedNo) {
      details.partNumber = lockedNo;
    }
  } catch {
    // Non-blocking lookup
  }
}

async function recordMasterReferencesFromDetails({ details, actorEmail = '' } = {}) {
  // Masters are managed exclusively in the MasterReference collection; only combine
  // a newly entered Part No onto an existing Part Name that has no linkedValue yet.
  try {
    const partName = String(details?.partName || details?.assemblyName || '').trim();
    const partNumber = String(details?.partNumber || '').trim();
    if (!partName || !partNumber) return;

    const existingPart = await MasterReference.findOne({
      type: 'part',
      normalizedValue: partName.toLowerCase(),
    });
    if (existingPart && !String(existingPart.linkedValue || '').trim()) {
      existingPart.linkedValue = partNumber;
      await existingPart.save();

      await MasterReference.updateOne(
        { type: 'partNumber', normalizedValue: partNumber.toLowerCase() },
        {
          $setOnInsert: {
            type: 'partNumber',
            value: partNumber,
            normalizedValue: partNumber.toLowerCase(),
            createdBy: normalizeEmail(actorEmail),
          },
        },
        { upsert: true }
      );

      publishQmsEvent({
        scope: 'tasks',
        action: 'update_master_refs',
        actorEmail: normalizeEmail(actorEmail),
      });
    }
  } catch {
    // Non-blocking master sync
  }
}

let hasBackfilledPartNumbers = false;

async function backfillPartNumbersFromPreviousTasks(savedRefs) {
  if (hasBackfilledPartNumbers) return false;
  hasBackfilledPartNumbers = true;

  const unlinkedParts = savedRefs.filter(
    (ref) => ref.type === 'part' && !String(ref.linkedValue || '').trim()
  );
  if (unlinkedParts.length === 0) return false;

  const historicalTasks = await Task.find(
    {
      $or: [
        { 'details.partName': { $exists: true, $ne: '' } },
        { 'details.assemblyName': { $exists: true, $ne: '' } },
      ],
      'details.partNumber': { $exists: true, $ne: '' },
    },
    { 'details.partName': 1, 'details.assemblyName': 1, 'details.partNumber': 1 }
  )
    .sort({ updatedAt: -1, createdAt: -1 })
    .lean();

  if (!historicalTasks.length) return false;

  const partNoMap = new Map();
  for (const t of historicalTasks) {
    const pName = String(t?.details?.partName || t?.details?.assemblyName || '').trim();
    const pNo = String(t?.details?.partNumber || '').trim();
    if (!pName || !pNo) continue;
    const key = pName.toLowerCase();
    if (!partNoMap.has(key)) {
      partNoMap.set(key, pNo);
    }
  }

  let updatedAny = false;
  for (const partRef of unlinkedParts) {
    const matchedNo = partNoMap.get(String(partRef.normalizedValue || partRef.value || '').toLowerCase());
    if (!matchedNo) continue;
    await MasterReference.updateOne(
      { _id: partRef._id, $or: [{ linkedValue: '' }, { linkedValue: { $exists: false } }] },
      { $set: { linkedValue: matchedNo } }
    );
    partRef.linkedValue = matchedNo;
    updatedAny = true;
  }
  return updatedAny;
}

export async function listMasterReferences(req, res, next) {
  try {
    const [savedRefs, formatDoc] = await Promise.all([
      MasterReference.find().sort({ value: 1 }).lean(),
      typeof MasterFormatConfig?.findById === 'function'
        ? MasterFormatConfig.findById('default').lean()
        : Promise.resolve(null),
    ]);

    await backfillPartNumbersFromPreviousTasks(savedRefs);

    const maps = {
      vendor: new Map(),
      part: new Map(),
      device: new Map(),
      partNumber: new Map(),
      parameter: new Map(),
      rejectionReason: new Map(),
    };
    const addVal = (type, rawVal) => {
      if (!maps[type]) return false;
      const clean = String(rawVal || '').trim();
      if (!clean) return false;
      const lower = clean.toLowerCase();
      if (!maps[type].has(lower)) {
        maps[type].set(lower, clean);
        return true;
      }
      return false;
    };

    const partNumberByPart = {};
    for (const ref of savedRefs) {
      if (maps[ref.type]) {
        addVal(ref.type, ref.value);
        if (ref.type === 'part' && String(ref.linkedValue || '').trim()) {
          const linked = String(ref.linkedValue).trim();
          partNumberByPart[String(ref.value).trim().toLowerCase()] = linked;
          addVal('partNumber', linked);
        }
      }
    }

    const finalItems = savedRefs;

    const sortAlpha = (arr) => arr.sort((a, b) => a.localeCompare(b));
    const formatVars = {
      ...DEFAULT_FORMAT_VARS,
      ...(formatDoc
        ? {
            companyName: formatDoc.companyName || DEFAULT_FORMAT_VARS.companyName,
            departmentName: formatDoc.departmentName || DEFAULT_FORMAT_VARS.departmentName,
            iirPrefix: formatDoc.iirPrefix || DEFAULT_FORMAT_VARS.iirPrefix,
            firPrefix: formatDoc.firPrefix || DEFAULT_FORMAT_VARS.firPrefix,
            virPrefix: formatDoc.virPrefix || DEFAULT_FORMAT_VARS.virPrefix,
            ncrPrefix: formatDoc.ncrPrefix || DEFAULT_FORMAT_VARS.ncrPrefix,
            drnPrefix: formatDoc.drnPrefix || DEFAULT_FORMAT_VARS.drnPrefix,
            dirPrefix: formatDoc.dirPrefix || DEFAULT_FORMAT_VARS.dirPrefix,
          }
        : {}),
    };

    const payload = {
      vendors: sortAlpha(Array.from(maps.vendor.values())),
      parts: sortAlpha(Array.from(maps.part.values())),
      devices: sortAlpha(Array.from(maps.device.values())),
      partNumbers: sortAlpha(Array.from(maps.partNumber.values())),
      partNumberByPart,
      parameters: sortAlpha(Array.from(maps.parameter.values())),
      rejectionReasons: sortAlpha(Array.from(maps.rejectionReason.values())),
      items: finalItems,
      formatVars,
    };
    return res.json({ data: payload });
  } catch (error) {
    return next(error);
  }
}

export async function createMasterReference(req, res, next) {
  try {
    const type = String(req.body?.type || '').trim();
    const value = String(req.body?.value || '').trim();
    const linkedValue = type === 'part' ? String(req.body?.linkedValue || '').trim() : '';
    if (!MASTER_REFERENCE_TYPES.includes(type)) {
      return res.status(400).json({ error: 'Invalid master reference type.' });
    }
    if (!value) {
      return res.status(400).json({ error: 'Value is required.' });
    }
    if (type === 'part' && !linkedValue) {
      return res.status(400).json({ error: 'Part No is required when adding a Part.' });
    }
    const normalizedValue = value.toLowerCase();
    const existing = await MasterReference.findOne({ type, normalizedValue });
    if (existing) {
      return res.status(409).json({ error: `"${existing.value}" already exists in this master.` });
    }
    const actorEmail = normalizeEmail(req.user?.email || '');
    const created = await MasterReference.create({
      type,
      value,
      normalizedValue,
      linkedValue,
      createdBy: actorEmail,
    });
    if (type === 'part' && linkedValue) {
      await MasterReference.updateOne(
        { type: 'partNumber', normalizedValue: linkedValue.toLowerCase() },
        {
          $setOnInsert: {
            type: 'partNumber',
            value: linkedValue,
            normalizedValue: linkedValue.toLowerCase(),
            createdBy: actorEmail,
          },
        },
        { upsert: true }
      );
    }
    publishQmsEvent({
      scope: 'tasks',
      action: 'update_master_refs',
      actorEmail,
    });
    return res.status(201).json({ data: created });
  } catch (error) {
    return next(error);
  }
}

export async function updateMasterReference(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid master reference ID.' });
    }
    const existing = await MasterReference.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Master entry not found.' });
    }
    const value = String(req.body?.value || '').trim();
    if (!value) {
      return res.status(400).json({ error: 'Value is required.' });
    }
    if (type === 'part' && !linkedValue) {
      return res.status(400).json({ error: 'Part No is required when adding a Part.' });
    }
    const normalizedValue = value.toLowerCase();
    const duplicate = await MasterReference.findOne({
      _id: { $ne: existing._id },
      type: existing.type,
      normalizedValue,
    });
    if (duplicate) {
      return res.status(409).json({ error: `"${duplicate.value}" already exists in this master.` });
    }
    const actorEmail = normalizeEmail(req.user?.email || '');
    existing.value = value;
    existing.normalizedValue = normalizedValue;
    if (existing.type === 'part') {
      const nextLinked =
        req.body?.linkedValue !== undefined
          ? String(req.body.linkedValue || '').trim()
          : String(existing.linkedValue || '').trim();
      if (!nextLinked) {
        return res.status(400).json({ error: 'Part No is required for a Part entry.' });
      }
      existing.linkedValue = nextLinked;
      await MasterReference.updateOne(
        { type: 'partNumber', normalizedValue: nextLinked.toLowerCase() },
        {
          $setOnInsert: {
            type: 'partNumber',
            value: nextLinked,
            normalizedValue: nextLinked.toLowerCase(),
            createdBy: actorEmail,
          },
        },
        { upsert: true }
      );
    }
    await existing.save();
    publishQmsEvent({
      scope: 'tasks',
      action: 'update_master_refs',
      actorEmail,
    });
    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

function parseCsvRows(text = '') {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) =>
      line
        .split(',')
        .map((cell) => cell.trim().replace(/^"(.*)"$/, '$1').trim())
    );
}

export async function importMasterReferencesFromExcel(req, res, next) {
  try {
    const type = String(req.body?.type || '').trim();
    const fileBase64 = String(req.body?.fileBase64 || '').trim();
    const fileName = String(req.body?.fileName || '').trim().toLowerCase();
    if (!MASTER_REFERENCE_TYPES.includes(type)) {
      return res.status(400).json({ error: 'Invalid master reference type.' });
    }
    if (!fileBase64) {
      return res.status(400).json({ error: 'Excel or CSV file data is required.' });
    }

    const rawBase64 = fileBase64.includes(',') ? fileBase64.split(',').pop() : fileBase64;
    const buffer = Buffer.from(rawBase64, 'base64');

    let rows = [];
    if (fileName.endsWith('.csv')) {
      rows = parseCsvRows(buffer.toString('utf8'));
    } else {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer);
      const sheet = workbook.worksheets[0];
      if (!sheet) {
        return res.status(400).json({ error: 'No worksheet found in the uploaded file.' });
      }
      sheet.eachRow((row) => {
        const vals = [];
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          vals[colNumber - 1] = String(cell.text || cell.value || '').trim();
        });
        if (vals.some(Boolean)) {
          rows.push(vals);
        }
      });
    }

    if (rows.length === 0) {
      return res.status(400).json({ error: 'The uploaded file has no data rows.' });
    }

    // Detect and skip common header row
    const firstCol0 = String(rows[0]?.[0] || '').toLowerCase();
    const headerKeywords = [
      'value',
      'name',
      'vendor',
      'part name',
      'partnumber',
      'part number',
      'part no',
      'device',
      'parameter',
      'rejection',
      's.no',
      'sno',
      '#',
    ];
    let startIdx = 0;
    if (headerKeywords.some((kw) => firstCol0 === kw || firstCol0.includes(kw))) {
      startIdx = 1;
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    let imported = 0;
    let updated = 0;
    let skipped = 0;

    for (let i = startIdx; i < rows.length; i += 1) {
      const cols = rows[i] || [];
      const value = String(cols[0] || '').trim();
      const linkedValue = type === 'part' ? String(cols[1] || '').trim() : '';
      if (!value || (type === 'part' && !linkedValue)) {
        skipped += 1;
        continue;
      }

      const normalizedValue = value.toLowerCase();
      const existing = await MasterReference.findOne({ type, normalizedValue });
      if (existing) {
        if (type === 'part' && linkedValue && !String(existing.linkedValue || '').trim()) {
          existing.linkedValue = linkedValue;
          await existing.save();
          updated += 1;
        } else {
          skipped += 1;
        }
      } else {
        await MasterReference.create({
          type,
          value,
          normalizedValue,
          linkedValue,
          createdBy: actorEmail,
        });
        imported += 1;
      }

      if (type === 'part' && linkedValue) {
        await MasterReference.updateOne(
          { type: 'partNumber', normalizedValue: linkedValue.toLowerCase() },
          {
            $setOnInsert: {
              type: 'partNumber',
              value: linkedValue,
              normalizedValue: linkedValue.toLowerCase(),
              createdBy: actorEmail,
            },
          },
          { upsert: true }
        );
      }
    }

    publishQmsEvent({
      scope: 'tasks',
      action: 'update_master_refs',
      actorEmail,
    });

    return res.json({
      data: {
        imported,
        updated,
        skipped,
        totalRows: Math.max(0, rows.length - startIdx),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteMasterReference(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid master reference ID.' });
    }
    const deleted = await MasterReference.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Master entry not found.' });
    }
    publishQmsEvent({
      scope: 'tasks',
      action: 'update_master_refs',
      actorEmail: normalizeEmail(req.user?.email || ''),
    });
    return res.json({ data: deleted });
  } catch (error) {
    return next(error);
  }
}

export async function updateMasterFormatVars(req, res, next) {
  try {
    const cleanStr = (val, fallback) => {
      const s = String(val ?? '').trim();
      return s || fallback;
    };
    const cleanPrefix = (val, fallback) => {
      const s = String(val ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      return s || fallback;
    };
    const payload = {
      companyName: cleanStr(req.body?.companyName, DEFAULT_FORMAT_VARS.companyName),
      departmentName: cleanStr(req.body?.departmentName, DEFAULT_FORMAT_VARS.departmentName),
      iirPrefix: cleanPrefix(req.body?.iirPrefix, DEFAULT_FORMAT_VARS.iirPrefix),
      firPrefix: cleanPrefix(req.body?.firPrefix, DEFAULT_FORMAT_VARS.firPrefix),
      virPrefix: cleanPrefix(req.body?.virPrefix, DEFAULT_FORMAT_VARS.virPrefix),
      ncrPrefix: cleanPrefix(req.body?.ncrPrefix, DEFAULT_FORMAT_VARS.ncrPrefix),
      drnPrefix: cleanPrefix(req.body?.drnPrefix, DEFAULT_FORMAT_VARS.drnPrefix),
      dirPrefix: cleanPrefix(req.body?.dirPrefix, DEFAULT_FORMAT_VARS.dirPrefix),
      updatedBy: normalizeEmail(req.user?.email || ''),
    };
    const updated = await MasterFormatConfig.findOneAndUpdate(
      { _id: 'default' },
      { $set: payload },
      { new: true, upsert: true }
    );
    publishQmsEvent({
      scope: 'tasks',
      action: 'update_master_refs',
      actorEmail: normalizeEmail(req.user?.email || ''),
    });
    return res.json({ data: updated });
  } catch (error) {
    return next(error);
  }
}

export async function listTasks(req, res, next) {
  try {
    const query = {};
    if (req.query.category) query.category = req.query.category;
    if (req.query.subCategory) query.subCategory = req.query.subCategory;
    if (req.query.status) query.status = req.query.status;
    if (req.query.priority) query.priority = req.query.priority;

    if (req.user?.role === 'QC Inspector') {
      const inspEmail = normalizeEmail(req.user?.email || '');
      query.$and = query.$and || [];
      query.$and.push({
        $or: [
          { assignedToEmail: inspEmail },
          { 'assignedInspectors.email': inspEmail },
          {
            assignedToEmail: { $in: ['', null] },
            $or: [{ assignedInspectors: { $exists: false } }, { assignedInspectors: { $size: 0 } }],
          },
        ],
      });
    } else if (req.user?.role === 'QC Engineer') {
      query.$and = query.$and || [];
      query.$and.push({
        category: { $in: ['Inward Inspection', 'Device Inspection'] },
      });
    } else if (req.user?.role === 'QC Engineer Vendor Line') {
      query.$and = query.$and || [];
      query.$and.push({
        category: 'Vendor-line Inspection',
      });
    }

    if (req.query.q) {
      const regex = new RegExp(escapeRegExp(req.query.q.trim()), 'i');
      query.$and = query.$and || [];
      query.$and.push({
        $or: [
        { taskCode: regex },
        { iirNumber: regex },
        { title: regex },
        { subCategory: regex },
        { assignedTo: regex },
        { 'assignedInspectors.name': regex },
        { description: regex },
        { 'details.partName': regex },
        { 'details.partNumber': regex },
        { 'details.drawingNumber': regex },
        { 'details.revNumber': regex },
        { 'details.mpnNumber': regex },
        { 'details.assemblyName': regex },
        { 'details.deviceName': regex },
        { 'details.deviceModel': regex },
        { 'details.deviceCategory': regex },
        { 'details.inspectionDescription': regex },
        { 'details.vendorName': regex },
        { 'details.grnNumber': regex },
        { 'details.workOrderNumber': regex },
        { 'details.productionOrderNumber': regex },
      ],
      });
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

    let taskQuery = Task.find(query).sort({ createdAt: -1 });
    if (req.query.fields === 'summary') {
      taskQuery = taskQuery.select('-iirReport.checks.samples -activityLog');
    }
    if (hasLimit) {
      taskQuery = taskQuery.limit(clampedLimit + 1);
    }
    const rawTasks = await taskQuery.lean();
    const hasMore = hasLimit && rawTasks.length > clampedLimit;
    const tasks = hasMore ? rawTasks.slice(0, clampedLimit) : rawTasks;
    const nextCursor =
      hasMore && tasks.length > 0 ? tasks[tasks.length - 1].createdAt?.toISOString?.() || null : null;

    res.json({
      data: tasks,
      ...(hasLimit ? { nextCursor, hasMore } : {}),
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

    const reqRole = resolveUserRole(req.user?.email, req.user?.role);
    if (reqRole === 'QC Engineer Vendor Line' && category !== 'Vendor-line Inspection') {
      return res.status(403).json({
        error: 'Access denied: QC Engineer Vendor Line can only create Vendor-line Inspection tasks.',
      });
    }
    if (reqRole === 'QC Engineer' && category === 'Vendor-line Inspection') {
      return res.status(403).json({
        error: 'Access denied: QC Engineer can only create Inward Inspection and Device Inspection tasks.',
      });
    }

    const validSubCategories = TASK_SUBCATEGORIES_BY_CATEGORY[category] || [];
    if (validSubCategories.length > 0 && !validSubCategories.includes(subCategory)) {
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
          : details.deviceModel
            ? details.inspectionDescription
              ? `${details.deviceModel} (${details.inspectionDescription})`
              : details.deviceModel
            : '');

    if (!derivedTitle) {
      return res.status(400).json({ error: 'Task title is required.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);

    let parsedDueDate;
    if (dueDate) {
      parsedDueDate = new Date(dueDate);
      if (Number.isNaN(parsedDueDate.getTime())) {
        return res.status(400).json({ error: 'Invalid due date.' });
      }
    }

    const rawCode = (req.body?.taskCode || '').trim().toUpperCase();
    const baseCode = rawCode || `TSK-${Date.now().toString().slice(-5)}`;
    await resolveLockedPartNumberInDetails(details);
    const rawSplits = Array.isArray(req.body?.splitAssignments) ? req.body.splitAssignments : [];

    if (rawSplits.length > 0) {
      if (rawSplits.length < 2) {
        return res.status(400).json({
          error: 'Splitting quantities requires at least 2 inspector allocations.',
        });
      }

      const qtyFieldKey = details.receivedQty
        ? 'receivedQty'
        : details.sampleQty
          ? 'sampleQty'
          : '';
      const totalLotQty = qtyFieldKey ? Number(details[qtyFieldKey]) : 0;
      if (!qtyFieldKey || !Number.isFinite(totalLotQty) || totalLotQty <= 0) {
        return res.status(400).json({
          error: 'Enter a valid lot quantity (> 0) before splitting across QC inspectors.',
        });
      }

      const resolvedSplits = [];
      const seenKeys = new Set();
      let splitSum = 0;

      for (let i = 0; i < rawSplits.length; i += 1) {
        const row = rawSplits[i] || {};
        const splitAssignee = await resolveAssignee(row.assignedTo || '', row.assignedToEmail || '');
        if (!isTaskAssigned(splitAssignee)) {
          return res.status(400).json({
            error: `Select a QC inspector for split row ${i + 1}.`,
          });
        }
        const uniqueKey = splitAssignee.assignedToEmail || splitAssignee.assignedTo.toLowerCase();
        if (seenKeys.has(uniqueKey)) {
          return res.status(400).json({
            error: `Inspector "${splitAssignee.assignedTo}" cannot be selected more than once in a quantity split.`,
          });
        }
        seenKeys.add(uniqueKey);

        const splitQty = Number(row.qty);
        if (!Number.isFinite(splitQty) || splitQty <= 0) {
          return res.status(400).json({
            error: `Enter a valid quantity (> 0) for ${splitAssignee.assignedTo}.`,
          });
        }
        splitSum += splitQty;
        resolvedSplits.push({
          ...splitAssignee,
          qty: splitQty,
        });
      }

      if (Math.abs(splitSum - totalLotQty) > 1e-6) {
        return res.status(400).json({
          error: `Split quantities total (${splitSum}) must equal total quantity (${totalLotQty}).`,
        });
      }

      const createdTasks = [];
      for (let i = 0; i < resolvedSplits.length; i += 1) {
        const entry = resolvedSplits[i];
        const partNum = i + 1;
        let candidateCode = `${baseCode}-${partNum}`;
        const existingCode = await Task.exists({ taskCode: candidateCode });
        if (existingCode) {
          candidateCode = `TSK-${Date.now().toString().slice(-5)}-${partNum}`;
        }

        const entryInspectors = [{ name: entry.assignedTo, email: entry.assignedToEmail }];
        const created = await Task.create({
          taskCode: candidateCode,
          title: derivedTitle,
          category,
          subCategory,
          priority,
          status: 'To Do',
          assignedTo: entry.assignedTo,
          assignedToEmail: entry.assignedToEmail,
          assignedInspectors: entryInspectors,
          assignedBy: actorEmail,
          assignedByName: actorName,
          dueDate: parsedDueDate,
          description,
          details: {
            ...details,
            [qtyFieldKey]: String(entry.qty),
            lotTotalQty: String(totalLotQty),
          },
          splitGroup: {
            batchId: baseCode,
            part: partNum,
            total: resolvedSplits.length,
            totalLotQty,
          },
          createdBy: actorEmail,
          createdByRole: actorRole,
          requiresTaskApproval: shouldRequireTaskApproval({
            creatorRole: actorRole,
            actorEmail,
            assignedToEmail: entry.assignedToEmail,
            assignedInspectors: entryInspectors,
          }),
        });
        createdTasks.push(created);
      }

      await recordMasterReferencesFromDetails({ details, actorEmail });
      publishQmsEvent({ scope: 'tasks', action: 'create_split', actorEmail });
      return res.status(201).json({
        data: createdTasks,
        isSplitBatch: true,
        count: createdTasks.length,
      });
    }

    const { assignedTo, assignedToEmail, assignedInspectors } =
      await resolveTaskAssignmentPayload(
        {
          assignedTo: rawAssignedTo,
          assignedToEmail: rawAssignedToEmail,
          assignedInspectors: req.body?.assignedInspectors,
        },
        { singleAssigneeOnly: category === 'Device Inspection' }
      );

    if (
      SUBCATEGORY_REQUIRED_ASSIGNMENT.has(subCategory) &&
      assignedInspectors.length === 0
    ) {
      return res.status(400).json({
        error: `Select a QC inspector for ${subCategory}.`,
      });
    }

    const hasAssignees = isTaskAssigned({ assignedTo, assignedToEmail, assignedInspectors });

    const created = await Task.create({
      taskCode: baseCode,
      title: derivedTitle,
      category,
      subCategory,
      priority,
      status: 'To Do',
      assignedTo,
      assignedToEmail,
      assignedInspectors,
      assignedBy: hasAssignees ? actorEmail : '',
      assignedByName: hasAssignees ? actorName : '',
      dueDate: parsedDueDate,
      description,
      details,
      createdBy: actorEmail,
      createdByRole: actorRole,
      requiresTaskApproval: shouldRequireTaskApproval({
        creatorRole: actorRole,
        actorEmail,
        assignedToEmail,
        assignedInspectors,
      }),
    });

    await recordMasterReferencesFromDetails({ details, actorEmail });
    publishQmsEvent({ scope: 'tasks', action: 'create', entityId: created._id, actorEmail });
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

    const isTaskApprovalRequest = req.body?.taskApprovalDecision !== undefined;
    const editKeys = [
      'title',
      'subCategory',
      'priority',
      'assignedTo',
      'assignedToEmail',
      'assignedInspectors',
      'description',
      'dueDate',
      'details',
    ];
    const isEditRequest = editKeys.some((key) => req.body?.[key] !== undefined);
    const isOnlyStatusLessTaskApproval =
      isTaskApprovalRequest && !req.body?.status && !isEditRequest;
    const isPreAcceptanceAssignerEdit =
      isEditRequest &&
      !existing.acceptedAt &&
      !String(existing.acceptedBy || '').trim() &&
      isTaskAssigner(existing, req.user) &&
      !req.body?.status;

    if (
      !isOnlyStatusLessTaskApproval &&
      !isPreAcceptanceAssignerEdit &&
      !canUserWorkOnTask(existing, req.user)
    ) {
      return res.status(403).json({
        error: buildTaskAccessDeniedError(existing, 'work on this task'),
      });
    }

    if (isEditRequest && !isTaskAssigner(existing, req.user)) {
      return res.status(403).json({
        error: 'Access denied: only the task assigner can edit task details.',
      });
    }

    if (isEditRequest && (existing.acceptedAt || String(existing.acceptedBy || '').trim())) {
      return res.status(403).json({
        error: 'Access denied: accepted tasks cannot be edited by the assigner.',
      });
    }

    if (req.body?.taskApprovalDecision !== undefined) {
      const decision = String(req.body.taskApprovalDecision || '').trim().toLowerCase();
      if (!userHasApprovalAccess(req.user)) {
        return res.status(403).json({
          error: 'Access denied: your role does not have approval permission.',
        });
      }
      const actorEmail = normalizeEmail(req.user?.email || '');
      const actorName = String(req.user?.name || actorEmail).trim();
      const notes = String(req.body?.taskApprovalNotes || '').trim();
      if (decision === 'approve') {
        existing.requiresTaskApproval = false;
        existing.taskApprovedAt = new Date();
        existing.taskApprovedBy = actorEmail;
        existing.taskApprovedByName = actorName;
        if (notes) existing.taskApprovalNotes = notes;
        if (
          existing.status === 'Review' &&
          !existing.iirNumber &&
          !existing.iirReport?.sampledQty
        ) {
          existing.status = 'Complete';
        }
      } else if (decision === 'return') {
        if (notes) existing.taskApprovalNotes = notes;
        if (existing.status === 'Review') {
          existing.status = 'In Progress';
        }
      }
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
      if (validSubs.length > 0 && !validSubs.includes(nextSub)) {
        return res.status(400).json({
          error: `Sub-category for ${existing.category} must be one of: ${validSubs.join(', ')}.`,
        });
      }
      existing.subCategory = nextSub;
    }
    if (req.body?.priority !== undefined) existing.priority = req.body.priority;
    if (
      req.body?.assignedInspectors !== undefined ||
      req.body?.assignedTo !== undefined ||
      req.body?.assignedToEmail !== undefined
    ) {
      const resolved = await resolveTaskAssignmentPayload(req.body, {
        singleAssigneeOnly: existing.category === 'Device Inspection',
      });
      if (
        SUBCATEGORY_REQUIRED_ASSIGNMENT.has(existing.subCategory) &&
        resolved.assignedInspectors.length === 0
      ) {
        return res.status(400).json({
          error: `Select a QC inspector for ${existing.subCategory}.`,
        });
      }
      existing.assignedTo = resolved.assignedTo;
      existing.assignedToEmail = resolved.assignedToEmail;
      existing.assignedInspectors = resolved.assignedInspectors;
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
      await resolveLockedPartNumberInDetails(details);
      existing.details = {
        ...details,
        ...(existing.details?.lotTotalQty
          ? { lotTotalQty: existing.details.lotTotalQty }
          : {}),
      };
    }

    await existing.save();
    await recordMasterReferencesFromDetails({ details: existing.details, actorEmail });
    const updatedTaskGrn = String(
      existing.details?.grnNumber || existing.details?.poOrGrnNumber || ''
    ).trim();
    if (req.body?.details !== undefined && updatedTaskGrn) {
      await syncSplitBatchGrn({ task: existing, grnNumber: updatedTaskGrn });
    }
    publishQmsEvent({
      scope: 'tasks',
      action: 'update',
      entityId: existing._id,
      actorEmail: normalizeEmail(req.user?.email || ''),
    });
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

    if (existing.status === 'Review' || existing.status === 'Complete') {
      return res.status(400).json({
        error: 'This task has already moved past acceptance.',
      });
    }

    if (String(existing.acceptedBy || '').trim()) {
      if (!isTaskAcceptedByUser(existing, req.user)) {
        return res.status(403).json({
          error: `This task has already been accepted by ${existing.acceptedByName || existing.acceptedBy}. Only that person can complete this inspection.`,
        });
      }
      return res.json({ data: existing });
    }

    if (isTaskAssigned(existing) && !isTaskAssignee(existing, req.user)) {
      return res.status(403).json({
        error: `Only the assigned person (${existing.assignedTo}) can accept this task.`,
      });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);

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
      existing.iirNumber = await generateNextIirNumber(existing.acceptedAt, existing.category);
    }

    if (existing.status === 'To Do') {
      existing.status = 'In Progress';
    }

    await existing.save();
    const updatedTaskGrn = String(
      existing.details?.grnNumber || existing.details?.poOrGrnNumber || ''
    ).trim();
    if (req.body?.details !== undefined && updatedTaskGrn) {
      await syncSplitBatchGrn({ task: existing, grnNumber: updatedTaskGrn });
    }
    publishQmsEvent({
      scope: 'tasks',
      action: 'update',
      entityId: existing._id,
      actorEmail: normalizeEmail(req.user?.email || ''),
    });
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
    publishQmsEvent({
      scope: 'tasks',
      action: 'delete',
      entityId: existing._id,
      actorEmail: normalizeEmail(req.user?.email || ''),
    });
    return res.json({ data: existing, message: `Deleted task ${existing.taskCode}.` });
  } catch (error) {
    return next(error);
  }
}

export async function forceDeleteTasks(req, res, next) {
  try {
    if (req.user?.role !== 'Administration') {
      return res.status(403).json({
        error: 'Access denied: only Administration can force delete multiple tasks.',
      });
    }

    const rawIds = Array.isArray(req.body?.taskIds) ? req.body.taskIds : [];
    const uniqueIds = Array.from(
      new Set(
        rawIds
          .map((id) => String(id || '').trim())
          .filter((id) => mongoose.isValidObjectId(id))
      )
    );

    if (uniqueIds.length === 0) {
      return res.status(400).json({
        error: 'Select at least one valid task to force delete.',
      });
    }

    const matchedTasks = await Task.find({ _id: { $in: uniqueIds } });
    if (!Array.isArray(matchedTasks) || matchedTasks.length === 0) {
      return res.status(404).json({ error: 'No matching tasks found.' });
    }

    const matchedIds = matchedTasks.map((t) => t._id);
    const deletedTaskCodes = matchedTasks.map((t) => t.taskCode).filter(Boolean);

    const ncrDelRes = await Ncr.deleteMany({ taskId: { $in: matchedIds } });
    const deletedNcrCount = Number(ncrDelRes?.deletedCount || 0);

    await Task.deleteMany({ _id: { $in: matchedIds } });

    const actorEmail = normalizeEmail(req.user?.email || '');
    publishQmsEvent({
      scope: 'tasks',
      action: 'force_delete',
      actorEmail,
    });
    if (deletedNcrCount > 0) {
      publishQmsEvent({
        scope: 'ncrs',
        action: 'delete',
        actorEmail,
      });
    }

    return res.json({
      deletedCount: matchedIds.length,
      deletedNcrCount,
      deletedTaskCodes,
      message: `Force deleted ${matchedIds.length} task${matchedIds.length === 1 ? '' : 's'}${
        deletedNcrCount > 0
          ? ` and ${deletedNcrCount} linked NCR/DRN record${deletedNcrCount === 1 ? '' : 's'}`
          : ''
      }.`,
    });
  } catch (error) {
    return next(error);
  }
}

const VALID_IIR_DISPOSITIONS = [
  'Accepted',
  'Accepted with Deviation',
  'Conditionally Approved',
  'Rejected / Hold',
];
function isDimensionalRejectionReason(reason = '') {
  const text = String(reason || '').trim().toLowerCase();
  return text === 'out of dimensional tolerance' || text.includes('dimension');
}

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

    if (req.body?.action === 'close_grn') {
      if (req.user?.role !== 'QC Manager') {
        return res.status(403).json({
          error: 'Access denied: GRN approval and closure can only be performed by a QC Manager.',
        });
      }
      const splitStatus = await getSplitBatchStatus(existing);
      if (!splitStatus.canCloseGrn) {
        return res.status(400).json({
          error: buildSplitGrnBlockerMessage(splitStatus),
        });
      }
      const actorEmail = normalizeEmail(req.user?.email || '');
      const actorName = String(req.user?.name || actorEmail).trim();
      const incomingGrnForClose = normalizeGrnNumber(req.body?.grnNumber || '');
      const batchGrnForClose = normalizeGrnNumber(
        incomingGrnForClose ||
          existing.details?.grnNumber ||
          existing.details?.poOrGrnNumber ||
          (await getSplitBatchGrn(existing)) ||
          ''
      );
      const incomingProdOrderForClose = String(
        req.body?.productionOrderNumber || existing.details?.productionOrderNumber || ''
      ).trim();
      const incomingWorkOrderForClose = String(
        req.body?.workOrderNumber || existing.details?.workOrderNumber || ''
      ).trim();

      if (
        existing.category === 'Inward Inspection' &&
        existing.subCategory !== 'Sub - Assembly QC'
      ) {
        if (!batchGrnForClose) {
          return res.status(400).json({
            error: 'GRN Number is mandatory before approving and closing this GRN.',
          });
        }
        if (incomingGrnForClose && !isValidGrnNumber(incomingGrnForClose)) {
          return res.status(400).json({
            error: 'GRN Number must match format GRN- followed by 1 to 10 digits (e.g. GRN-000472).',
          });
        }
      }

      if (
        existing.category === 'Device Inspection' &&
        !incomingProdOrderForClose &&
        !incomingWorkOrderForClose
      ) {
        return res.status(400).json({
          error: 'Production Order / Work Order No is mandatory before closing this FIR.',
        });
      }
      if (
        existing.subCategory === 'Sub - Assembly QC' &&
        !incomingWorkOrderForClose &&
        !incomingProdOrderForClose
      ) {
        return res.status(400).json({
          error: 'Work Order No is mandatory before closing this Work Order.',
        });
      }

      if (batchGrnForClose || incomingProdOrderForClose || incomingWorkOrderForClose) {
        existing.details = {
          ...(existing.details || {}),
          ...(batchGrnForClose ? { grnNumber: batchGrnForClose } : {}),
          ...(batchGrnForClose &&
          (existing.subCategory === 'Bought - out (Consumables)' ||
            existing.details?.poOrGrnNumber !== undefined)
            ? { poOrGrnNumber: batchGrnForClose }
            : {}),
          ...(incomingProdOrderForClose
            ? { productionOrderNumber: incomingProdOrderForClose }
            : {}),
          ...(incomingWorkOrderForClose
            ? { workOrderNumber: incomingWorkOrderForClose }
            : {}),
        };
        if (typeof existing.markModified === 'function') {
          existing.markModified('details');
        }
      }
      if (!existing.iirNumber) {
        existing.iirNumber = await generateNextIirNumber(
          existing.acceptedAt || new Date(),
          existing.category
        );
      }
      const now = new Date();
      const prevReport = existing.iirReport?.toObject ? existing.iirReport.toObject() : existing.iirReport || {};
      const managerNotes = req.body?.managerReviewNotes
        ? String(req.body.managerReviewNotes).trim()
        : '';
      existing.status = 'Complete';
      existing.iirReport = {
        ...prevReport,
        grnClosed: true,
        grnClosedAt: now,
        reviewedAt: prevReport.reviewedAt || now,
        reviewedBy: prevReport.reviewedBy || actorEmail,
        reviewedByName: prevReport.reviewedByName || actorName,
        completedAt: prevReport.completedAt || now,
        completedBy: prevReport.completedBy || actorEmail,
        completedByName: prevReport.completedByName || actorName,
        ...(managerNotes ? { managerReviewNotes: managerNotes } : {}),
        updatedAt: now,
      };
      await existing.save();
      await recordMasterReferencesFromDetails({ details: existing.details, actorEmail });
      if (batchGrnForClose) {
        await syncSplitBatchGrn({ task: existing, grnNumber: batchGrnForClose });
      }
      await closeBatchGrnRecords({
        taskIds: splitStatus.siblingIds,
        actorEmail,
        actorName,
        closedAt: now,
        managerNotes,
      });
      publishQmsEvent({ scope: 'tasks', action: 'close_grn', entityId: existing._id, actorEmail });
      publishQmsEvent({ scope: 'ncrs', action: 'close_grn', entityId: existing._id, actorEmail });
      return res.json({ data: existing });
    }

    if (req.body?.action === 'update_master_data') {
      const canEditMaster =
        userHasApprovalAccess(req.user) ||
        ['QC Engineer', 'QC Engineer Vendor Line'].includes(req.user?.role);
      if (!canEditMaster) {
        return res.status(403).json({
          error:
            'Access denied: only QC Manager, Administration, or QC Engineer can edit IIR/FIR/VIR master data.',
        });
      }

      const actorEmail = normalizeEmail(req.user?.email || '');
      const prevDetails =
        existing.details && typeof existing.details === 'object' ? { ...existing.details } : {};

      const hasPartName = req.body?.partName !== undefined;
      const hasPartNumber = req.body?.partNumber !== undefined;
      const hasDrawingNumber = req.body?.drawingNumber !== undefined;
      const hasRevNumber = req.body?.revNumber !== undefined;
      const hasMpnNumber = req.body?.mpnNumber !== undefined;
      const hasVendorName = req.body?.vendorName !== undefined;
      const hasGrnNumber = req.body?.grnNumber !== undefined;
      const hasWorkOrder = req.body?.workOrderNumber !== undefined;
      const hasProdOrder = req.body?.productionOrderNumber !== undefined;
      const hasQty = req.body?.receivedQty !== undefined;
      const hasDeviceCategory = req.body?.deviceCategory !== undefined;
      const hasLineContact = req.body?.lineContact !== undefined;

      const nextPartName = hasPartName ? String(req.body.partName ?? '').trim() : '';
      const nextPartNumber = hasPartNumber ? String(req.body.partNumber ?? '').trim() : '';
      const nextDrawingNumber = hasDrawingNumber
        ? String(req.body.drawingNumber ?? '').trim()
        : '';
      const nextRevNumber = hasRevNumber ? String(req.body.revNumber ?? '').trim() : '';
      const nextMpnNumber = hasMpnNumber ? String(req.body.mpnNumber ?? '').trim() : '';
      const nextVendorName = hasVendorName ? String(req.body.vendorName ?? '').trim() : '';
      const nextGrnNumber = hasGrnNumber ? normalizeGrnNumber(req.body.grnNumber ?? '') : '';
      if (hasGrnNumber && nextGrnNumber && !isValidGrnNumber(nextGrnNumber)) {
        return res.status(400).json({
          error: 'GRN Number must match format GRN- followed by 1 to 10 digits (e.g. GRN-000472).',
        });
      }
      const nextWorkOrder = hasWorkOrder ? String(req.body.workOrderNumber ?? '').trim() : '';
      const nextProdOrder = hasProdOrder ? String(req.body.productionOrderNumber ?? '').trim() : '';
      const nextLineContact = hasLineContact ? String(req.body.lineContact ?? '').trim() : '';
      const nextDeviceCategory =
        hasDeviceCategory && ['New', 'Refurbished'].includes(String(req.body.deviceCategory).trim())
          ? String(req.body.deviceCategory).trim()
          : '';

      let parsedQty = null;
      if (hasQty && String(req.body.receivedQty ?? '').trim() !== '') {
        const num = Number(req.body.receivedQty);
        if (!Number.isFinite(num) || num < 0) {
          return res.status(400).json({ error: 'Quantity must be a valid non-negative number.' });
        }
        parsedQty = num;
      }

      const nextDetails = { ...prevDetails };
      if (hasPartName) {
        if (existing.category === 'Device Inspection') {
          nextDetails.deviceModel = nextPartName;
          if (prevDetails.partName !== undefined) nextDetails.partName = nextPartName;
        } else if (prevDetails.assemblyName && !prevDetails.partName) {
          nextDetails.assemblyName = nextPartName;
        } else {
          nextDetails.partName = nextPartName;
        }
      }
      if (hasPartNumber) {
        if (existing.category === 'Device Inspection') {
          nextDetails.serialNumber = nextPartNumber;
          if (prevDetails.partNumber !== undefined) nextDetails.partNumber = nextPartNumber;
        } else {
          nextDetails.partNumber = nextPartNumber;
        }
      }
      if (hasDrawingNumber) {
        nextDetails.drawingNumber = nextDrawingNumber;
      }
      if (hasRevNumber) {
        nextDetails.revNumber = nextRevNumber;
      }
      if (hasMpnNumber) {
        nextDetails.mpnNumber = nextMpnNumber;
      }
      if (hasVendorName) {
        if (prevDetails.supplierName && !prevDetails.vendorName) {
          nextDetails.supplierName = nextVendorName;
        } else {
          nextDetails.vendorName = nextVendorName;
        }
      }
      if (hasGrnNumber) {
        nextDetails.grnNumber = nextGrnNumber;
        if (
          existing.subCategory === 'Bought - out (Consumables)' ||
          prevDetails.poOrGrnNumber !== undefined
        ) {
          nextDetails.poOrGrnNumber = nextGrnNumber;
        }
      }
      if (hasWorkOrder) {
        nextDetails.workOrderNumber = nextWorkOrder;
      }
      if (hasProdOrder) {
        nextDetails.productionOrderNumber = nextProdOrder;
      }
      if (hasDeviceCategory && nextDeviceCategory) {
        nextDetails.deviceCategory = nextDeviceCategory;
      }
      if (hasLineContact) {
        nextDetails.lineContact = nextLineContact;
      }
      if (parsedQty !== null) {
        nextDetails.receivedQty = parsedQty;
        if (prevDetails.sampleQty !== undefined) {
          nextDetails.sampleQty = parsedQty;
        }
      }

      existing.details = nextDetails;
      if (typeof existing.markModified === 'function') {
        existing.markModified('details');
      }

      if (existing.category === 'Inward Inspection') {
        const finalName = nextPartName || nextDetails.partName || nextDetails.assemblyName || '';
        const finalNum = hasPartNumber ? nextPartNumber : nextDetails.partNumber || '';
        if (finalName) {
          existing.title = finalNum ? `${finalName} (${finalNum})` : finalName;
        }
      } else if (existing.category === 'Device Inspection' && nextPartName) {
        existing.title = nextPartName;
      }

      if (parsedQty !== null && existing.iirReport && typeof existing.iirReport === 'object') {
        existing.iirReport.receivedQty = parsedQty;
        existing.iirReport.updatedAt = new Date();
      }

      await existing.save();
      await recordMasterReferencesFromDetails({ details: existing.details, actorEmail });

      if (hasGrnNumber && nextGrnNumber) {
        await syncSplitBatchGrn({ task: existing, grnNumber: nextGrnNumber });
      }

      const ncrUpdate = {};
      if (hasPartName) ncrUpdate.partName = nextPartName;
      if (hasPartNumber) ncrUpdate.partNumber = nextPartNumber;
      if (hasVendorName) ncrUpdate.vendorName = nextVendorName;
      if (hasGrnNumber) ncrUpdate.grnNumber = nextGrnNumber;
      if (hasWorkOrder && existing.subCategory === 'Sub - Assembly QC') {
        ncrUpdate.grnNumber = nextWorkOrder;
      }
      if (parsedQty !== null) ncrUpdate.receivedQty = parsedQty;
      if (hasPartName || hasPartNumber) {
        const finalNcrName = nextPartName || nextDetails.partName || nextDetails.assemblyName || '';
        const finalNcrNum = hasPartNumber ? nextPartNumber : nextDetails.partNumber || '';
        if (finalNcrName) {
          ncrUpdate.title = finalNcrNum
            ? `NCR — ${finalNcrName} (${finalNcrNum})`
            : `NCR — ${finalNcrName}`;
        }
      }
      if (Object.keys(ncrUpdate).length > 0) {
        await Ncr.updateMany({ taskId: existing._id }, { $set: ncrUpdate });
      }

      publishQmsEvent({
        scope: 'tasks',
        action: 'update_master_data',
        entityId: existing._id,
        actorEmail,
      });
      publishQmsEvent({ scope: 'ncrs', action: 'update_details', entityId: existing._id, actorEmail });
      return res.json({ data: existing });
    }

    const docCode = getInspectionRefPrefix(existing.category);
    if (!canUserWorkOnTask(existing, req.user)) {
      const actionLabel =
        existing.status === 'Review'
          ? `approve or return this completed ${docCode}`
          : 'work on or complete this inspection';
      return res.status(403).json({
        error: buildTaskAccessDeniedError(existing, actionLabel),
      });
    }

    if (existing.status === 'Complete') {
      return res.status(400).json({ error: `This ${docCode} has already been completed.` });
    }

    const action = ['draft', 'review', 'complete', 'return'].includes(req.body?.action)
      ? req.body.action
      : 'review';
    const canApproveIir = canApproveSubmittedIir(existing, req.user);
    const targetAction = action === 'complete' && !canApproveIir ? 'review' : action;

    if ((targetAction === 'complete' || targetAction === 'return') && !canApproveIir) {
      return res.status(403).json({
        error: buildTaskAccessDeniedError(
          { ...existing.toObject?.(), status: 'Review', ...existing },
          `approve or return submitted ${docCode}s`
        ),
      });
    }

    if (
      existing.status === 'Review' &&
      targetAction !== 'complete' &&
      targetAction !== 'return'
    ) {
      return res.status(403).json({
        error:
          `${docCode} inspection data is locked while in Review. Return it to the assignee for edits, or Approve/Return.`,
      });
    }

    const lockedReviewReport =
      existing.status === 'Review'
        ? existing.iirReport?.toObject
          ? existing.iirReport.toObject()
          : existing.iirReport || {}
        : null;
    const sourceReport = lockedReviewReport || req.body || {};

    const inspectionDate = String(
      sourceReport.inspectionDate || new Date().toISOString().slice(0, 10)
    ).trim();
    const rawSampledInput = sourceReport.sampledQty;
    const rawAcceptedInput = sourceReport.acceptedQty;
    const sampledQty =
      rawSampledInput === '' || rawSampledInput === undefined || rawSampledInput === null
        ? 0
        : Number(rawSampledInput);
    const acceptedQty =
      rawAcceptedInput === '' || rawAcceptedInput === undefined || rawAcceptedInput === null
        ? 0
        : Number(rawAcceptedInput);
    const isDeviceFir = existing.category === 'Device Inspection';
    const rawDisposition = isDeviceFir
      ? 'Accepted'
      : String(sourceReport.disposition ?? '').trim();
    if (
      !isDeviceFir &&
      (targetAction === 'review' || targetAction === 'complete') &&
      !VALID_IIR_DISPOSITIONS.includes(rawDisposition)
    ) {
      return res.status(400).json({ error: 'Select a valid Disposition manually before submitting.' });
    }
    const disposition = isDeviceFir
      ? 'Accepted'
      : VALID_IIR_DISPOSITIONS.includes(rawDisposition)
        ? rawDisposition
        : '';
    const ncrNumber = String(sourceReport.ncrNumber || '').trim();
    const remarks = String(sourceReport.remarks || '').trim();
    const managerReviewNotes = String(req.body?.managerReviewNotes || '').trim();
    const incomingGrnNumber = normalizeGrnNumber(req.body?.grnNumber ?? '');
    const existingGrnNumber = normalizeGrnNumber(
      existing.details?.grnNumber || existing.details?.poOrGrnNumber || ''
    );
    const inheritedBatchGrn =
      !incomingGrnNumber && !existingGrnNumber ? await getSplitBatchGrn(existing) : '';
    const resolvedGrnNumber = incomingGrnNumber || existingGrnNumber || inheritedBatchGrn;
    if (
      targetAction !== 'draft' &&
      targetAction !== 'return' &&
      existing.category === 'Inward Inspection' &&
      existing.subCategory !== 'Sub - Assembly QC' &&
      resolvedGrnNumber &&
      !isValidGrnNumber(resolvedGrnNumber)
    ) {
      return res.status(400).json({
        error: 'GRN Number must match format GRN- followed by 1 to 10 digits (e.g. GRN-000472).',
      });
    }
    const incomingWorkOrderNumber = String(req.body?.workOrderNumber ?? '').trim();
    const resolvedWorkOrderNumber =
      incomingWorkOrderNumber || String(existing.details?.workOrderNumber || '').trim();
    const incomingProdOrderNumber = String(req.body?.productionOrderNumber ?? '').trim();
    const resolvedProdOrderNumber =
      incomingProdOrderNumber || String(existing.details?.productionOrderNumber || '').trim();

    if (
      targetAction === 'complete' &&
      existing.category === 'Inward Inspection' &&
      existing.subCategory !== 'Sub - Assembly QC' &&
      !resolvedGrnNumber
    ) {
      return res.status(400).json({
        error: 'GRN Number is mandatory before approving this IIR.',
      });
    }
    if (
      targetAction === 'complete' &&
      existing.category === 'Device Inspection' &&
      !resolvedProdOrderNumber &&
      !resolvedWorkOrderNumber
    ) {
      return res.status(400).json({
        error: 'Production Order / Work Order No is mandatory before approving this FIR.',
      });
    }
    if (
      targetAction === 'complete' &&
      existing.subCategory === 'Sub - Assembly QC' &&
      !resolvedWorkOrderNumber &&
      !resolvedProdOrderNumber
    ) {
      return res.status(400).json({
        error: 'Production Order / Work Order No is mandatory before approving this Work Order inspection.',
      });
    }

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

    const rawRejections = isDeviceFir
      ? []
      : Array.isArray(sourceReport.rejections)
        ? sourceReport.rejections
        : [];
    const rejections = [];
    for (let i = 0; i < rawRejections.length; i += 1) {
      const item = rawRejections[i] || {};
      const rawQty = String(item?.qty ?? '').trim();
      const qtyNum = rawQty === '' ? 0 : Number(rawQty);
      const reason = String(item?.reason || '').trim();
      const observedMeasurement = String(item?.observedMeasurement || '').trim();
      if (!Number.isFinite(qtyNum) || qtyNum < 0) {
        return res.status(400).json({
          error: `Rejection row ${i + 1} quantity must be a valid non-negative number.`,
        });
      }
      if (qtyNum > 0 || reason || observedMeasurement) {
        rejections.push({
          qty: qtyNum,
          reason,
          observedMeasurement: isDimensionalRejectionReason(reason) ? observedMeasurement : '',
        });
      }
    }

    const rejectionBreakdownTotal = rejections.reduce((sum, item) => sum + item.qty, 0);

    const rawSampleCount = Number(sourceReport.sampleCount ?? 1);
    const sampleCount = Number.isFinite(rawSampleCount)
      ? Math.max(1, Math.min(20, Math.floor(rawSampleCount)))
      : 1;

    const actorEmailForParts = normalizeEmail(req.user?.email || '');
    const actorNameForParts = String(req.user?.name || actorEmailForParts).trim();
    const isVendorVir = existing.category === 'Vendor-line Inspection';
    const rawVirParts =
      isVendorVir && Array.isArray(sourceReport.virParts) ? sourceReport.virParts : [];
    const virParts = rawVirParts
      .map((p, idx) => {
        const pReceived = Math.max(0, Number(p?.receivedQty || 0) || 0);
        const pSampled = Math.max(0, Number(p?.sampledQty || 0) || 0);
        const pAccepted = Math.max(0, Number(p?.acceptedQty || 0) || 0);
        const pRejected = pReceived > 0 ? Math.max(0, pReceived - pAccepted) : Math.max(0, pSampled - pAccepted);
        const pDisp = VALID_IIR_DISPOSITIONS.includes(p?.disposition) ? p.disposition : '';
        const isDispatched = Boolean(p?.approvedForDispatch);
        const isReturnedToVendor = !isDispatched && Boolean(p?.returnedToVendor);
        return {
          partKey: String(p?.partKey || `part-${idx + 1}`).trim(),
          partName: String(p?.partName || '').trim(),
          deviceName: String(p?.deviceName || '').trim(),
          poNumber: String(p?.poNumber || '').trim(),
          receivedQty: pReceived,
          drawingNumber: String(p?.drawingNumber || '').trim(),
          revNumber: String(p?.revNumber || '').trim(),
          sampledQty: pSampled,
          acceptedQty: pAccepted,
          rejectedQty: pRejected,
          disposition: pDisp,
          rejectionReason: String(p?.rejectionReason || '').trim(),
          approvedForDispatch: isDispatched,
          dispatchedAt: isDispatched ? p?.dispatchedAt || new Date() : null,
          dispatchedBy: isDispatched ? p?.dispatchedBy || actorEmailForParts : '',
          dispatchedByName: isDispatched ? p?.dispatchedByName || actorNameForParts : '',
          returnedToVendor: isReturnedToVendor,
          returnedToVendorAt: isReturnedToVendor ? p?.returnedToVendorAt || new Date() : null,
          returnedToVendorBy: isReturnedToVendor
            ? p?.returnedToVendorBy || actorEmailForParts
            : '',
          returnedToVendorByName: isReturnedToVendor
            ? p?.returnedToVendorByName || actorNameForParts
            : '',
          dispatchApproved: isDispatched ? Boolean(p?.dispatchApproved) : false,
          dispatchUpdatedAt: isDispatched && p?.dispatchApproved ? p?.dispatchUpdatedAt || null : null,
          dispatchUpdatedBy: isDispatched && p?.dispatchApproved ? String(p?.dispatchUpdatedBy || '').trim() : '',
          dispatchUpdatedByName:
            isDispatched && p?.dispatchApproved ? String(p?.dispatchUpdatedByName || '').trim() : '',
          dispatchNotes: isDispatched ? String(p?.dispatchNotes || '').trim() : '',
        };
      })
      .filter(
        (p) =>
          p.partName ||
          p.deviceName ||
          p.poNumber ||
          p.drawingNumber ||
          p.revNumber ||
          p.receivedQty > 0 ||
          targetAction === 'draft'
      );
    const virPartMap = new Map(virParts.map((p) => [p.partKey, p]));

    const rawChecks = Array.isArray(sourceReport.checks) ? sourceReport.checks : [];
    if (isDeviceFir && rawChecks.length > 100) {
      return res.status(400).json({
        error: 'Maximum 100 devices allowed per Device Inspection report.',
      });
    }
    if (isDeviceFir) {
      const passedRowByPid = new Map();
      for (let i = 0; i < rawChecks.length; i += 1) {
        const rawPid = String(
          rawChecks[i]?.productId ?? rawChecks[i]?.parameter ?? ''
        );
        const rowTag = String(i + 1).padStart(2, '0');
        if (rawPid && /\s/.test(rawPid)) {
          return res.status(400).json({
            error: `Product ID on device row ${rowTag} ("${rawPid.trim() || rawPid}") cannot contain spaces.`,
          });
        }
        const trimmedPid = rawPid.trim();
        if (!trimmedPid) continue;
        const pidKey = trimmedPid.toLowerCase();
        if (passedRowByPid.has(pidKey)) {
          const passedTag = String(passedRowByPid.get(pidKey) + 1).padStart(2, '0');
          return res.status(400).json({
            error: `Product ID "${trimmedPid}" already Passed on device row ${passedTag} and cannot be repeated on device row ${rowTag}.`,
          });
        }
        if (rawChecks[i]?.result === 'Pass') {
          passedRowByPid.set(pidKey, i);
        }
      }
    }
    const mappedChecks = rawChecks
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
        const rawTested = Number(item?.testedQty ?? 0);
        const rawPassed = Number(item?.passedQty ?? 0);
        const rawRejected = Number(item?.rejectedQty ?? 0);
        const testedQty = Number.isFinite(rawTested) && rawTested >= 0 ? rawTested : 0;
        const passedQty = Number.isFinite(rawPassed) && rawPassed >= 0 ? rawPassed : 0;
        const rejectedQty = Number.isFinite(rawRejected) && rawRejected >= 0 ? rawRejected : 0;
        const rawPid = String(
          item?.productId || (isDeviceFir ? item?.parameter : '') || ''
        ).trim();
        const productId = isDeviceFir ? rawPid.toUpperCase() : rawPid;
        const reason = String(item?.reason || '').trim();
        const cleanResult = VALID_CHECK_RESULTS.includes(item?.result) ? item.result : '';
        const observedSummary = isDeviceFir
          ? [cleanResult, reason].filter(Boolean).join(' - ')
          : rawSamples.filter(Boolean).join(', ') || String(item?.observed || '').trim();
        const partKey = isVendorVir ? String(item?.partKey || '').trim() : '';
        const matchedPart = partKey ? virPartMap.get(partKey) : null;
        const partName = isVendorVir
          ? String(matchedPart?.partName ?? item?.partName ?? '').trim()
          : '';
        const deviceName = isVendorVir
          ? String(matchedPart?.deviceName ?? item?.deviceName ?? '').trim()
          : '';
        return {
          partKey,
          partName,
          deviceName,
          parameter: isDeviceFir ? productId : String(item?.parameter || '').trim(),
          productId,
          reason,
          specification: String(item?.specification || '').trim(),
          tolerancePlus: String(item?.tolerancePlus || '').trim(),
          toleranceMinus: String(item?.toleranceMinus || '').trim(),
          instrument: String(item?.instrument || '').trim(),
          uom: String(item?.uom || '').trim(),
          sampleCount: rowSampleCount,
          samples: rawSamples,
          testedQty,
          passedQty,
          rejectedQty,
          observed: observedSummary,
          result: cleanResult,
          remarks: String(item?.remarks || '').trim(),
        };
      });
    const checks =
      isDeviceFir && targetAction === 'draft'
        ? mappedChecks.slice(0, 100)
        : mappedChecks.filter(
            (item) =>
              item.parameter ||
              item.productId ||
              item.reason ||
              item.specification ||
              item.tolerancePlus ||
              item.toleranceMinus ||
              item.instrument ||
              item.uom ||
              item.testedQty > 0 ||
              item.passedQty > 0 ||
              item.rejectedQty > 0 ||
              item.remarks ||
              (isDeviceFir && Boolean(item.result)) ||
              item.observed ||
              item.samples.some(Boolean)
          );

    if (targetAction === 'review' || targetAction === 'complete') {
      const inspectedQtyLabel = isDeviceFir ? 'Inspected Quantity' : 'Sampled Qty';
      const passedQtyLabel = isDeviceFir ? 'Passed Quantity' : 'Accepted Qty';
      if (
        rawSampledInput === '' ||
        rawSampledInput === undefined ||
        rawSampledInput === null ||
        sampledQty <= 0
      ) {
        return res
          .status(400)
          .json({ error: `Enter ${inspectedQtyLabel} manually (> 0) before submitting ${docCode}.` });
      }
      if (!hasAcceptedEntry) {
        return res
          .status(400)
          .json({ error: `Enter ${passedQtyLabel} manually before submitting ${docCode}.` });
      }
      if (hasReceivedLot && sampledQty > rawReceived) {
        return res.status(400).json({
          error: `${inspectedQtyLabel} (${sampledQty}) cannot exceed Received Qty (${rawReceived}).`,
        });
      }
      if (hasReceivedLot && effectiveAcceptedQty > rawReceived) {
        return res.status(400).json({
          error: `${passedQtyLabel} (${effectiveAcceptedQty}) cannot exceed Received Qty (${rawReceived}).`,
        });
      }
      if (!hasReceivedLot && effectiveAcceptedQty > sampledQty) {
        return res.status(400).json({
          error: `${passedQtyLabel} (${effectiveAcceptedQty}) cannot exceed ${inspectedQtyLabel} (${sampledQty}).`,
        });
      }
      if (!isDeviceFir) {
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
          if (
            rejRow.qty > 0 &&
            isDimensionalRejectionReason(rejRow.reason) &&
            !rejRow.observedMeasurement
          ) {
            return res.status(400).json({
              error: `Enter Observed Measurement for dimensional rejection on row ${i + 1} ("${rejRow.reason}").`,
            });
          }
        }
        const prevCondApprovedQty = Number(existing.iirReport?.conditionallyApprovedQty || 0);
        const prevRejectedToDrnQty = Number(existing.iirReport?.rejectedToDrnQty || 0);
        const hasPriorPostNcr =
          prevCondApprovedQty > 0 ||
          prevRejectedToDrnQty > 0 ||
          Boolean(existing.iirReport?.postNcrDisposition) ||
          (Array.isArray(existing.iirReport?.postNcrActions) &&
            existing.iirReport.postNcrActions.length > 0);
        const expectedRejectionTotal =
          hasPriorPostNcr && targetAction === 'complete'
            ? Number(
                existing.iirReport?.inspectorRejectedQty ??
                  effectiveRejectedQty + prevCondApprovedQty
              )
            : effectiveRejectedQty;

        if (expectedRejectionTotal > 0) {
          if (rejections.length === 0) {
            return res.status(400).json({
              error: `Enter the reason(s) for the ${expectedRejectionTotal} rejected quantity in the Summary before submitting.`,
            });
          }
          if (rejectionBreakdownTotal !== expectedRejectionTotal) {
            return res.status(400).json({
              error: `Rejection breakdown total (${rejectionBreakdownTotal}) must equal Rejected Qty (${expectedRejectionTotal}).`,
            });
          }
        }
      }
      const isMechanical = existing.subCategory === 'Mechanical components Inward';
      const isCheckpointsMode = CHECKPOINT_SUBCATEGORIES.includes(existing.subCategory);

      if (isDeviceFir) {
        if (checks.length === 0) {
          return res.status(400).json({
            error:
              'Enter No. of Devices Inspected and fill each device row (Product ID, Result, Reason if Fail).',
          });
        }
        for (let i = 0; i < checks.length; i += 1) {
          const dev = checks[i];
          const rowTag = String(i + 1).padStart(2, '0');
          if (!dev.productId) {
            return res.status(400).json({
              error: `Enter Product ID for inspected device row ${rowTag}.`,
            });
          }
          if (!VALID_CHECK_RESULTS.includes(dev.result)) {
            return res.status(400).json({
              error: `Select Result manually (Pass, Fail, or N/A) for Product ID "${dev.productId}".`,
            });
          }
          if (dev.result === 'Fail' && !dev.reason) {
            return res.status(400).json({
              error: `Enter Failure Reason for failed Product ID "${dev.productId}".`,
            });
          }
        }
      } else if (isCheckpointsMode) {
        if (checks.length === 0) {
          return res.status(400).json({
            error: 'Add at least one check point with Tested QTY, Result, and Passed/Rejected QTY.',
          });
        }
        const invalidCheckpoint = checks.find((c) => {
          if (!c.parameter) return true;
          if (!VALID_CHECK_RESULTS.includes(c.result)) return true;
          if (c.result === 'N/A') return false;
          if (!Number.isFinite(c.testedQty) || c.testedQty <= 0) return true;
          if (hasReceivedLot && c.testedQty > rawReceived) return true;
          return c.passedQty < 0 || c.rejectedQty < 0 || c.passedQty + c.rejectedQty !== c.testedQty;
        });
        if (invalidCheckpoint) {
          return res.status(400).json({
            error:
              !VALID_CHECK_RESULTS.includes(invalidCheckpoint.result)
                ? `Select Result manually (Pass, Fail, or N/A) for "${invalidCheckpoint.parameter || 'check point'}".`
                : hasReceivedLot && invalidCheckpoint.testedQty > rawReceived
                  ? `Tested QTY (${invalidCheckpoint.testedQty}) cannot exceed Received Qty (${rawReceived}) on "${invalidCheckpoint.parameter || 'check point'}".`
                  : 'For each check point, enter Check point name, Tested QTY (> 0), Result, and ensure Passed QTY + Rejected QTY equals Tested QTY.',
          });
        }
      } else {
        if (checks.length === 0) {
          return res.status(400).json({
            error: isVendorVir
              ? 'Add at least one Part (Part Name, Device Name) and Parameter with sample measurements before submitting VIR.'
              : 'Add at least one inspection parameter with sample measurements before submitting IIR.',
          });
        }
        if (isVendorVir) {
          for (let pIdx = 0; pIdx < virParts.length; pIdx += 1) {
            const part = virParts[pIdx];
            const tag = part.partName || `Part #${String(pIdx + 1).padStart(2, '0')}`;
            if (!part.partName || !part.deviceName) {
              return res.status(400).json({
                error: `Enter Part Name and Device Name for ${tag}.`,
              });
            }
            if (!part.poNumber) {
              return res.status(400).json({
                error: `Enter PO Number for "${tag}".`,
              });
            }
            if (!Number.isFinite(part.receivedQty) || part.receivedQty <= 0) {
              return res.status(400).json({
                error: `Enter Received Qty (> 0) for "${tag}".`,
              });
            }
            if (!part.drawingNumber) {
              return res.status(400).json({
                error: `Enter Drawing Number for "${tag}".`,
              });
            }
            if (!part.revNumber) {
              return res.status(400).json({
                error: `Enter Rev Number for "${tag}".`,
              });
            }
            if (!Number.isFinite(part.sampledQty) || part.sampledQty <= 0) {
              return res.status(400).json({
                error: `Enter Sampled Qty (> 0) in Partwise Summary for "${tag}".`,
              });
            }
            if (part.sampledQty > part.receivedQty) {
              return res.status(400).json({
                error: `Sampled Qty (${part.sampledQty}) cannot exceed Received Qty (${part.receivedQty}) for "${tag}".`,
              });
            }
            if (part.acceptedQty < 0 || part.acceptedQty > part.receivedQty) {
              return res.status(400).json({
                error: `Accepted Qty (${part.acceptedQty}) cannot exceed Received Qty (${part.receivedQty}) for "${tag}".`,
              });
            }
            if (!part.disposition) {
              return res.status(400).json({
                error: `Select Disposition in Partwise Summary for "${tag}".`,
              });
            }
            if (part.rejectedQty > 0 && !part.rejectionReason) {
              return res.status(400).json({
                error: `Enter Rejection Reason for the ${part.rejectedQty} rejected quantity on "${tag}".`,
              });
            }
            if (!part.approvedForDispatch && !part.returnedToVendor) {
              return res.status(400).json({
                error: `Move "${tag}" to Approved for Dispatch or mark as Returned to Vendor before submitting VIR.`,
              });
            }
          }
          const missingPartMeta = checks.find((c) => !c.partName || !c.deviceName);
          if (missingPartMeta) {
            return res.status(400).json({
              error: `Enter Part Name and Device Name for ${
                missingPartMeta.parameter || 'every Vendor-line Inspection parameter'
              }.`,
            });
          }
        }
        const invalidCheck = checks.find((c) => {
          const expectedCount = c.sampleCount || sampleCount;
          const allSamplesFilled =
            c.samples.length >= expectedCount &&
            c.samples.slice(0, expectedCount).every((val) => val.length > 0);
          if (isMechanical) {
            return !c.parameter || !c.specification || !c.instrument || !c.uom || !allSamplesFilled;
          }
          if (isVendorVir) {
            return !c.parameter || !c.instrument || !c.uom || !c.remarks || !allSamplesFilled;
          }
          return !c.parameter || !allSamplesFilled;
        });
        if (invalidCheck) {
          const expectedCount = invalidCheck.sampleCount || sampleCount;
          return res.status(400).json({
            error: isMechanical
              ? `For Mechanical IIR, fill Parameter, Required Specification, Instrument, UOM, and all ${expectedCount} sample reading(s).`
              : isVendorVir
                ? `For Vendor-line Inspection, fill Check Parameter, Instrument, UOM, Remarks, and all ${expectedCount} sample reading(s).`
                : `Fill Parameter name and all ${expectedCount} sample reading(s) for every parameter row.`,
          });
        }
      }
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);

    if (isTaskAssignee(existing, req.user) && !existing.acceptedAt) {
      existing.acceptedAt = new Date();
      existing.acceptedBy = actorEmail;
      existing.acceptedByName = actorName;
    }

    if (!existing.iirNumber) {
      existing.iirNumber = await generateNextIirNumber(
        existing.acceptedAt || new Date(),
        existing.category
      );
    }

    if (
      (resolvedGrnNumber ||
        (existing.subCategory === 'Sub - Assembly QC' && req.body?.workOrderNumber !== undefined) ||
        (existing.category === 'Device Inspection' &&
          req.body?.productionOrderNumber !== undefined)) &&
      targetAction !== 'return'
    ) {
      existing.details = {
        ...(existing.details || {}),
        ...(resolvedGrnNumber ? { grnNumber: resolvedGrnNumber } : {}),
        ...(resolvedGrnNumber &&
        (existing.subCategory === 'Bought - out (Consumables)' ||
          existing.details?.poOrGrnNumber !== undefined)
          ? { poOrGrnNumber: resolvedGrnNumber }
          : {}),
        ...(existing.subCategory === 'Sub - Assembly QC' && req.body?.workOrderNumber !== undefined
          ? { workOrderNumber: resolvedWorkOrderNumber }
          : {}),
        ...(existing.category === 'Device Inspection' &&
        req.body?.productionOrderNumber !== undefined
          ? { productionOrderNumber: resolvedProdOrderNumber }
          : {}),
      };
      if (typeof existing.markModified === 'function') {
        existing.markModified('details');
      }
    }

    const prevReport = existing.iirReport || {};
    const prevHasPostNcr =
      Number(prevReport.conditionallyApprovedQty || 0) > 0 ||
      Number(prevReport.rejectedToDrnQty || 0) > 0 ||
      Boolean(prevReport.postNcrDisposition) ||
      (Array.isArray(prevReport.postNcrActions) && prevReport.postNcrActions.length > 0);
    const preserveConditionalOnComplete = targetAction === 'complete' && prevHasPostNcr;

    const isNcrEligibleInspection = existing.category === 'Inward Inspection';
    let createdNcr = null;
    let deletedNcrCount = 0;
    let resolvedNcrNumber =
      !isNcrEligibleInspection || targetAction === 'return'
        ? ''
        : ncrNumber || existing.iirReport?.ncrNumber || '';
    let resolvedNcrId =
      !isNcrEligibleInspection || targetAction === 'return'
        ? null
        : existing.iirReport?.ncrId || null;

    if (targetAction === 'return') {
      const ncrDelRes = await Ncr.deleteMany({ taskId: existing._id });
      deletedNcrCount = Number(ncrDelRes?.deletedCount || 0);
    } else if (
      isNcrEligibleInspection &&
      !preserveConditionalOnComplete &&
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
      if (createdNcr) {
        resolvedNcrNumber = createdNcr.ncrNumber;
        resolvedNcrId = createdNcr._id;
      }
    }

    existing.iirReport = {
      inspectionDate,
      sampleCount,
      receivedQty,
      sampledQty,
      acceptedQty: preserveConditionalOnComplete
        ? Number(prevReport.acceptedQty ?? effectiveAcceptedQty)
        : effectiveAcceptedQty,
      rejectedQty: preserveConditionalOnComplete
        ? Number(prevReport.rejectedQty ?? effectiveRejectedQty)
        : effectiveRejectedQty,
      inspectorAcceptedQty:
        targetAction === 'return'
          ? null
          : prevReport.inspectorAcceptedQty ?? null,
      inspectorRejectedQty:
        targetAction === 'return'
          ? null
          : prevReport.inspectorRejectedQty ?? null,
      inspectorDisposition: isDeviceFir
        ? 'Accepted'
        : targetAction === 'return'
          ? ''
          : preserveConditionalOnComplete
            ? prevReport.inspectorDisposition || prevReport.disposition || disposition
            : disposition,
      conditionallyApprovedQty:
        targetAction === 'return'
          ? 0
          : Number(prevReport.conditionallyApprovedQty || 0),
      rejectedToDrnQty:
        targetAction === 'return'
          ? 0
          : Number(prevReport.rejectedToDrnQty || 0),
      deviationRef:
        targetAction === 'return'
          ? ''
          : prevReport.deviationRef || '',
      postNcrDisposition:
        targetAction === 'return'
          ? ''
          : prevReport.postNcrDisposition || '',
      postNcrActions:
        targetAction === 'return'
          ? []
          : Array.isArray(prevReport.postNcrActions)
            ? prevReport.postNcrActions
            : [],
      conditionalApprovals:
        targetAction === 'return'
          ? []
          : Array.isArray(prevReport.conditionalApprovals)
            ? prevReport.conditionalApprovals
            : [],
      disposition: isDeviceFir
        ? 'Accepted'
        : preserveConditionalOnComplete
          ? prevReport.inspectorDisposition || prevReport.disposition || disposition
          : disposition,
      ncrNumber: resolvedNcrNumber,
      ncrId: resolvedNcrId,
      drnNumber: targetAction === 'return' ? '' : prevReport.drnNumber || '',
      grnClosed: targetAction === 'return' ? false : Boolean(prevReport.grnClosed),
      grnClosedAt:
        targetAction === 'return' ? undefined : prevReport.grnClosedAt || undefined,
      reviewAssignedRole:
        targetAction === 'review'
          ? 'QC Manager'
          : targetAction === 'return'
            ? ''
            : prevReport.reviewAssignedRole || '',
      submittedForReviewAt:
        targetAction === 'review'
          ? new Date()
          : targetAction === 'return'
            ? undefined
            : prevReport.submittedForReviewAt || undefined,
      submittedForReviewBy:
        targetAction === 'review'
          ? actorEmail
          : targetAction === 'return'
            ? ''
            : prevReport.submittedForReviewBy || '',
      submittedForReviewByName:
        targetAction === 'review'
          ? actorName
          : targetAction === 'return'
            ? ''
            : prevReport.submittedForReviewByName || '',
      inspectorCompletedAt:
        targetAction === 'review'
          ? new Date()
          : targetAction === 'return'
            ? undefined
            : prevReport.inspectorCompletedAt || (targetAction === 'complete' ? new Date() : undefined),
      inspectorCompletedBy:
        targetAction === 'review'
          ? actorEmail
          : targetAction === 'return'
            ? ''
            : prevReport.inspectorCompletedBy || (targetAction === 'complete' ? actorEmail : ''),
      inspectorCompletedByName:
        targetAction === 'review'
          ? actorName
          : targetAction === 'return'
            ? ''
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
      virParts: targetAction === 'return' ? [] : isVendorVir ? virParts : [],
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
    } else if (targetAction === 'review') {
      existing.status = 'Review';
    } else if (targetAction === 'return') {
      existing.status = 'In Progress';
    } else if (existing.status === 'To Do') {
      existing.status = 'In Progress';
    }

    await existing.save();
    let splitGrnSync = { synced: false, batchId: '', syncedTaskCount: 0 };
    if (resolvedGrnNumber && targetAction !== 'return') {
      splitGrnSync = await syncSplitBatchGrn({
        task: existing,
        grnNumber: resolvedGrnNumber,
      });
    }
    if (deletedNcrCount > 0 || splitGrnSync.synced) {
      publishQmsEvent({
        scope: 'ncrs',
        action: deletedNcrCount > 0 ? 'iir_return_cleanup' : 'grn_sync',
        entityId: existing._id,
        actorEmail,
      });
    }
    publishQmsEvent({
      scope: createdNcr ? 'ncrs' : 'tasks',
      action: `iir_${targetAction}`,
      entityId: existing._id,
      actorEmail,
    });
    return res.json({
      data: existing,
      ...(createdNcr ? { ncr: createdNcr } : {}),
      ...(deletedNcrCount > 0 ? { removedNcrCount: deletedNcrCount } : {}),
      ...(splitGrnSync.synced
        ? {
            splitBatchSyncedCount: splitGrnSync.syncedTaskCount,
            syncedBatchId: splitGrnSync.batchId,
          }
        : {}),
    });
  } catch (error) {
    return next(error);
  }
}

export async function approveVirPartDispatchStatus(req, res, next) {
  try {
    const existing = await Task.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Task not found.' });
    }
    if (existing.category !== 'Vendor-line Inspection') {
      return res.status(400).json({
        error: 'Dispatch status updates are only supported for Vendor-line Inspection (VIR) tasks.',
      });
    }

    const reqRole = resolveUserRole(req.user?.email, req.user?.role);
    const isAssignedEngineer = isTaskAssignee(existing, req.user);
    const isManagerOrAdmin = ['QC Manager', 'Administration'].includes(reqRole);
    if (!isAssignedEngineer && !isManagerOrAdmin) {
      return res.status(403).json({
        error: 'Access denied: only the assigned engineer or QC Manager can update and approve dispatch status.',
      });
    }

    const targetKey = decodeURIComponent(String(req.params.partKey || '')).trim();
    const virParts = Array.isArray(existing.iirReport?.virParts) ? existing.iirReport.virParts : [];
    const targetPart = virParts.find((p) => String(p?.partKey || '').trim() === targetKey);
    if (!targetPart) {
      return res.status(404).json({ error: 'VIR part record not found.' });
    }
    if (!targetPart.approvedForDispatch) {
      return res.status(400).json({
        error: 'Part must be moved to Approved for Dispatch before updating dispatch status.',
      });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const dispatchNotes = String(req.body?.dispatchNotes || '').trim();

    targetPart.dispatchApproved = true;
    targetPart.dispatchUpdatedAt = new Date();
    targetPart.dispatchUpdatedBy = actorEmail;
    targetPart.dispatchUpdatedByName = actorName;
    targetPart.dispatchNotes = dispatchNotes;

    existing.activityLog = Array.isArray(existing.activityLog) ? existing.activityLog : [];
    existing.activityLog.push({
      action: 'Dispatch Status Approved',
      by: actorName || actorEmail,
      byRole: reqRole,
      details: `${targetPart.partName || targetPart.partKey} dispatch status updated & approved${
        dispatchNotes ? ` (${dispatchNotes})` : ''
      }.`,
    });

    await existing.save();
    publishQmsEvent({
      scope: 'tasks',
      action: 'vir_dispatch_approved',
      entityId: existing._id,
      actorEmail,
    });
    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}
