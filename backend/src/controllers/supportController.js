import mongoose from 'mongoose';
import { normalizeEmail, resolveUserRole } from '../config/rbac.js';
import {
  SUPPORT_AUDIENCES,
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
  SupportCounter,
  SupportTicket,
} from '../models/SupportTicket.js';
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

async function generateNextTicketNumber(date = new Date()) {
  const prefix = `SUP/${getFinancialYearCode(date)}`;
  const existingCounter = await SupportCounter.findById(prefix);
  if (!existingCounter) {
    const existingTickets = await SupportTicket.find({
      ticketNumber: new RegExp(`^${escapeRegExp(prefix)}/\\d+$`),
    }).select('ticketNumber');
    let maxExisting = 0;
    for (const row of existingTickets) {
      const seqPart = Number(String(row.ticketNumber || '').split('/').pop() || 0);
      if (Number.isFinite(seqPart) && seqPart > maxExisting) {
        maxExisting = seqPart;
      }
    }
    await SupportCounter.findOneAndUpdate(
      { _id: prefix },
      { $setOnInsert: { seq: maxExisting } },
      { upsert: true }
    ).catch((err) => {
      if (err?.code !== 11000) throw err;
    });
  }
  const updated = await SupportCounter.findByIdAndUpdate(
    prefix,
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true }
  );
  return `${prefix}/${String(updated.seq).padStart(4, '0')}`;
}

function canViewTicket(ticket, user) {
  if (!ticket || !user) return false;
  const role = resolveUserRole(user.email, user.role);
  if (role === 'Administration') return true;
  const email = normalizeEmail(user.email);
  if (normalizeEmail(ticket.createdByEmail) === email) return true;
  if (normalizeEmail(ticket.assignedToEmail) === email) return true;
  return ticket.audience === 'Team';
}

function canManageTicketStatus(ticket, user) {
  if (!ticket || !user) return false;
  const role = resolveUserRole(user.email, user.role);
  if (role === 'Administration') return true;
  if (role === 'QC Manager' && ticket.audience === 'Team') return true;
  return false;
}

export async function listSupportTickets(req, res, next) {
  try {
    const role = resolveUserRole(req.user?.email, req.user?.role);
    const email = normalizeEmail(req.user?.email);

    let filter = {};
    if (role !== 'Administration') {
      filter = {
        $or: [
          { createdByEmail: email },
          { assignedToEmail: email },
          { audience: 'Team' },
        ],
      };
    }

    const items = await SupportTicket.find(filter).sort({ updatedAt: -1, createdAt: -1 });
    return res.json({ data: items });
  } catch (error) {
    return next(error);
  }
}

export async function createSupportTicket(req, res, next) {
  try {
    const subject = String(req.body?.subject || '').trim();
    const description = String(req.body?.description || '').trim();
    const category = SUPPORT_CATEGORIES.includes(req.body?.category)
      ? req.body.category
      : 'Task / Inspection Workflow';
    const priority = SUPPORT_PRIORITIES.includes(req.body?.priority)
      ? req.body.priority
      : 'Medium';
    const audience = SUPPORT_AUDIENCES.includes(req.body?.audience)
      ? req.body.audience
      : 'Administration';
    const linkedRef = String(req.body?.linkedRef || '').trim().slice(0, 80);

    if (!subject || !description) {
      return res.status(400).json({
        error: 'Subject and description are required to submit a support ticket.',
      });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);
    const ticketNumber = await generateNextTicketNumber(new Date());

    const created = await SupportTicket.create({
      ticketNumber,
      subject,
      description,
      category,
      priority,
      audience,
      status: 'Open',
      linkedRef,
      createdByEmail: actorEmail,
      createdByName: actorName,
      createdByRole: actorRole,
      replies: [],
    });

    publishQmsEvent({
      scope: 'support',
      action: 'create',
      entityId: created._id,
      actorEmail,
    });

    return res.status(201).json({ data: created });
  } catch (error) {
    return next(error);
  }
}

export async function replySupportTicket(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }

    const existing = await SupportTicket.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Support ticket not found.' });
    }

    if (!canViewTicket(existing, req.user)) {
      return res.status(403).json({
        error: 'Access denied: you cannot reply to this support ticket.',
      });
    }

    const message = String(req.body?.message || '').trim();
    if (!message) {
      return res.status(400).json({ error: 'Reply message cannot be empty.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);

    existing.replies.push({
      authorEmail: actorEmail,
      authorName: actorName,
      authorRole: actorRole,
      message,
      isResolutionNote: Boolean(req.body?.isResolutionNote && canManageTicketStatus(existing, req.user)),
      createdAt: new Date(),
    });

    if (canManageTicketStatus(existing, req.user) && existing.status === 'Open') {
      existing.status = 'In Progress';
      if (!existing.assignedToEmail) {
        existing.assignedToEmail = actorEmail;
        existing.assignedToName = actorName;
      }
    }

    await existing.save();

    publishQmsEvent({
      scope: 'support',
      action: 'reply',
      entityId: existing._id,
      actorEmail,
    });

    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

export async function updateSupportTicketStatus(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid ticket ID.' });
    }

    const existing = await SupportTicket.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Support ticket not found.' });
    }

    const nextStatus = String(req.body?.status || '').trim();
    if (!SUPPORT_STATUSES.includes(nextStatus)) {
      return res.status(400).json({ error: `Invalid ticket status "${nextStatus}".` });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);
    const isCreator = normalizeEmail(existing.createdByEmail) === actorEmail;
    const isManagerOrAdmin = canManageTicketStatus(existing, req.user);

    if (!isManagerOrAdmin && !(isCreator && (nextStatus === 'Closed' || nextStatus === 'Open'))) {
      return res.status(403).json({
        error: 'Access denied: only Administration or Team Lead can change ticket status.',
      });
    }

    existing.status = nextStatus;
    if (isManagerOrAdmin && !existing.assignedToEmail) {
      existing.assignedToEmail = actorEmail;
      existing.assignedToName = actorName;
    }

    const note = String(req.body?.note || '').trim();
    if (note) {
      existing.replies.push({
        authorEmail: actorEmail,
        authorName: actorName,
        authorRole: actorRole,
        message: note,
        isResolutionNote: nextStatus === 'Resolved' || nextStatus === 'Closed',
        createdAt: new Date(),
      });
    }

    if (nextStatus === 'Resolved' || nextStatus === 'Closed') {
      existing.resolvedAt = existing.resolvedAt || new Date();
      existing.resolvedByEmail = existing.resolvedByEmail || actorEmail;
      existing.resolvedByName = existing.resolvedByName || actorName;
    } else if (nextStatus === 'Open' || nextStatus === 'In Progress') {
      existing.resolvedAt = null;
      existing.resolvedByEmail = '';
      existing.resolvedByName = '';
    }

    await existing.save();

    publishQmsEvent({
      scope: 'support',
      action: 'status',
      entityId: existing._id,
      actorEmail,
    });

    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}
