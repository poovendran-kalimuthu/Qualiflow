import mongoose from 'mongoose';
import { Dir, DIR_STATUSES, DirCounter } from '../models/Dir.js';
import { Task } from '../models/Task.js';
import { normalizeEmail, resolveUserRole } from '../config/rbac.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';

const LOCAL_TIMEZONE = 'Asia/Kolkata';

function userHasApprovalAccess(user) {
  if (!user) return false;
  if (user.permissions?.approvals?.approve !== undefined) {
    return Boolean(user.permissions.approvals.approve);
  }
  return ['QC Manager', 'Administration'].includes(user.role);
}

function getFinancialYearCode(date = new Date()) {
  const month = date.getMonth();
  const fullYear = date.getFullYear();
  const startYear = (month >= 3 ? fullYear : fullYear - 1) % 100;
  const endYear = (startYear + 1) % 100;
  return `${String(startYear).padStart(2, '0')}-${String(endYear).padStart(2, '0')}`;
}

function escapeRegExp(str = '') {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function generateNextDirNumber(date = new Date()) {
  const fy = getFinancialYearCode(date);
  const prefix = `DIR/${fy}`;
  const existingCounter = await DirCounter.findById(prefix);
  if (!existingCounter) {
    const existingDirs = await Dir.find({
      dirNumber: new RegExp(`^${escapeRegExp(prefix)}/`),
    }).select('dirNumber');
    let maxSeq = 0;
    for (const d of existingDirs) {
      const m = String(d.dirNumber || '').match(/\/(\d+)$/);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    }
    await DirCounter.findOneAndUpdate(
      { _id: prefix },
      { $setOnInsert: { seq: maxSeq } },
      { upsert: true }
    );
  }
  const counter = await DirCounter.findByIdAndUpdate(
    prefix,
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return `${prefix}/${String(counter.seq).padStart(4, '0')}`;
}

export function getLocalDateKey(value) {
  if (!value) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
  }
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: LOCAL_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

function parseTimeToMinutes(timeStr = '') {
  const match = String(timeStr || '').trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function getTaskPartLabel(task) {
  const d = task?.details || {};
  const primary = String(
    d.partName || d.assemblyName || d.deviceModel || task?.title || task?.taskCode || ''
  ).trim();
  const code = String(d.partNumber || d.serialNumber || '').trim();
  if (primary && code && !primary.toLowerCase().includes(code.toLowerCase())) {
    return `${primary} (${code})`;
  }
  return primary || task?.title || task?.taskCode || '';
}

function buildTaskQuantities(task) {
  const rpt = task?.iirReport || {};
  const d = task?.details || {};
  const receivedQty = Number(d.receivedQty || d.sampleQty || rpt.receivedQty || 0);
  const sampledQty = Number(rpt.sampledQty || 0);
  const acceptedQty = Number(rpt.acceptedQty || 0);
  const rejectedQty = Number(rpt.rejectedQty || 0);

  if (sampledQty > 0 || acceptedQty > 0 || rejectedQty > 0) {
    const inspected = Math.max(sampledQty, acceptedQty + rejectedQty, 0);
    return {
      qtyInspected: inspected,
      qtyPassed: Math.max(0, acceptedQty),
      qtyFailed: Math.max(0, rejectedQty),
    };
  }

  const checks = Array.isArray(rpt.checks) ? rpt.checks : [];
  if (checks.length > 0 && checks.some((c) => Number(c?.testedQty || 0) > 0)) {
    const maxTested = Math.max(...checks.map((c) => Number(c?.testedQty || 0)), 0);
    const maxFailed = Math.max(...checks.map((c) => Number(c?.rejectedQty || 0)), 0);
    const passed = Math.max(0, maxTested - maxFailed);
    return {
      qtyInspected: maxTested,
      qtyPassed: passed,
      qtyFailed: maxFailed,
    };
  }

  return {
    qtyInspected: Math.max(0, receivedQty),
    qtyPassed: 0,
    qtyFailed: 0,
  };
}

function buildTaskRemarks(task) {
  const rpt = task?.iirReport || {};
  const parts = [];
  if (Array.isArray(rpt.rejections) && rpt.rejections.length > 0) {
    parts.push(
      rpt.rejections
        .map((r) =>
          r.observedMeasurement
            ? `${r.qty ?? 0} rej: ${r.reason} (${r.observedMeasurement})`
            : `${r.qty ?? 0} rej: ${r.reason}`
        )
        .join('; ')
    );
  }
  if (rpt.remarks) parts.push(rpt.remarks);
  if (rpt.disposition) parts.push(`Disposition: ${rpt.disposition}`);
  return parts.join(' · ').trim();
}

export function isTaskWorkedOnDateByStaff(task, dateKey, targetEmail = '') {
  if (!task || !dateKey) return false;
  if (task.status === 'To Do') return false;

  if (targetEmail) {
    const cleanTarget = normalizeEmail(targetEmail);
    const rpt = task.iirReport || {};
    const assignees = Array.isArray(task.assignedInspectors) ? task.assignedInspectors : [];
    const matchesActor =
      normalizeEmail(task.acceptedBy || '') === cleanTarget ||
      normalizeEmail(task.assignedToEmail || '') === cleanTarget ||
      normalizeEmail(rpt.inspectorCompletedBy || '') === cleanTarget ||
      normalizeEmail(rpt.submittedForReviewBy || '') === cleanTarget ||
      assignees.some((a) => normalizeEmail(a?.email || '') === cleanTarget);
    if (!matchesActor) return false;
  }

  const rpt = task.iirReport || {};
  const inspectionDateKey = getLocalDateKey(rpt.inspectionDate);

  if (task.status === 'Complete' || task.status === 'Review') {
    const workDateKey =
      inspectionDateKey ||
      getLocalDateKey(
        rpt.inspectorCompletedAt ||
          rpt.submittedForReviewAt ||
          rpt.completedAt ||
          rpt.updatedAt ||
          task.updatedAt
      );
    return workDateKey === dateKey;
  }

  if (task.status === 'In Progress') {
    const hasProgress =
      Boolean(task.acceptedAt) ||
      Number(rpt.sampledQty || 0) > 0 ||
      Number(rpt.acceptedQty || 0) > 0 ||
      (Array.isArray(rpt.checks) && rpt.checks.length > 0);
    if (!hasProgress) return false;

    const activityDates = [
      inspectionDateKey,
      getLocalDateKey(rpt.updatedAt),
      getLocalDateKey(task.acceptedAt),
      getLocalDateKey(task.updatedAt),
    ].filter(Boolean);

    return activityDates.includes(dateKey);
  }

  return false;
}

function buildEligibleTaskOption(task) {
  const qtys = buildTaskQuantities(task);
  const isCompleted = task.status === 'Complete' || task.status === 'Review';
  return {
    taskId: String(task._id),
    taskCode: task.taskCode || '',
    refNumber: task.iirNumber || task.taskCode || '',
    entryType: isCompleted ? 'iir_completed' : 'iir_partial',
    taskStatus: task.status,
    qcCategory: task.category || '',
    subCategory: task.subCategory || '',
    partName: getTaskPartLabel(task),
    ...qtys,
    remarks: buildTaskRemarks(task),
    inspectionDate:
      getLocalDateKey(task.iirReport?.inspectionDate) ||
      getLocalDateKey(
        task.iirReport?.inspectorCompletedAt ||
          task.iirReport?.updatedAt ||
          task.acceptedAt ||
          task.updatedAt
      ),
  };
}

function computeTotals(entries = [], rawPlannedWorkedHours = 0) {
  let totalManualWorkedHours = 0;
  let totalActualMinutes = 0;
  let totalQtyInspected = 0;
  let totalQtyPassed = 0;
  let totalQtyFailed = 0;

  for (const row of entries) {
    totalManualWorkedHours += Number(row.manualWorkedHours || 0);
    totalActualMinutes += Number(row.actualMinutes || 0);
    totalQtyInspected += Number(row.qtyInspected || 0);
    totalQtyPassed += Number(row.qtyPassed || 0);
    totalQtyFailed += Number(row.qtyFailed || 0);
  }

  const plannedWorkedHoursNum = Number(rawPlannedWorkedHours || 0);
  const plannedWorkedHours =
    Number.isFinite(plannedWorkedHoursNum) && plannedWorkedHoursNum > 0
      ? Math.round(plannedWorkedHoursNum * 100) / 100
      : 0;
  const plannedWorkedMinutes = Math.round(plannedWorkedHours * 60);
  const shortageMinutes =
    plannedWorkedMinutes > 0 ? Math.max(0, plannedWorkedMinutes - totalActualMinutes) : 0;
  const shortageHours = Math.round((shortageMinutes / 60) * 100) / 100;

  return {
    plannedWorkedHours,
    plannedWorkedMinutes,
    shortageMinutes,
    shortageHours,
    totalManualWorkedHours: Math.round(totalManualWorkedHours * 100) / 100,
    totalActualWorkedHours: Math.round((totalActualMinutes / 60) * 100) / 100,
    totalActualMinutes,
    totalQtyInspected,
    totalQtyPassed,
    totalQtyFailed,
  };
}

async function sanitizeDirEntries({
  rawEntries,
  reportDate,
  targetStaffEmail,
  requireCompleteFields,
  allowLinkedFieldEdit,
  isApprover,
  isOwner = false,
}) {
  if (!Array.isArray(rawEntries)) {
    return { error: 'DIR entries must be an array.' };
  }

  const sanitized = [];
  for (let i = 0; i < rawEntries.length; i += 1) {
    const item = rawEntries[i] || {};
    const taskId = String(item.taskId || '').trim();
    const isTaskLinked = Boolean(taskId);

    let linkedTask = null;
    if (isTaskLinked) {
      if (!mongoose.isValidObjectId(taskId)) {
        return { error: `Row ${i + 1}: Invalid linked task reference.` };
      }
      linkedTask = await Task.findById(taskId);
      if (!linkedTask) {
        return { error: `Row ${i + 1}: Linked task not found.` };
      }
      if (!isTaskWorkedOnDateByStaff(linkedTask, reportDate, targetStaffEmail)) {
        return {
          error: `Row ${i + 1}: ${
            linkedTask.iirNumber || linkedTask.taskCode
          } was not worked on ${reportDate}. Only completed or partial tasks worked on the same date can be selected.`,
        };
      }
    }

    const startTime = String(item.startTime || '').trim();
    const endTime = String(item.endTime || '').trim();
    let actualMinutes = 0;
    let actualWorkedHours = 0;

    if (startTime || endTime) {
      const startMin = parseTimeToMinutes(startTime);
      const endMin = parseTimeToMinutes(endTime);
      if (startMin === null || endMin === null) {
        if (requireCompleteFields || (startTime && endTime)) {
          return {
            error: `Row ${i + 1}: Enter valid Start Time and End Time (HH:MM).`,
          };
        }
      } else if (endMin <= startMin) {
        return {
          error: `Row ${i + 1}: End Time must be later than Start Time.`,
        };
      } else {
        actualMinutes = endMin - startMin;
        actualWorkedHours = Math.round((actualMinutes / 60) * 100) / 100;
      }
    }

    const rawManualHours = item.manualWorkedHours;
    const manualWorkedHours =
      rawManualHours === '' || rawManualHours === undefined || rawManualHours === null
        ? 0
        : Number(rawManualHours);
    if (!Number.isFinite(manualWorkedHours) || manualWorkedHours < 0) {
      return {
        error: `Row ${i + 1}: Worked Hours (Manual) must be a valid non-negative number.`,
      };
    }

    let qcCategory;
    let partName;
    let qtyInspected;
    let qtyPassed;
    let qtyFailed;
    let remarks;
    let entryType = 'manual';
    let taskCode = '';
    let refNumber = '';
    let linkedLocked = false;

    if (linkedTask) {
      const taskDefaults = buildEligibleTaskOption(linkedTask);
      entryType = taskDefaults.entryType;
      taskCode = taskDefaults.taskCode;
      refNumber = taskDefaults.refNumber;
      const canEditLinkedValues = Boolean(isOwner || allowLinkedFieldEdit);
      linkedLocked = !isOwner && !allowLinkedFieldEdit;

      if (canEditLinkedValues) {
        qcCategory = String(item.qcCategory ?? taskDefaults.qcCategory).trim();
        partName = String(item.partName ?? taskDefaults.partName).trim();
        qtyInspected = Number(item.qtyInspected ?? taskDefaults.qtyInspected);
        qtyPassed = Number(item.qtyPassed ?? taskDefaults.qtyPassed);
        qtyFailed = Number(item.qtyFailed ?? taskDefaults.qtyFailed);
        remarks = String(item.remarks ?? taskDefaults.remarks).trim();
      } else {
        qcCategory = taskDefaults.qcCategory;
        partName = taskDefaults.partName;
        qtyInspected = taskDefaults.qtyInspected;
        qtyPassed = taskDefaults.qtyPassed;
        qtyFailed = taskDefaults.qtyFailed;
        remarks = taskDefaults.remarks;
      }
    } else {
      qcCategory = String(item.qcCategory || '').trim();
      partName = String(item.partName || '').trim();
      qtyInspected = Number(item.qtyInspected ?? 0);
      qtyPassed = Number(item.qtyPassed ?? 0);
      qtyFailed = Number(item.qtyFailed ?? 0);
      remarks = String(item.remarks || '').trim();
    }

    if (
      !Number.isFinite(qtyInspected) ||
      !Number.isFinite(qtyPassed) ||
      !Number.isFinite(qtyFailed) ||
      qtyInspected < 0 ||
      qtyPassed < 0 ||
      qtyFailed < 0
    ) {
      return {
        error: `Row ${i + 1}: Inspected, Passed, and Failed quantities must be valid non-negative numbers.`,
      };
    }

    if (qtyPassed + qtyFailed > qtyInspected) {
      return {
        error: `Row ${i + 1}: Qty Passed (${qtyPassed}) + Qty Failed (${qtyFailed}) cannot exceed Qty Inspected (${qtyInspected}).`,
      };
    }

    const hasAnyContent =
      Boolean(linkedTask) ||
      Boolean(qcCategory) ||
      Boolean(partName) ||
      Boolean(startTime) ||
      Boolean(endTime) ||
      manualWorkedHours > 0 ||
      qtyInspected > 0 ||
      qtyPassed > 0 ||
      qtyFailed > 0 ||
      Boolean(remarks);

    if (!hasAnyContent) continue;

    if (requireCompleteFields) {
      if (!qcCategory) {
        return { error: `Row ${sanitized.length + 1}: QC Category is required.` };
      }
      if (!partName) {
        return { error: `Row ${sanitized.length + 1}: Part Name / Product is required.` };
      }
      if (!startTime || !endTime || actualMinutes <= 0) {
        return {
          error: `Row ${sanitized.length + 1}: Valid Start Time and End Time are required.`,
        };
      }
      if (
        rawManualHours === '' ||
        rawManualHours === undefined ||
        rawManualHours === null ||
        manualWorkedHours <= 0
      ) {
        return {
          error: `Row ${sanitized.length + 1}: Enter Worked Hours (Manual) (> 0).`,
        };
      }
    }

    sanitized.push({
      slNo: sanitized.length + 1,
      entryType,
      taskId: linkedTask ? String(linkedTask._id) : '',
      taskCode,
      refNumber,
      qcCategory,
      partName,
      startTime,
      endTime,
      actualMinutes,
      actualWorkedHours,
      manualWorkedHours: Math.round(manualWorkedHours * 100) / 100,
      qtyInspected,
      qtyPassed,
      qtyFailed,
      remarks,
      linkedLocked,
    });
  }

  if (requireCompleteFields && sanitized.length === 0) {
    return { error: 'Add at least one inspection work log row before submitting DIR.' };
  }

  return { entries: sanitized };
}

export async function listEligibleTasksForDir(req, res, next) {
  try {
    const dateKey = getLocalDateKey(req.query?.date || new Date());
    if (!dateKey) {
      return res.status(400).json({ error: 'Valid date (YYYY-MM-DD) is required.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const isApprover = userHasApprovalAccess(req.user);
    const requestedStaffEmail =
      isApprover && req.query?.staffEmail ? normalizeEmail(req.query.staffEmail) : actorEmail;

    const candidateTasks = await Task.find({ status: { $ne: 'To Do' } }).sort({ updatedAt: -1 });
    const eligible = candidateTasks
      .filter((t) => isTaskWorkedOnDateByStaff(t, dateKey, requestedStaffEmail))
      .map(buildEligibleTaskOption);

    return res.json({ date: dateKey, data: eligible });
  } catch (error) {
    return next(error);
  }
}

export async function listDirs(req, res, next) {
  try {
    const query = {};
    const actorEmail = normalizeEmail(req.user?.email || '');
    const isApprover = userHasApprovalAccess(req.user);

    if (!isApprover) {
      query.staffEmail = actorEmail;
    } else if (req.query?.staffEmail) {
      query.staffEmail = normalizeEmail(req.query.staffEmail);
    }

    if (req.query?.date) {
      const key = getLocalDateKey(req.query.date);
      if (key) query.reportDate = key;
    }
    if (req.query?.status && DIR_STATUSES.includes(req.query.status)) {
      query.status = req.query.status;
    }

    const dirs = await Dir.find(query).sort({ reportDate: -1, updatedAt: -1 }).lean();
    return res.json({ count: dirs.length, data: dirs });
  } catch (error) {
    return next(error);
  }
}

export async function getConsolidatedDirReport(req, res, next) {
  try {
    if (!userHasApprovalAccess(req.user)) {
      return res.status(403).json({
        error:
          'Access denied: only QC Manager or Administration can view the consolidated DIR report.',
      });
    }
    const defaultDate = getLocalDateKey(new Date());
    const fromDate = getLocalDateKey(req.query?.fromDate || req.query?.date || defaultDate);
    const toDate = getLocalDateKey(req.query?.toDate || req.query?.date || defaultDate);

    if (!fromDate || !toDate) {
      return res.status(400).json({ error: 'Invalid date range for consolidated report.' });
    }

    const query = {
      reportDate: { $gte: fromDate <= toDate ? fromDate : toDate, $lte: toDate >= fromDate ? toDate : fromDate },
    };

    if (req.query?.staffEmail) {
      query.staffEmail = normalizeEmail(req.query.staffEmail);
    }
    if (req.query?.staffRole) {
      query.staffRole = String(req.query.staffRole).trim();
    }
    if (req.query?.status && DIR_STATUSES.includes(req.query.status)) {
      query.status = req.query.status;
    }

    const dirs = await Dir.find(query).sort({ reportDate: -1, staffName: 1 });

    const staffMap = new Map();
    const grandTotals = {
      staffCount: 0,
      reportCount: dirs.length,
      entryCount: 0,
      totalManualWorkedHours: 0,
      totalActualWorkedHours: 0,
      totalActualMinutes: 0,
      totalQtyInspected: 0,
      totalQtyPassed: 0,
      totalQtyFailed: 0,
    };

    for (const dir of dirs) {
      const key = dir.staffEmail;
      if (!staffMap.has(key)) {
        staffMap.set(key, {
          staffEmail: dir.staffEmail,
          staffName: dir.staffName,
          staffRole: dir.staffRole,
          reportCount: 0,
          entryCount: 0,
          approvedCount: 0,
          pendingCount: 0,
          totalManualWorkedHours: 0,
          totalActualWorkedHours: 0,
          totalActualMinutes: 0,
          totalQtyInspected: 0,
          totalQtyPassed: 0,
          totalQtyFailed: 0,
          reports: [],
        });
      }
      const bucket = staffMap.get(key);
      const t = dir.totals || computeTotals(dir.entries);
      bucket.reportCount += 1;
      bucket.entryCount += Array.isArray(dir.entries) ? dir.entries.length : 0;
      if (dir.status === 'Approved') bucket.approvedCount += 1;
      if (dir.status === 'Pending Approval') bucket.pendingCount += 1;
      bucket.totalManualWorkedHours =
        Math.round((bucket.totalManualWorkedHours + Number(t.totalManualWorkedHours || 0)) * 100) /
        100;
      bucket.totalActualMinutes += Number(t.totalActualMinutes || 0);
      bucket.totalActualWorkedHours = Math.round((bucket.totalActualMinutes / 60) * 100) / 100;
      bucket.totalQtyInspected += Number(t.totalQtyInspected || 0);
      bucket.totalQtyPassed += Number(t.totalQtyPassed || 0);
      bucket.totalQtyFailed += Number(t.totalQtyFailed || 0);
      bucket.reports.push(dir);

      grandTotals.entryCount += Array.isArray(dir.entries) ? dir.entries.length : 0;
      grandTotals.totalManualWorkedHours =
        Math.round((grandTotals.totalManualWorkedHours + Number(t.totalManualWorkedHours || 0)) * 100) /
        100;
      grandTotals.totalActualMinutes += Number(t.totalActualMinutes || 0);
      grandTotals.totalQtyInspected += Number(t.totalQtyInspected || 0);
      grandTotals.totalQtyPassed += Number(t.totalQtyPassed || 0);
      grandTotals.totalQtyFailed += Number(t.totalQtyFailed || 0);
    }

    grandTotals.staffCount = staffMap.size;
    grandTotals.totalActualWorkedHours =
      Math.round((grandTotals.totalActualMinutes / 60) * 100) / 100;

    return res.json({
      fromDate: query.reportDate.$gte,
      toDate: query.reportDate.$lte,
      grandTotals,
      staffSummary: Array.from(staffMap.values()),
      reports: dirs,
    });
  } catch (error) {
    return next(error);
  }
}

export async function createDir(req, res, next) {
  try {
    const reportDate = getLocalDateKey(req.body?.reportDate || new Date());
    if (!reportDate) {
      return res.status(400).json({ error: 'Valid Report Date (YYYY-MM-DD) is required.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);
    const isApprover = userHasApprovalAccess(req.user);

    const existingForDate = await Dir.findOne({ staffEmail: actorEmail, reportDate });
    if (existingForDate) {
      return res.status(409).json({
        error: `A Daily Inspection Report (${existingForDate.dirNumber}) already exists for ${reportDate}. Open and update it instead.`,
      });
    }

    const action = req.body?.action === 'submit' ? 'submit' : 'draft';
    const { entries, error: entryError } = await sanitizeDirEntries({
      rawEntries: req.body?.entries || [],
      reportDate,
      targetStaffEmail: actorEmail,
      requireCompleteFields: action === 'submit',
      allowLinkedFieldEdit: false,
      isApprover,
      isOwner: true,
    });
    if (entryError) {
      return res.status(400).json({ error: entryError });
    }

    const dirNumber = await generateNextDirNumber(new Date());
    const now = new Date();
    const totals = computeTotals(entries, req.body?.plannedWorkedHours ?? 0);
    const submissionDate = action === 'submit' ? getLocalDateKey(now) : '';

    const created = await Dir.create({
      dirNumber,
      reportDate,
      company: 'Sectorqube Technolabs Pvt. Ltd.',
      department: 'Quality Control (QC)',
      staffName: actorName,
      staffEmail: actorEmail,
      staffRole: actorRole,
      entries,
      totals,
      overallRemarks: String(req.body?.overallRemarks || '').trim(),
      status: action === 'submit' ? 'Pending Approval' : 'Draft',
      submissionDate,
      submittedAt: action === 'submit' ? now : null,
      submittedBy: action === 'submit' ? actorEmail : '',
      submittedByName: action === 'submit' ? actorName : '',
      editUnlocked: false,
      allowLinkedFieldEdit: false,
    });

    publishQmsEvent({ scope: 'dirs', action: 'create', entityId: created._id, actorEmail });
    return res.status(201).json({ data: created });
  } catch (error) {
    return next(error);
  }
}

export async function updateDir(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid DIR ID.' });
    }

    const existing = await Dir.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Daily Inspection Report not found.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const isApprover = userHasApprovalAccess(req.user);
    const isOwner = normalizeEmail(existing.staffEmail) === actorEmail;

    if (!isOwner && !isApprover) {
      return res.status(403).json({
        error: 'Access denied: only the DIR creator or Approver can modify this DIR.',
      });
    }

    const isLockedStatus = ['Pending Approval', 'Approved'].includes(existing.status);
    if (isLockedStatus && !existing.editUnlocked && !isApprover) {
      return res.status(403).json({
        error:
          'This DIR has already been submitted/approved and cannot be edited without Manager permission. Send an Edit Request first.',
      });
    }

    const action = req.body?.action === 'submit' ? 'submit' : 'draft';
    const reportDate = existing.reportDate;

    const { entries, error: entryError } = await sanitizeDirEntries({
      rawEntries: req.body?.entries ?? existing.entries,
      reportDate,
      targetStaffEmail: existing.staffEmail,
      requireCompleteFields: action === 'submit',
      allowLinkedFieldEdit: Boolean(existing.allowLinkedFieldEdit),
      isApprover,
      isOwner,
    });
    if (entryError) {
      return res.status(400).json({ error: entryError });
    }

    existing.entries = entries;
    existing.totals = computeTotals(
      entries,
      req.body?.plannedWorkedHours ?? existing.totals?.plannedWorkedHours ?? 0
    );
    if (req.body?.overallRemarks !== undefined) {
      existing.overallRemarks = String(req.body.overallRemarks || '').trim();
    }

    if (action === 'submit') {
      const now = new Date();
      existing.status = 'Pending Approval';
      existing.submissionDate = getLocalDateKey(now);
      existing.submittedAt = now;
      existing.submittedBy = actorEmail;
      existing.submittedByName = actorName;
      existing.editUnlocked = false;
      existing.allowLinkedFieldEdit = false;
      if (existing.editRequest?.status === 'Approved') {
        existing.editRequest.status = 'None';
      }
    } else if (existing.status === 'Returned') {
      existing.status = 'Draft';
    }

    await existing.save();
    publishQmsEvent({ scope: 'dirs', action: 'update', entityId: existing._id, actorEmail });
    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

export async function requestDirEdit(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid DIR ID.' });
    }

    const existing = await Dir.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Daily Inspection Report not found.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const isApprover = userHasApprovalAccess(req.user);

    if (normalizeEmail(existing.staffEmail) !== actorEmail && !isApprover) {
      return res.status(403).json({
        error: 'Access denied: only the DIR owner can request edit permission.',
      });
    }

    const reason = String(req.body?.reason || '').trim();
    if (!reason) {
      return res.status(400).json({
        error: 'Enter a clear reason explaining what mistake needs correction.',
      });
    }

    const scope = ['dir', 'linked_fields', 'both'].includes(req.body?.scope)
      ? req.body.scope
      : existing.status === 'Draft'
        ? 'linked_fields'
        : 'both';

    existing.editRequest = {
      status: 'Pending',
      scope,
      reason,
      requestedAt: new Date(),
      requestedBy: actorEmail,
      requestedByName: actorName,
      reviewedAt: null,
      reviewedBy: '',
      reviewedByName: '',
      reviewNotes: '',
    };

    await existing.save();
    publishQmsEvent({ scope: 'dirs', action: 'edit_requested', entityId: existing._id, actorEmail });
    return res.json({
      data: existing,
      message: 'Edit permission request sent to QC Manager / Administration.',
    });
  } catch (error) {
    return next(error);
  }
}

export async function reviewDir(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid DIR ID.' });
    }
    if (!userHasApprovalAccess(req.user)) {
      return res.status(403).json({
        error: 'Access denied: only QC Manager or Administration can approve DIRs or grant edit requests.',
      });
    }

    const existing = await Dir.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Daily Inspection Report not found.' });
    }

    const action = String(req.body?.action || '').trim().toLowerCase();
    if (!['approve', 'return', 'grant_edit', 'reject_edit'].includes(action)) {
      return res.status(400).json({ error: 'Invalid DIR review action.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const notes = String(req.body?.managerNotes || req.body?.reviewNotes || '').trim();
    const now = new Date();

    if (action === 'approve') {
      if (!Array.isArray(existing.entries) || existing.entries.length === 0) {
        return res.status(400).json({ error: 'Cannot approve an empty DIR with 0 entries.' });
      }
      existing.status = 'Approved';
      existing.approvedAt = now;
      existing.approvedBy = actorEmail;
      existing.approvedByName = actorName;
      if (notes) existing.managerNotes = notes;
      existing.editUnlocked = false;
      existing.allowLinkedFieldEdit = false;
      if (existing.editRequest?.status === 'Pending') {
        existing.editRequest.status = 'Rejected';
        existing.editRequest.reviewedAt = now;
        existing.editRequest.reviewedBy = actorEmail;
        existing.editRequest.reviewedByName = actorName;
      }
    } else if (action === 'return') {
      existing.status = 'Returned';
      existing.editUnlocked = true;
      existing.approvedAt = null;
      existing.approvedBy = '';
      existing.approvedByName = '';
      if (notes) existing.managerNotes = notes;
    } else if (action === 'grant_edit') {
      const requestedScope = existing.editRequest?.scope || req.body?.scope || 'both';
      existing.editUnlocked = true;
      if (
        requestedScope === 'linked_fields' ||
        requestedScope === 'both' ||
        Boolean(req.body?.allowLinkedFieldEdit)
      ) {
        existing.allowLinkedFieldEdit = true;
      }
      if (existing.status === 'Approved' || existing.status === 'Pending Approval') {
        existing.status = 'Draft';
        existing.approvedAt = null;
        existing.approvedBy = '';
        existing.approvedByName = '';
      }
      existing.editRequest = {
        ...(existing.editRequest?.toObject ? existing.editRequest.toObject() : existing.editRequest || {}),
        status: 'Approved',
        scope: requestedScope,
        reviewedAt: now,
        reviewedBy: actorEmail,
        reviewedByName: actorName,
        reviewNotes: notes,
      };
    } else if (action === 'reject_edit') {
      existing.editRequest = {
        ...(existing.editRequest?.toObject ? existing.editRequest.toObject() : existing.editRequest || {}),
        status: 'Rejected',
        reviewedAt: now,
        reviewedBy: actorEmail,
        reviewedByName: actorName,
        reviewNotes: notes,
      };
    }

    await existing.save();
    publishQmsEvent({ scope: 'dirs', action, entityId: existing._id, actorEmail });
    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

export async function deleteDir(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid DIR ID.' });
    }
    const existing = await Dir.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Daily Inspection Report not found.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const isAdmin = req.user?.role === 'Administration';
    const isOwnerDraft =
      normalizeEmail(existing.staffEmail) === actorEmail && existing.status === 'Draft';

    if (!isAdmin && !isOwnerDraft) {
      return res.status(403).json({
        error: 'Access denied: only draft DIRs can be deleted by the owner (or Admin force delete).',
      });
    }

    await Dir.findByIdAndDelete(existing._id);
    publishQmsEvent({ scope: 'dirs', action: 'delete', entityId: existing._id, actorEmail });
    return res.json({ data: existing, message: `Deleted ${existing.dirNumber}.` });
  } catch (error) {
    return next(error);
  }
}

export async function forceDeleteDirs(req, res, next) {
  try {
    if (req.user?.role !== 'Administration') {
      return res.status(403).json({
        error: 'Access denied: only Administration can force delete DIRs.',
      });
    }

    const rawIds = Array.isArray(req.body?.dirIds) ? req.body.dirIds : [];
    const uniqueIds = Array.from(
      new Set(
        rawIds
          .map((id) => String(id || '').trim())
          .filter((id) => mongoose.isValidObjectId(id))
      )
    );

    if (uniqueIds.length === 0) {
      return res.status(400).json({
        error: 'Select at least one valid DIR to force delete.',
      });
    }

    const matchedDirs = await Dir.find({ _id: { $in: uniqueIds } });
    if (!Array.isArray(matchedDirs) || matchedDirs.length === 0) {
      return res.status(404).json({ error: 'No matching DIRs found.' });
    }

    const matchedIds = matchedDirs.map((d) => d._id);
    const deletedDirNumbers = matchedDirs.map((d) => d.dirNumber).filter(Boolean);

    await Dir.deleteMany({ _id: { $in: matchedIds } });

    const actorEmail = normalizeEmail(req.user?.email || '');
    publishQmsEvent({
      scope: 'dirs',
      action: 'force_delete',
      actorEmail,
    });

    return res.json({
      deletedCount: matchedIds.length,
      deletedDirNumbers,
      message: `Force deleted ${matchedIds.length} DIR${matchedIds.length === 1 ? '' : 's'} (${deletedDirNumbers.join(', ')}).`,
    });
  } catch (error) {
    return next(error);
  }
}
