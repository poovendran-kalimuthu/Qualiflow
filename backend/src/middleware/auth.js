import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { getDBStatus } from '../config/db.js';
import { getPermissionsForRole, normalizeEmail, resolveUserRole } from '../config/rbac.js';
import { ensureRbacConfigLoaded } from '../controllers/rbacController.js';
import { User } from '../models/User.js';

const FALLBACK_SECRET = 'qualiflow-dev-jwt-secret-change-in-production';

export function getJwtSecret() {
  return process.env.JWT_SECRET || FALLBACK_SECRET;
}

export function verifyAuthToken(token) {
  return jwt.verify(token, getJwtSecret());
}

export function signAuthToken(user, sessionId = crypto.randomUUID()) {
  const role = resolveUserRole(user.email, user.role);
  return jwt.sign(
    {
      sub: user.id || user._id?.toString(),
      email: normalizeEmail(user.email),
      name: user.name,
      picture: user.picture || '',
      role,
      provider: user.provider || 'google',
      jti: sessionId,
    },
    getJwtSecret(),
    { expiresIn: '7d' }
  );
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, headerToken] = header.split(' ');
  const queryToken = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
  const token = scheme === 'Bearer' && headerToken ? headerToken : queryToken;
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const email = normalizeEmail(decoded.email);
    let role = resolveUserRole(email, decoded.role);
    let name = decoded.name;
    let picture = decoded.picture || '';
    let hasPassword = Boolean(decoded.hasPassword);
    let id = decoded.sub;

    if (getDBStatus() === 'connected') {
      await ensureRbacConfigLoaded();
      if (email) {
        try {
          const dbUser = await User.findOne({ email }).select('+passwordHash');
          if (dbUser) {
            role = resolveUserRole(dbUser.email, dbUser.role);
            if (dbUser.role !== role) {
              dbUser.role = role;
              await dbUser.save();
            }
            id = dbUser._id.toString();
            name = dbUser.name;
            picture = dbUser.picture || '';
            hasPassword = Boolean(dbUser.passwordHash);
          }
        } catch (dbErr) {
          console.warn(`[Qualiflow Auth] Non-fatal user sync error: ${dbErr.message}`);
        }
      }
    }

    req.user = {
      id,
      email,
      name,
      picture,
      role,
      hasPassword,
      provider: decoded.provider || 'google',
      sessionId: decoded.jti || '',
      permissions: getPermissionsForRole(role),
    };
    return next();
  } catch {
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
}

export function requirePermission(resource, action) {
  return (req, res, next) => {
    const permissions = req.user?.permissions || getPermissionsForRole(req.user?.role);
    const resourcePerms = permissions?.[resource];

    if (!resourcePerms || !resourcePerms[action]) {
      return res.status(403).json({
        error: `Access denied: role "${req.user?.role || 'Unknown'}" cannot ${action} ${resource}.`,
      });
    }

    if (
      action === 'update' &&
      req.body?.status &&
      Array.isArray(resourcePerms.allowedStatuses) &&
      !resourcePerms.allowedStatuses.includes(req.body.status)
    ) {
      return res.status(403).json({
        error: `Access denied: role "${req.user?.role}" cannot set ${resource} status to "${req.body.status}".`,
      });
    }

    return next();
  };
}
