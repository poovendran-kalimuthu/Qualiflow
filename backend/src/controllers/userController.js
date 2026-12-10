import mongoose from 'mongoose';
import {
  normalizeEmail,
  PRIMARY_ADMIN_EMAIL,
  resolveUserRole,
  ROLES,
} from '../config/rbac.js';
import { User } from '../models/User.js';
import { hashPassword, serializeUser } from './authController.js';
import { publishQmsEvent } from '../utils/realtimeBus.js';

export async function listUsers(req, res, next) {
  try {
    const users = await User.find({})
      .select('+passwordHash')
      .sort({ createdAt: -1 });
    const data = users.map((u) => serializeUser(u, u.googleId ? 'google' : 'password'));
    res.json({ data, roles: ROLES });
  } catch (error) {
    next(error);
  }
}

const CREATABLE_ROLES = [
  'QC Manager',
  'QC Engineer',
  'QC Engineer Vendor Line',
  'QC Inspector',
  'Tester',
  'Customer Support Manager (CSM)',
  'Current Product Support Manager (CPSM)',
];

export async function createUser(req, res, next) {
  try {
    const email = normalizeEmail(req.body?.email);
    const name = (req.body?.name || req.body?.userName || '').trim();
    const password = req.body?.password || '';
    const requestedRole = req.body?.role;
    const designation = (req.body?.designation || '').trim();
    const rawDateOfJoining = req.body?.dateOfJoining;

    if (!name) {
      return res.status(400).json({ error: 'User name is required.' });
    }
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email is required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    if (!designation) {
      return res.status(400).json({ error: 'Designation is required.' });
    }
    const actorIsAdmin = req.user?.role === 'Administration';
    if (!actorIsAdmin && (requestedRole === 'Administration' || normalizeEmail(email) === PRIMARY_ADMIN_EMAIL)) {
      return res.status(403).json({
        error: 'Only Administration can create an Administration account.',
      });
    }
    if (
      normalizeEmail(email) !== PRIMARY_ADMIN_EMAIL &&
      !CREATABLE_ROLES.includes(requestedRole)
    ) {
      return res.status(400).json({
        error: `User role must be one of: ${CREATABLE_ROLES.join(', ')}.`,
      });
    }

    let dateOfJoining = new Date();
    if (rawDateOfJoining) {
      const parsedDate = new Date(rawDateOfJoining);
      if (Number.isNaN(parsedDate.getTime())) {
        return res.status(400).json({ error: 'Valid date of joining is required.' });
      }
      dateOfJoining = parsedDate;
    }

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: 'User with this email already exists.' });
    }

    const role = resolveUserRole(email, requestedRole);
    const created = await User.create({
      email,
      name,
      role,
      designation,
      dateOfJoining,
      passwordHash: hashPassword(password),
      authMethods: { emailPassword: true, googleOAuth: true },
      lastLoginAt: null,
    });

    publishQmsEvent({
      scope: 'users',
      action: 'create',
      entityId: created._id,
      actorEmail: normalizeEmail(req.user?.email || ''),
    });
    res.status(201).json({ data: serializeUser(created, 'password', true) });
  } catch (error) {
    next(error);
  }
}

export async function updateUserRole(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const requestedRole = req.body?.role;
    if (!ROLES.includes(requestedRole)) {
      return res.status(400).json({ error: `Invalid role. Allowed roles: ${ROLES.join(', ')}` });
    }

    const userDoc = await User.findById(req.params.id).select('+passwordHash');
    if (!userDoc) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const actorIsAdmin = req.user?.role === 'Administration';
    const targetIsAdmin =
      normalizeEmail(userDoc.email) === PRIMARY_ADMIN_EMAIL ||
      resolveUserRole(userDoc.email, userDoc.role) === 'Administration';

    if (!actorIsAdmin && (targetIsAdmin || requestedRole === 'Administration')) {
      return res.status(403).json({
        error: 'Only Administration can modify Administration accounts or assign the Administration role.',
      });
    }

    if (normalizeEmail(userDoc.email) === PRIMARY_ADMIN_EMAIL && requestedRole !== 'Administration') {
      return res.status(403).json({
        error: `${PRIMARY_ADMIN_EMAIL} is locked as Administration.`,
      });
    }

    userDoc.role = resolveUserRole(userDoc.email, requestedRole);
    await userDoc.save();
    publishQmsEvent({
      scope: 'users',
      action: 'role',
      entityId: userDoc._id,
      actorEmail: normalizeEmail(req.user?.email || ''),
    });
    return res.json({ data: serializeUser(userDoc, userDoc.googleId ? 'google' : 'password') });
  } catch (error) {
    return next(error);
  }
}

export async function updateUser(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const userDoc = await User.findById(req.params.id).select('+passwordHash');
    if (!userDoc) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const actorIsAdmin = req.user?.role === 'Administration';
    const isPrimaryAdmin = normalizeEmail(userDoc.email) === PRIMARY_ADMIN_EMAIL;
    const targetIsAdmin =
      isPrimaryAdmin || resolveUserRole(userDoc.email, userDoc.role) === 'Administration';
    const name = (req.body?.name || req.body?.userName || '').trim();
    const email = normalizeEmail(req.body?.email ?? userDoc.email);
    const designation = (req.body?.designation ?? '').trim();
    const requestedRole = req.body?.role ?? userDoc.role;
    const rawDateOfJoining = req.body?.dateOfJoining;
    const password = req.body?.password || '';

    if (!actorIsAdmin && (targetIsAdmin || requestedRole === 'Administration')) {
      return res.status(403).json({
        error: 'Only Administration can edit Administration accounts or assign the Administration role.',
      });
    }

    if (!name) {
      return res.status(400).json({ error: 'User name is required.' });
    }
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email is required.' });
    }
    if (isPrimaryAdmin && email !== PRIMARY_ADMIN_EMAIL) {
      return res.status(403).json({
        error: `${PRIMARY_ADMIN_EMAIL} email cannot be changed.`,
      });
    }
    if (!designation) {
      return res.status(400).json({ error: 'Designation is required.' });
    }
    if (!ROLES.includes(requestedRole)) {
      return res.status(400).json({ error: `Invalid role. Allowed roles: ${ROLES.join(', ')}` });
    }
    if (isPrimaryAdmin && requestedRole !== 'Administration') {
      return res.status(403).json({
        error: `${PRIMARY_ADMIN_EMAIL} is locked as Administration.`,
      });
    }
    if (password && password.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }

    if (email !== normalizeEmail(userDoc.email)) {
      const conflict = await User.findOne({ email, _id: { $ne: userDoc._id } });
      if (conflict) {
        return res.status(409).json({ error: 'Another user with this email already exists.' });
      }
      userDoc.email = email;
    }

    if (rawDateOfJoining) {
      const parsedDate = new Date(rawDateOfJoining);
      if (Number.isNaN(parsedDate.getTime())) {
        return res.status(400).json({ error: 'Valid date of joining is required.' });
      }
      userDoc.dateOfJoining = parsedDate;
    }

    userDoc.name = name;
    userDoc.designation = designation;
    userDoc.role = resolveUserRole(userDoc.email, requestedRole);
    if (password) {
      userDoc.passwordHash = hashPassword(password);
    }
    userDoc.authMethods = { emailPassword: true, googleOAuth: true };

    await userDoc.save();
    publishQmsEvent({
      scope: 'users',
      action: 'update',
      entityId: userDoc._id,
      actorEmail: normalizeEmail(req.user?.email || ''),
    });
    return res.json({ data: serializeUser(userDoc, userDoc.googleId ? 'google' : 'password') });
  } catch (error) {
    return next(error);
  }
}

export async function deleteUser(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const userDoc = await User.findById(req.params.id);
    if (!userDoc) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (normalizeEmail(userDoc.email) === PRIMARY_ADMIN_EMAIL) {
      return res.status(403).json({ error: 'Primary Administration account cannot be deleted.' });
    }
    if (
      req.user?.role !== 'Administration' &&
      resolveUserRole(userDoc.email, userDoc.role) === 'Administration'
    ) {
      return res.status(403).json({ error: 'Only Administration can remove Administration accounts.' });
    }
    if (userDoc._id.toString() === req.user.id) {
      return res.status(400).json({ error: 'You cannot delete your own active session account.' });
    }

    await userDoc.deleteOne();
    publishQmsEvent({
      scope: 'users',
      action: 'delete',
      entityId: userDoc._id,
      actorEmail: normalizeEmail(req.user?.email || ''),
    });
    return res.json({ message: 'User removed.' });
  } catch (error) {
    return next(error);
  }
}
