import mongoose from 'mongoose';
import { normalizeEmail, resolveUserRole } from '../config/rbac.js';
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_OCCURRENCES,
  COMPLAINT_REPORTED_BY,
  COMPLAINT_SEVERITIES,
  COMPLAINT_STATUSES,
  COMPLAINT_TYPES,
  Complaint,
  ComplaintCounter,
  ComplaintProduct,
} from '../models/Complaint.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';

function getFinancialYearCode(date = new Date()) {
  const month = date.getMonth();
  const fullYear = date.getFullYear();
  const startYear = (month >= 3 ? fullYear : fullYear - 1) % 100;
  const endYear = (startYear + 1) % 100;
  return `${String(startYear).padStart(2, '0')}-${String(endYear).padStart(2, '0')}`;
}

function escapeRegExp(val = '') {
  return String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function generateNextComplaintNumber(date = new Date()) {
  const prefix = `CMP/${getFinancialYearCode(date)}`;
  const existingCounter = await ComplaintCounter.findById(prefix);
  if (!existingCounter) {
    const existingRows = await Complaint.find({
      complaintNumber: new RegExp(`^${escapeRegExp(prefix)}/\\d+$`),
    }).select('complaintNumber');
    let maxExisting = 0;
    for (const row of existingRows) {
      const seqPart = Number(String(row.complaintNumber || '').split('/').pop() || 0);
      if (Number.isFinite(seqPart) && seqPart > maxExisting) {
        maxExisting = seqPart;
      }
    }
    await ComplaintCounter.findOneAndUpdate(
      { _id: prefix },
      { $setOnInsert: { seq: maxExisting } },
      { upsert: true }
    ).catch((err) => {
      if (err?.code !== 11000) throw err;
    });
  }
  const updated = await ComplaintCounter.findByIdAndUpdate(
    prefix,
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true }
  );
  return `${prefix}/${String(updated.seq).padStart(4, '0')}`;
}

async function upsertComplaintProductName(rawName = '', actorEmail = '') {
  const cleanName = String(rawName || '').trim();
  if (!cleanName) return;
  try {
    const existing = await ComplaintProduct.find({});
    const already = existing.some(
      (p) => String(p.name || '').trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (!already) {
      await ComplaintProduct.create({ name: cleanName, createdByEmail: actorEmail });
    }
  } catch (err) {
    if (err?.code !== 11000) {
      // Non-fatal catalog sync
    }
  }
}

export async function listComplaintProducts(req, res, next) {
  try {
    const [catalogDocs, complaintModels] = await Promise.all([
      ComplaintProduct.find({}).select('name').catch(() => []),
      Complaint.find({}).select('deviceModel').catch(() => []),
    ]);

    const seen = new Map();
    for (const item of catalogDocs) {
      const name = String(item?.name || '').trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.set(name.toLowerCase(), name);
      }
    }
    for (const row of complaintModels) {
      const name = String(row?.deviceModel || '').trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.set(name.toLowerCase(), name);
      }
    }

    const sorted = Array.from(seen.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    );
    return res.json({ data: sorted });
  } catch (error) {
    return next(error);
  }
}

export async function createComplaintProduct(req, res, next) {
  try {
    const cleanName = String(req.body?.name || '').trim();
    if (!cleanName) {
      return res.status(400).json({ error: 'Product name is required.' });
    }
    const actorEmail = normalizeEmail(req.user?.email || '');
    await upsertComplaintProductName(cleanName, actorEmail);
    return listComplaintProducts(req, res, next);
  } catch (error) {
    return next(error);
  }
}

export async function listComplaints(req, res, next) {
  try {
    const limitNum = Number(req.query.limit || 0);
    const hasLimit = Number.isFinite(limitNum) && limitNum > 0;
    const clampedLimit = hasLimit ? Math.min(200, Math.max(1, Math.floor(limitNum))) : 0;
    const query = {};
    if (req.query.status) query.status = req.query.status;
    if (req.query.cursor) {
      const cursorDate = new Date(req.query.cursor);
      if (!Number.isNaN(cursorDate.getTime())) {
        query.updatedAt = { $lt: cursorDate };
      }
    }
    let complaintQuery = Complaint.find(query).sort({ updatedAt: -1, createdAt: -1 });
    if (hasLimit) {
      complaintQuery = complaintQuery.limit(clampedLimit + 1);
    }
    const rawItems = await complaintQuery.lean();
    const hasMore = hasLimit && rawItems.length > clampedLimit;
    const items = hasMore ? rawItems.slice(0, clampedLimit) : rawItems;
    const nextCursor =
      hasMore && items.length > 0
        ? items[items.length - 1].updatedAt?.toISOString?.() || null
        : null;
    return res.json({ data: items, ...(hasLimit ? { nextCursor, hasMore } : {}) });
  } catch (error) {
    return next(error);
  }
}

export async function registerComplaint(req, res, next) {
  try {
    const customerName = String(req.body?.customerName || '').trim();
    const deviceModel = String(req.body?.deviceModel || '').trim();
    const issueTitle = String(req.body?.issueTitle || '').trim();
    const failureDescription = String(req.body?.failureDescription || '').trim();

    if (!customerName || !deviceModel || !failureDescription) {
      return res.status(400).json({
        error: 'Customer name, Product name, and Detailed issue description are required.',
      });
    }

    const rawRecordType = String(req.body?.recordType || '').trim();
    const recordType = COMPLAINT_TYPES.includes(rawRecordType)
      ? rawRecordType
      : 'Customer Complaint';
    const rawReportedBy = String(req.body?.issueReportedBy || '').trim();
    const issueReportedBy = COMPLAINT_REPORTED_BY.includes(rawReportedBy)
      ? rawReportedBy
      : 'Customer';
    const rawOccurrence = String(req.body?.failureOccurrence || '').trim();
    const failureOccurrence = COMPLAINT_OCCURRENCES.includes(rawOccurrence)
      ? rawOccurrence
      : 'First Occurrence';
    const severity = COMPLAINT_SEVERITIES.includes(req.body?.severity)
      ? req.body.severity
      : 'Medium';
    const defectCategory = COMPLAINT_CATEGORIES.includes(req.body?.defectCategory)
      ? req.body.defectCategory
      : 'Hardware Failure';
    const parsedQty = Math.max(1, Number.parseInt(req.body?.affectedQty, 10) || 1);

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);
    const complaintNumber = await generateNextComplaintNumber(new Date());

    const assignedToEmail = normalizeEmail(req.body?.assignedToEmail || '');
    const assignedToName = String(req.body?.assignedToName || '').trim();

    await upsertComplaintProductName(deviceModel, actorEmail);

    const created = await Complaint.create({
      complaintNumber,
      recordType,
      issueReportedBy,
      reportedPersonName: String(req.body?.reportedPersonName || '').trim(),
      customerName,
      siteLocation: String(req.body?.siteLocation || '').trim(),
      customerContact: String(req.body?.customerContact || '').trim(),
      deviceModel,
      serialOrBatchNo: String(req.body?.serialOrBatchNo || '').trim(),
      productionOrderNo: String(req.body?.productionOrderNo || '').trim(),
      installationDate: String(req.body?.installationDate || '').trim(),
      failureDate: String(req.body?.failureDate || '').trim(),
      severity,
      defectCategory,
      failureOccurrence,
      affectedQty: parsedQty,
      issueTitle: issueTitle || `${deviceModel} — ${customerName}`,
      failureDescription,
      immediateContainment: String(req.body?.immediateContainment || '').trim(),
      workingCondition: String(req.body?.workingCondition || '').trim(),
      linkedRef: String(req.body?.linkedRef || '').trim(),
      status: 'Registered',
      assignedToEmail,
      assignedToName,
      registeredByEmail: actorEmail,
      registeredByName: actorName,
      registeredByRole: actorRole,
      activityLog: [
        {
          actorEmail,
          actorName,
          actorRole,
          action: `${recordType} Registered`,
          note: assignedToName ? `Assigned to ${assignedToName}` : '',
          createdAt: new Date(),
        },
      ],
    });

    publishQmsEvent({
      scope: 'complaints',
      action: 'create',
      entityId: created._id,
      actorEmail,
    });

    return res.status(201).json({ data: created });
  } catch (error) {
    return next(error);
  }
}

export async function updateComplaint(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid complaint ID.' });
    }

    const existing = await Complaint.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Complaint record not found.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);

    if (req.body?.severity && COMPLAINT_SEVERITIES.includes(req.body.severity)) {
      existing.severity = req.body.severity;
    }
    if (req.body?.defectCategory && COMPLAINT_CATEGORIES.includes(req.body.defectCategory)) {
      existing.defectCategory = req.body.defectCategory;
    }
    if (req.body?.immediateContainment !== undefined) {
      existing.immediateContainment = String(req.body.immediateContainment || '').trim();
    }
    if (req.body?.rootCause !== undefined) {
      existing.rootCause = String(req.body.rootCause || '').trim();
    }
    if (req.body?.correctiveAction !== undefined) {
      existing.correctiveAction = String(req.body.correctiveAction || '').trim();
    }
    if (req.body?.preventiveAction !== undefined) {
      existing.preventiveAction = String(req.body.preventiveAction || '').trim();
    }
    if (req.body?.linkedRef !== undefined) {
      existing.linkedRef = String(req.body.linkedRef || '').trim();
    }
    if (req.body?.assignedToEmail !== undefined) {
      existing.assignedToEmail = normalizeEmail(req.body.assignedToEmail);
    }
    if (req.body?.assignedToName !== undefined) {
      existing.assignedToName = String(req.body.assignedToName || '').trim();
    }

    const closeCase = Boolean(req.body?.closeCase);
    if (closeCase) {
      existing.status = 'Closed';
      existing.resolvedAt = existing.resolvedAt || new Date();
      existing.resolvedByEmail = existing.resolvedByEmail || actorEmail;
      existing.resolvedByName = existing.resolvedByName || actorName;
    } else if (
      existing.status === 'Registered' &&
      (existing.rootCause || existing.correctiveAction)
    ) {
      existing.status = 'Under Investigation';
    }

    existing.activityLog.push({
      actorEmail,
      actorName,
      actorRole,
      action: closeCase ? 'Closed Investigation & Complaint Case' : 'Investigation & CAPA Updated',
      note: String(req.body?.activityNote || '').trim(),
      createdAt: new Date(),
    });

    await existing.save();

    publishQmsEvent({
      scope: 'complaints',
      action: 'update',
      entityId: existing._id,
      actorEmail,
    });

    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

export async function updateComplaintStatus(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid complaint ID.' });
    }

    const existing = await Complaint.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Complaint record not found.' });
    }

    const nextStatus = String(req.body?.status || '').trim();
    if (!COMPLAINT_STATUSES.includes(nextStatus)) {
      return res.status(400).json({ error: `Invalid complaint status "${nextStatus}".` });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);

    existing.status = nextStatus;
    if (nextStatus === 'Resolved' || nextStatus === 'Closed') {
      existing.resolvedAt = existing.resolvedAt || new Date();
      existing.resolvedByEmail = existing.resolvedByEmail || actorEmail;
      existing.resolvedByName = existing.resolvedByName || actorName;
    } else {
      existing.resolvedAt = null;
      existing.resolvedByEmail = '';
      existing.resolvedByName = '';
    }

    existing.activityLog.push({
      actorEmail,
      actorName,
      actorRole,
      action: `Moved to ${nextStatus}`,
      note: String(req.body?.note || '').trim(),
      createdAt: new Date(),
    });

    await existing.save();

    publishQmsEvent({
      scope: 'complaints',
      action: 'status',
      entityId: existing._id,
      actorEmail,
    });

    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

export async function routeComplaintToDepartment(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid complaint ID.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);
    if (!['QC Manager', 'Administration'].includes(actorRole)) {
      return res.status(403).json({
        error: 'Access denied: only QC Manager or Administration can route complaints to departments.',
      });
    }

    const existing = await Complaint.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Complaint record not found.' });
    }

    const department = String(req.body?.department || '').trim();
    const assignedToEmail = normalizeEmail(req.body?.assignedToEmail || '');
    const assignedToName = String(req.body?.assignedToName || '').trim();
    const instructionNote = String(req.body?.instructionNote || '').trim();

    if (!department) {
      return res.status(400).json({ error: 'Select a target department to route this complaint.' });
    }
    if (!assignedToEmail && !assignedToName) {
      return res.status(400).json({ error: 'Select the allotted user from that department.' });
    }

    const mappedStatus = COMPLAINT_STATUSES.includes(department)
      ? department
      : existing.status === 'Registered'
        ? 'Under Investigation'
        : existing.status;

    existing.status = mappedStatus;
    existing.assignedToEmail = assignedToEmail;
    existing.assignedToName = assignedToName || assignedToEmail;
    existing.departmentRoutes = existing.departmentRoutes || [];
    existing.departmentRoutes.push({
      department,
      assignedToEmail,
      assignedToName: assignedToName || assignedToEmail,
      assignedByEmail: actorEmail,
      assignedByName: actorName,
      instructionNote,
      assignedAt: new Date(),
      status: 'Pending Report',
    });

    existing.activityLog.push({
      actorEmail,
      actorName,
      actorRole,
      action: `Moved to ${department} (Allotted: ${assignedToName || assignedToEmail})`,
      note: instructionNote,
      createdAt: new Date(),
    });

    await existing.save();

    publishQmsEvent({
      scope: 'complaints',
      action: 'department-route',
      entityId: existing._id,
      actorEmail,
    });

    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

export async function submitComplaintDepartmentReport(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid complaint ID.' });
    }

    const existing = await Complaint.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Complaint record not found.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);

    const routeId = String(req.body?.routeId || '').trim();
    const reportText = String(req.body?.reportText || '').trim();
    const comments = String(req.body?.comments || '').trim();

    if (!reportText) {
      return res.status(400).json({ error: 'Enter Department Report details before submitting.' });
    }
    if (!comments) {
      return res.status(400).json({ error: 'Enter Comments / Implementation Notes before submitting.' });
    }

    const routes = Array.isArray(existing.departmentRoutes) ? existing.departmentRoutes : [];
    const targetRoute = routeId
      ? routes.find((r) => String(r._id) === routeId)
      : [...routes].reverse().find((r) => normalizeEmail(r.assignedToEmail) === actorEmail) ||
        routes[routes.length - 1];

    if (!targetRoute) {
      return res.status(404).json({ error: 'Department assignment route not found.' });
    }

    const isAllottedUser =
      Boolean(actorEmail) && normalizeEmail(targetRoute.assignedToEmail) === actorEmail;
    const isManagerOrAdmin = ['QC Manager', 'Administration'].includes(actorRole);
    if (!isAllottedUser && !isManagerOrAdmin) {
      return res.status(403).json({
        error: `Only ${targetRoute.assignedToName || targetRoute.assignedToEmail} or QC Manager can submit this department report.`,
      });
    }

    targetRoute.reportText = reportText;
    targetRoute.comments = comments;
    targetRoute.status = 'Completed';
    targetRoute.submittedByEmail = actorEmail;
    targetRoute.submittedByName = actorName;
    targetRoute.submittedAt = new Date();

    existing.activityLog.push({
      actorEmail,
      actorName,
      actorRole,
      action: `${targetRoute.department} Report & Comments Submitted`,
      note: `${reportText} — ${comments}`.slice(0, 2000),
      createdAt: new Date(),
    });

    await existing.save();

    publishQmsEvent({
      scope: 'complaints',
      action: 'department-report',
      entityId: existing._id,
      actorEmail,
    });

    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

export async function deleteComplaint(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid complaint ID.' });
    }

    const existing = await Complaint.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Complaint record not found.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorRole = resolveUserRole(actorEmail, req.user?.role);
    if (actorRole !== 'Administration') {
      return res.status(403).json({
        error: 'Access denied: only Administration can delete Field Complaints.',
      });
    }

    await existing.deleteOne();
    publishQmsEvent({ scope: 'complaints', action: 'delete', entityId: existing._id, actorEmail });
    return res.json({ deleted: true });
  } catch (error) {
    return next(error);
  }
}
