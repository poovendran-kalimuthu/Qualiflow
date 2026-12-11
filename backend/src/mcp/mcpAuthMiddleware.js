import { getDBStatus } from '../config/db.js';
import { getPermissionsForRole, normalizeEmail, resolveUserRole } from '../config/rbac.js';
import { ensureRbacConfigLoaded } from '../controllers/rbacController.js';
import { McpConnection } from '../models/McpConnection.js';
import { McpToolSettings } from '../models/McpToolSettings.js';
import { User } from '../models/User.js';
import { getMcpBaseUrl, verifyMcpAccessToken } from './mcpSecurity.js';

export async function getOrCreateMcpSettings(organizationId = 'default') {
  let doc = await McpToolSettings.findOne({ organizationId });
  if (!doc) {
    doc = await McpToolSettings.create({ organizationId });
  }
  return doc;
}

function sendUnauthorized(res, baseUrl, message = 'Valid MCP OAuth bearer token required.') {
  res.setHeader(
    'WWW-Authenticate',
    `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource", error="invalid_token"`
  );
  return res.status(401).json({
    jsonrpc: '2.0',
    error: {
      code: -32001,
      message,
    },
    id: null,
  });
}

export async function requireMcpAuth(req, res, next) {
  const baseUrl = getMcpBaseUrl(req);

  // Strictly accept bearer token via Authorization header only (never query string)
  if (req.query?.token || req.query?.access_token) {
    return sendUnauthorized(
      res,
      baseUrl,
      'Query-string tokens are prohibited on MCP endpoints. Use Authorization: Bearer header.'
    );
  }

  const header = String(req.headers.authorization || '').trim();
  const [scheme, token] = header.split(/\s+/);
  if (scheme !== 'Bearer' || !token) {
    return sendUnauthorized(res, baseUrl, 'Missing Authorization: Bearer token.');
  }

  try {
    const expectedAudience = `${baseUrl}/mcp`;
    const decoded = verifyMcpAccessToken(token, {
      issuer: baseUrl,
      audience: expectedAudience,
    });

    if (getDBStatus() !== 'connected') {
      return res.status(503).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Database unavailable.' },
        id: null,
      });
    }

    const organizationId = String(decoded.org || 'default').trim();
    const connection = await McpConnection.findOne({
      connectionId: decoded.cid,
      organizationId,
    });

    if (!connection || connection.status !== 'active') {
      return sendUnauthorized(res, baseUrl, 'MCP connection has been revoked or disconnected.');
    }

    if (connection.expiresAt && connection.expiresAt.getTime() < Date.now()) {
      connection.status = 'expired';
      await connection.save().catch(() => {});
      return sendUnauthorized(res, baseUrl, 'MCP connection has expired. Please reconnect.');
    }

    const dbUser = await User.findById(decoded.sub);
    if (!dbUser) {
      return sendUnauthorized(res, baseUrl, 'Authenticated Qualiflow user no longer exists.');
    }

    await ensureRbacConfigLoaded();
    const email = normalizeEmail(dbUser.email);
    const role = resolveUserRole(email, dbUser.role);
    const permissions = getPermissionsForRole(role);
    const settings = await getOrCreateMcpSettings(organizationId);

    const scopes = String(decoded.scope || '')
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    // Non-blocking lastUsedAt update
    McpConnection.updateOne(
      { _id: connection._id },
      { $set: { lastUsedAt: new Date(), userRole: role, userName: dbUser.name } }
    ).catch(() => {});

    req.mcpAuth = {
      organizationId,
      baseUrl,
      scopes,
      connection,
      settings,
      user: {
        id: dbUser._id.toString(),
        email,
        name: dbUser.name,
        role,
        permissions,
      },
    };
    return next();
  } catch (err) {
    return sendUnauthorized(res, baseUrl, err?.message || 'Invalid or expired MCP access token.');
  }
}
