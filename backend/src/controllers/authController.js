import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { ensureDBConnected } from '../config/db.js';
import {
  getPermissionsForRole,
  normalizeEmail,
  PRIMARY_ADMIN_EMAIL,
  resolveUserRole,
} from '../config/rbac.js';
import { User } from '../models/User.js';
import { signAuthToken } from '../middleware/auth.js';
import { ensureRbacConfigLoaded } from './rbacController.js';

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
    if (!userDoc) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (!userDoc.passwordHash) {
      return res.status(401).json({
        error:
          'No password set for this account yet. Sign in with Google and set a password in the topbar.',
      });
    }
    if (!verifyPassword(password, userDoc.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    userDoc.role = resolveUserRole(userDoc.email, userDoc.role);
    userDoc.authMethods = { emailPassword: true, googleOAuth: true };
    userDoc.lastLoginAt = new Date();
    await userDoc.save();

    const user = serializeUser(userDoc, 'password', true);
    const token = signAuthToken(user);
    return res.json({ data: { token, user } });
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

    if (!(await ensureDBConnected())) {
      return res.status(503).json({
        error: 'MongoDB is disconnected. Connect MongoDB before signing in with Google.',
      });
    }

    const email = normalizeEmail(payload.email);
    const defaultName = payload.name || email.split('@')[0];
    await ensureRbacConfigLoaded();
    const existing = await User.findOne({ email }).select('+passwordHash');

    let userPayload;
    if (existing) {
      existing.googleId = payload.sub;
      existing.name = payload.name || existing.name;
      existing.picture = payload.picture || existing.picture;
      existing.role = resolveUserRole(email, existing.role);
      existing.authMethods = { emailPassword: true, googleOAuth: true };
      existing.lastLoginAt = new Date();
      const saved = await existing.save();
      userPayload = serializeUser(saved, 'google', Boolean(saved.passwordHash));
    } else if (email === PRIMARY_ADMIN_EMAIL) {
      const created = await User.create({
        googleId: payload.sub,
        email,
        name: defaultName,
        picture: payload.picture || '',
        role: resolveUserRole(email),
        authMethods: { emailPassword: true, googleOAuth: true },
        lastLoginAt: new Date(),
      });
      userPayload = serializeUser(created, 'google', false);
    } else {
      return res.status(403).json({
        error:
          'Account not authorized. Please ask an Administrator or QC Manager to create your account before signing in.',
      });
    }

    const token = signAuthToken(userPayload);
    return res.json({ data: { token, user: userPayload } });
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
        name: req.user.name || email.split('@')[0],
        picture: req.user.picture || '',
        role: resolveUserRole(email, req.user.role),
        passwordHash: hashPassword(newPassword),
        authMethods: { emailPassword: true, googleOAuth: true },
      },
      { new: true }
    );

    if (!userDoc) {
      return res.status(403).json({
        error: 'Account not found. Contact an Administrator or QC Manager.',
      });
    }

    const user = serializeUser(userDoc, req.user.provider, true);
    const token = signAuthToken(user);
    return res.json({ data: { token, user }, message: 'Email & password login enabled.' });
  } catch (error) {
    return next(error);
  }
}

export function getCurrentUser(req, res) {
  res.json({ data: { user: req.user } });
}
