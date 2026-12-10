import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { ensureDBConnected } from '../config/db.js';
import {
  getPermissionsForRole,
  normalizeEmail,
  resolveUserRole,
} from '../config/rbac.js';
import { User } from '../models/User.js';
import { signAuthToken } from '../middleware/auth.js';
import { ensureRbacConfigLoaded } from './rbacController.js';
import {
  parseDeviceInfo,
  recordAuditLog,
  resolveClientIp,
} from '../utils/auditLogger.js';
import {
  emitConcurrentLoginAlert,
  emitPresenceUpdate,
  getActiveSessionsForEmail,
} from '../utils/socketServer.js';

function getGoogleClientId() {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  if (!clientId || clientId.includes('<') || clientId.includes('your-')) {
    return '';
  }
  return clientId;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) {
    return false;
  }
  const [salt, originalHex] = storedHash.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, original);
}

export function serializeUser(userDoc, provider = 'password', hasPasswordOverride) {
  const role = resolveUserRole(userDoc.email, userDoc.role);
  const hasPassword =
    typeof hasPasswordOverride === 'boolean'
      ? hasPasswordOverride
      : Boolean(userDoc.passwordHash);

  return {
    id: userDoc._id ? userDoc._id.toString() : userDoc.id,
    email: normalizeEmail(userDoc.email),
    name: userDoc.name,
    picture: userDoc.picture || '',
    role,
    designation: userDoc.designation || '',
    dateOfJoining: userDoc.dateOfJoining || null,
    lastLoginAt: userDoc.lastLoginAt || null,
    hasPassword,
    authMethods: {
      emailPassword: true,
      googleOAuth: true,
    },
    provider,
    permissions: getPermissionsForRole(role),
  };
}

export function getAuthConfig(req, res) {
  const googleClientId = getGoogleClientId();
  res.json({
    data: {
      googleClientId,
      oauthConfigured: Boolean(googleClientId),
    },
  });
}

export async function loginWithPassword(req, res, next) {
  try {
    if (!(await ensureDBConnected())) {
      return res.status(503).json({
        error: 'MongoDB is disconnected. Connect MongoDB before signing in with email/password.',
      });
    }
    await ensureRbacConfigLoaded();

    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password || '';

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const userDoc = await User.findOne({ email }).select('+passwordHash');
    const ipAddress = resolveClientIp(req);
    const userAgent = req.headers?.['user-agent'] || '';
    const device = parseDeviceInfo(userAgent);

    if (!userDoc) {
      await recordAuditLog({
        email,
        eventType: 'LOGIN_FAILED',
        authMethod: 'password',
        ipAddress,
        userAgent,
        device,
        status: 'Failed',
        details: 'Failed password login attempt (unknown email).',
      });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (!userDoc.passwordHash) {
      await recordAuditLog({
        userId: userDoc._id?.toString(),
        email: userDoc.email,
        name: userDoc.name,
        role: userDoc.role,
        eventType: 'LOGIN_FAILED',
        authMethod: 'password',
        ipAddress,
        userAgent,
        device,
        status: 'Failed',
        details: 'Login failed: no password configured for this account.',
      });
      return res.status(401).json({
        error:
          'No password set for this account yet. Sign in with Google and set a password in the topbar.',
      });
    }
    if (!verifyPassword(password, userDoc.passwordHash)) {
      await recordAuditLog({
        userId: userDoc._id?.toString(),
        email: userDoc.email,
        name: userDoc.name,
        role: userDoc.role,
        eventType: 'LOGIN_FAILED',
        authMethod: 'password',
        ipAddress,
        userAgent,
        device,
        status: 'Failed',
        details: 'Failed password login attempt (incorrect password).',
      });
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const sessionId = crypto.randomUUID();
    const existingActiveSockets = getActiveSessionsForEmail(userDoc.email);
    const hasExistingSession =
      existingActiveSockets.length > 0 || Boolean(userDoc.activeSessionId);
    const previousDevice =
      existingActiveSockets[0]?.device || userDoc.activeSessionDevice || '';
    const previousIp = existingActiveSockets[0]?.ipAddress || userDoc.activeSessionIp || '';

    userDoc.role = resolveUserRole(userDoc.email, userDoc.role);
    userDoc.authMethods = { emailPassword: true, googleOAuth: true };
    userDoc.lastLoginAt = new Date();
    userDoc.activeSessionId = sessionId;
    userDoc.activeSessionIp = ipAddress;
    userDoc.activeSessionDevice = device;
    await userDoc.save();

    const user = serializeUser(userDoc, 'password', true);
    const token = signAuthToken(user, sessionId);

    await recordAuditLog({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      eventType: 'LOGIN',
      authMethod: 'password',
      sessionId,
      ipAddress,
      userAgent,
      device,
      status: 'Success',
      details: `Signed in via Email & Password (${device}).`,
    });

    let concurrentSessionAlert = null;
    if (hasExistingSession) {
      emitConcurrentLoginAlert({
        email: user.email,
        newSessionId: sessionId,
        newIp: ipAddress,
        newDevice: device,
        actorName: user.name,
      });
      await recordAuditLog({
        userId: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        eventType: 'CONCURRENT_LOGIN_ALERT',
        authMethod: 'password',
        sessionId,
        ipAddress,
        userAgent,
        device,
        status: 'Warning',
        details: `Concurrent login detected: account was already active on ${previousDevice || 'another session'} (${previousIp || 'unknown IP'}).`,
        metadata: { previousDevice, previousIp },
      });
      concurrentSessionAlert = {
        active: true,
        previousDevice: previousDevice || 'Another device/browser',
        previousIp: previousIp || 'Unknown IP',
        message: `Notice: This account (${user.email}) is already logged in on ${previousDevice || 'another session'}${previousIp ? ` (${previousIp})` : ''}.`,
      };
    }

    return res.json({ data: { token, user, concurrentSessionAlert } });
  } catch (error) {
    return next(error);
  }
}

export async function loginWithGoogle(req, res, next) {
  try {
    const googleClientId = getGoogleClientId();
    if (!googleClientId) {
      return res.status(503).json({
        error: 'Google OAuth is not configured. Set GOOGLE_CLIENT_ID in .env.',
      });
    }

    const { credential, accessToken } = req.body || {};
    if (!credential && !accessToken) {
      return res.status(400).json({ error: 'Missing Google credential or access token.' });
    }

    const client = new OAuth2Client(googleClientId);
    let payload;

    if (credential) {
      const ticket = await client.verifyIdToken({
        idToken: credential,
        audience: googleClientId,
      });
      payload = ticket.getPayload();
    } else {
      const tokenInfo = await client.getTokenInfo(accessToken);
      const tokenAudience = tokenInfo.aud || tokenInfo.azp;
      if (tokenAudience && tokenAudience !== googleClientId) {
        return res.status(401).json({ error: 'Google access token audience mismatch.' });
      }
      const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!userInfoRes.ok) {
        return res.status(401).json({ error: 'Unable to verify Google user profile.' });
      }
      payload = await userInfoRes.json();
    }

    if (!payload?.email) {
      return res.status(401).json({ error: 'Google account did not provide a verified email.' });
    }

    const email = normalizeEmail(payload.email);
    const defaultName = payload.name || email.split('@')[0];
    const ipAddress = resolveClientIp(req);
    const userAgent = req.headers?.['user-agent'] || '';
    const device = parseDeviceInfo(userAgent);
    const sessionId = crypto.randomUUID();
    let userPayload;
    let hasExistingSession = getActiveSessionsForEmail(email).length > 0;
    let previousDevice = getActiveSessionsForEmail(email)[0]?.device || '';
    let previousIp = getActiveSessionsForEmail(email)[0]?.ipAddress || '';

    if (await ensureDBConnected()) {
      await ensureRbacConfigLoaded();
      const existing = await User.findOne({ email }).select('+passwordHash');
      if (existing) {
        if (!hasExistingSession && existing.activeSessionId) {
          hasExistingSession = true;
          previousDevice = existing.activeSessionDevice || '';
          previousIp = existing.activeSessionIp || '';
        }
        existing.googleId = payload.sub;
        existing.name = payload.name || existing.name;
        existing.picture = payload.picture || existing.picture;
        existing.role = resolveUserRole(email, existing.role);
        existing.authMethods = { emailPassword: true, googleOAuth: true };
        existing.lastLoginAt = new Date();
        existing.activeSessionId = sessionId;
        existing.activeSessionIp = ipAddress;
        existing.activeSessionDevice = device;
        const saved = await existing.save();
        userPayload = serializeUser(saved, 'google', Boolean(saved.passwordHash));
      } else {
        const created = await User.create({
          googleId: payload.sub,
          email,
          name: defaultName,
          picture: payload.picture || '',
          role: resolveUserRole(email),
          authMethods: { emailPassword: true, googleOAuth: true },
          lastLoginAt: new Date(),
          activeSessionId: sessionId,
          activeSessionIp: ipAddress,
          activeSessionDevice: device,
        });
        userPayload = serializeUser(created, 'google', false);
      }
    } else {
      const role = resolveUserRole(email);
      userPayload = {
        id: payload.sub,
        email,
        name: defaultName,
        picture: payload.picture || '',
        role,
        hasPassword: false,
        authMethods: { emailPassword: true, googleOAuth: true },
        provider: 'google',
        permissions: getPermissionsForRole(role),
      };
    }

    const token = signAuthToken(userPayload, sessionId);
    await recordAuditLog({
      userId: userPayload.id,
      email: userPayload.email,
      name: userPayload.name,
      role: userPayload.role,
      eventType: 'LOGIN',
      authMethod: 'google',
      sessionId,
      ipAddress,
      userAgent,
      device,
      status: 'Success',
      details: `Signed in via Google OAuth (${device}).`,
    });

    let concurrentSessionAlert = null;
    if (hasExistingSession) {
      emitConcurrentLoginAlert({
        email: userPayload.email,
        newSessionId: sessionId,
        newIp: ipAddress,
        newDevice: device,
        actorName: userPayload.name,
      });
      await recordAuditLog({
        userId: userPayload.id,
        email: userPayload.email,
        name: userPayload.name,
        role: userPayload.role,
        eventType: 'CONCURRENT_LOGIN_ALERT',
        authMethod: 'google',
        sessionId,
        ipAddress,
        userAgent,
        device,
        status: 'Warning',
        details: `Concurrent login detected: account was already active on ${previousDevice || 'another session'} (${previousIp || 'unknown IP'}).`,
        metadata: { previousDevice, previousIp },
      });
      concurrentSessionAlert = {
        active: true,
        previousDevice: previousDevice || 'Another device/browser',
        previousIp: previousIp || 'Unknown IP',
        message: `Notice: This account (${userPayload.email}) is already logged in on ${previousDevice || 'another session'}${previousIp ? ` (${previousIp})` : ''}.`,
      };
    }

    return res.json({ data: { token, user: userPayload, concurrentSessionAlert } });
  } catch (error) {
    if (error.message?.toLowerCase().includes('token') || error.message?.toLowerCase().includes('invalid')) {
      return res.status(401).json({ error: 'Invalid or expired Google token.' });
    }
    return next(error);
  }
}

export async function setMyPassword(req, res, next) {
  try {
    if (!(await ensureDBConnected())) {
      return res.status(503).json({
        error: 'MongoDB must be connected to set or update your password.',
      });
    }

    const newPassword = req.body?.newPassword || '';
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const email = normalizeEmail(req.user.email);
    const userDoc = await User.findOneAndUpdate(
      { email },
      {
        email,
        name: req.user.name || email.split('@')[0],
        picture: req.user.picture || '',
        role: resolveUserRole(email, req.user.role),
        passwordHash: hashPassword(newPassword),
        authMethods: { emailPassword: true, googleOAuth: true },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    const user = serializeUser(userDoc, req.user.provider, true);
    const token = signAuthToken(user, req.user.sessionId || crypto.randomUUID());
    await recordAuditLog({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      eventType: 'PASSWORD_CHANGED',
      authMethod: req.user.provider || 'jwt',
      sessionId: req.user.sessionId || '',
      ipAddress: resolveClientIp(req),
      userAgent: req.headers?.['user-agent'] || '',
      status: 'Success',
      details: 'Account password updated.',
    });
    return res.json({ data: { token, user }, message: 'Email & password login enabled.' });
  } catch (error) {
    return next(error);
  }
}

export async function logoutSession(req, res) {
  const email = normalizeEmail(req.user?.email || '');
  const sessionId = req.user?.sessionId || '';
  const ipAddress = resolveClientIp(req);
  const userAgent = req.headers?.['user-agent'] || '';
  const device = parseDeviceInfo(userAgent);

  if (email && (await ensureDBConnected())) {
    try {
      const userDoc = await User.findOne({ email });
      if (userDoc) {
        if (!sessionId || !userDoc.activeSessionId || userDoc.activeSessionId === sessionId) {
          userDoc.activeSessionId = '';
          userDoc.activeSessionIp = '';
          userDoc.activeSessionDevice = '';
        }
        userDoc.lastLogoutAt = new Date();
        await userDoc.save();
      }
    } catch {
      // Non-fatal logout cleanup
    }
  }

  await recordAuditLog({
    userId: req.user?.id || '',
    email,
    name: req.user?.name || '',
    role: req.user?.role || '',
    eventType: 'LOGOUT',
    authMethod: req.user?.provider || 'jwt',
    sessionId,
    ipAddress,
    userAgent,
    device,
    status: 'Success',
    details: `Signed out (${device}).`,
  });

  emitPresenceUpdate();
  return res.json({ message: 'Signed out successfully.' });
}

export function getCurrentUser(req, res) {
  res.json({ data: { user: req.user } });
}
