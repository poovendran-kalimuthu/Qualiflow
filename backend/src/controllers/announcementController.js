import mongoose from 'mongoose';
import { normalizeEmail, resolveUserRole, ROLES } from '../config/rbac.js';
import {
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_PRIORITIES,
  Announcement,
  AnnouncementCounter,
} from '../models/Announcement.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';

function getFinancialYearCode(dateInput = new Date()) {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  const valid = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const month = valid.getMonth();
  const fullYear = valid.getFullYear();
  const startYear = (month >= 3 ? fullYear : fullYear - 1) % 100;
  const endYear = (startYear + 1) % 100;
  return `${String(startYear).padStart(2, '0')}-${String(endYear).padStart(2, '0')}`;
}

function escapeRegExp(val = '') {
  return String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function generateNextAnnouncementNumber(date = new Date()) {
  const prefix = `ANN/${getFinancialYearCode(date)}`;
  const existingCounter = await AnnouncementCounter.findById(prefix);
  if (!existingCounter) {
    const existingRows = await Announcement.find({
      announcementNumber: new RegExp(`^${escapeRegExp(prefix)}/\\d+$`),
    }).select('announcementNumber');
    let maxExisting = 0;
    for (const row of existingRows) {
      const seqPart = Number(String(row.announcementNumber || '').split('/').pop() || 0);
      if (Number.isFinite(seqPart) && seqPart > maxExisting) {
        maxExisting = seqPart;
      }
    }
    await AnnouncementCounter.findOneAndUpdate(
      { _id: prefix },
      { $setOnInsert: { seq: maxExisting } },
      { upsert: true }
    ).catch((err) => {
      if (err?.code !== 11000) throw err;
    });
  }
  const updated = await AnnouncementCounter.findByIdAndUpdate(
    prefix,
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true }
  );
  return `${prefix}/${String(updated.seq).padStart(4, '0')}`;
}

function canManageAnnouncements(user) {
  if (!user) return false;
  const role = resolveUserRole(user.email, user.role);
  return role === 'Administration' || role === 'QC Manager';
}

function isAnnouncementVisibleToUser(doc, user) {
  if (!doc || !user) return false;
  const role = resolveUserRole(user.email, user.role);
  if (role === 'Administration' || role === 'QC Manager') return true;
  if (!doc.active) return false;
  const targets = Array.isArray(doc.targetRoles) && doc.targetRoles.length > 0
    ? doc.targetRoles
    : ['All'];
  return targets.includes('All') || targets.includes(role);
}

export async function listAnnouncements(req, res, next) {
  try {
    const allDocs = await Announcement.find({}).sort({ createdAt: -1 });
    const visible = allDocs.filter((doc) => isAnnouncementVisibleToUser(doc, req.user));
    return res.json({ data: visible });
  } catch (error) {
    return next(error);
  }
}

export async function createAnnouncement(req, res, next) {
  try {
    if (!canManageAnnouncements(req.user)) {
      return res.status(403).json({
        error: 'Only QC Manager or Administration can publish announcements.',
      });
    }

    const title = String(req.body?.title || '').trim();
    const message = String(req.body?.message || '').trim();
    if (!title || !message) {
      return res.status(400).json({
        error: 'Announcement title and message are required.',
      });
    }

    const category = ANNOUNCEMENT_CATEGORIES.includes(req.body?.category)
      ? req.body.category
      : 'General Notice';
    const priority = ANNOUNCEMENT_PRIORITIES.includes(req.body?.priority)
      ? req.body.priority
      : 'Important';

    const rawTargets = Array.isArray(req.body?.targetRoles)
      ? req.body.targetRoles.map((r) => String(r || '').trim()).filter(Boolean)
      : [];
    const validTargets = rawTargets.filter((r) => r === 'All' || ROLES.includes(r));
    const targetRoles =
      validTargets.length === 0 || validTargets.includes('All')
        ? ['All']
        : Array.from(new Set(validTargets));

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);
    const announcementNumber = await generateNextAnnouncementNumber(new Date());

    const created = await Announcement.create({
      announcementNumber,
      title,
      message,
      category,
      priority,
      targetRoles,
      active: true,
      createdByEmail: actorEmail,
      createdByName: actorName,
      createdByRole: actorRole,
      acknowledgements: [],
    });

    publishQmsEvent({
      scope: 'announcements',
      action: 'create',
      entityId: created._id,
      actorEmail,
    });

    return res.status(201).json({ data: created });
  } catch (error) {
    return next(error);
  }
}

export async function acknowledgeAnnouncement(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid announcement ID.' });
    }

    const existing = await Announcement.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Announcement not found.' });
    }

    const actorEmail = normalizeEmail(req.user?.email || '');
    const actorName = String(req.user?.name || actorEmail).trim();
    const actorRole = resolveUserRole(actorEmail, req.user?.role);

    if (!actorEmail) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    if (!Array.isArray(existing.acknowledgements)) {
      existing.acknowledgements = [];
    }

    const alreadyAck = existing.acknowledgements.some(
      (a) => normalizeEmail(a.userEmail) === actorEmail
    );

    if (!alreadyAck) {
      existing.acknowledgements.push({
        userEmail: actorEmail,
        userName: actorName,
        userRole: actorRole,
        acknowledgedAt: new Date(),
      });
      await existing.save();

      publishQmsEvent({
        scope: 'announcements',
        action: 'acknowledge',
        entityId: existing._id,
        actorEmail,
      });
    }

    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

export async function updateAnnouncement(req, res, next) {
  try {
    if (!canManageAnnouncements(req.user)) {
      return res.status(403).json({
        error: 'Only QC Manager or Administration can update announcements.',
      });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid announcement ID.' });
    }
    const existing = await Announcement.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Announcement not found.' });
    }

    const title = String(req.body?.title || '').trim();
    const message = String(req.body?.message || '').trim();
    if (!title || !message) {
      return res.status(400).json({
        error: 'Announcement title and message are required.',
      });
    }

    const category = ANNOUNCEMENT_CATEGORIES.includes(req.body?.category)
      ? req.body.category
      : existing.category;
    const priority = ANNOUNCEMENT_PRIORITIES.includes(req.body?.priority)
      ? req.body.priority
      : existing.priority;

    const rawTargets = Array.isArray(req.body?.targetRoles)
      ? req.body.targetRoles.map((r) => String(r || '').trim()).filter(Boolean)
      : existing.targetRoles;
    const validTargets = rawTargets.filter((r) => r === 'All' || ROLES.includes(r));
    const targetRoles =
      validTargets.length === 0 || validTargets.includes('All')
        ? ['All']
        : Array.from(new Set(validTargets));

    existing.title = title;
    existing.message = message;
    existing.category = category;
    existing.priority = priority;
    existing.targetRoles = targetRoles;
    await existing.save();

    publishQmsEvent({
      scope: 'announcements',
      action: 'update',
      entityId: existing._id,
      actorEmail: normalizeEmail(req.user?.email || ''),
    });

    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

export async function toggleAnnouncementStatus(req, res, next) {
  try {
    if (!canManageAnnouncements(req.user)) {
      return res.status(403).json({
        error: 'Only QC Manager or Administration can update announcements.',
      });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid announcement ID.' });
    }
    const existing = await Announcement.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Announcement not found.' });
    }

    existing.active =
      typeof req.body?.active === 'boolean' ? req.body.active : !existing.active;
    await existing.save();

    publishQmsEvent({
      scope: 'announcements',
      action: 'update',
      entityId: existing._id,
      actorEmail: normalizeEmail(req.user?.email || ''),
    });

    return res.json({ data: existing });
  } catch (error) {
    return next(error);
  }
}

export async function deleteAnnouncement(req, res, next) {
  try {
    if (!canManageAnnouncements(req.user)) {
      return res.status(403).json({
        error: 'Only QC Manager or Administration can delete announcements.',
      });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid announcement ID.' });
    }
    const existing = await Announcement.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Announcement not found.' });
    }

    await existing.deleteOne();

    publishQmsEvent({
      scope: 'announcements',
      action: 'delete',
      entityId: existing._id,
      actorEmail: normalizeEmail(req.user?.email || ''),
    });

    return res.json({ deletedId: existing._id });
  } catch (error) {
    return next(error);
  }
}
