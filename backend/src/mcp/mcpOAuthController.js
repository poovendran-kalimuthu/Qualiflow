import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { ensureDBConnected } from '../config/db.js';
import { getPermissionsForRole, normalizeEmail, resolveUserRole } from '../config/rbac.js';
import { verifyPassword } from '../controllers/authController.js';
import { ensureRbacConfigLoaded } from '../controllers/rbacController.js';
import { McpAuthCode, McpOAuthClient } from '../models/McpOAuth.js';
import { McpConnection } from '../models/McpConnection.js';
import { User } from '../models/User.js';
import { getOrCreateMcpSettings } from './mcpAuthMiddleware.js';
import { MCP_SCOPES } from './mcpPermissions.js';
import {
  getMcpBaseUrl,
  getMcpJwtSecret,
  sha256Base64Url,
  sha256Hex,
  signMcpAccessToken,
  verifyMcpAccessToken,
} from './mcpSecurity.js';

function escapeHtml(val = '') {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isAllowedRedirectUri(rawUri) {
  try {
    const parsed = new URL(String(rawUri || '').trim());
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(parsed.hostname.toLowerCase())
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function parseRequestedScopes(rawScope = '') {
  const requested = String(rawScope || '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter((s) => MCP_SCOPES.includes(s));
  return requested.length > 0 ? Array.from(new Set(requested)) : ['qms:read'];
}

function signConsentCsrf(payload) {
  return jwt.sign({ ...payload, purpose: 'mcp_oauth_csrf' }, getMcpJwtSecret(), {
    expiresIn: '10m',
  });
}

function verifyConsentCsrf(token) {
  const decoded = jwt.verify(token, getMcpJwtSecret());
  if (decoded?.purpose !== 'mcp_oauth_csrf') {
    throw new Error('Invalid consent session.');
  }
  return decoded;
}

function buildRedirectWithParams(baseUri, params) {
  const target = new URL(baseUri);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      target.searchParams.set(k, String(v));
    }
  }
  return target.toString();
}

function renderConsentHtml({
  baseUrl,
  clientName,
  clientId,
  redirectUri,
  state,
  codeChallenge,
  codeChallengeMethod,
  scopes,
  resource,
  csrfToken,
  googleClientId,
  error = '',
}) {
  const scopeLabels = {
    'qms:read': 'Read permitted QMS records (IIR, NCR, GRN, DRN, Supplier & Automation status)',
    'qms:reports': 'Generate authorized QMS PDF & Excel reports',
    'qms:automation': 'Trigger & archive QMS reports to Google Drive (Admin / QC Manager only)',
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Authorize ChatGPT Connector — Qualiflow QMS</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px; display: flex; min-height: 100vh; align-items: center; justify-content: center; }
    .card { width: 100%; max-width: 440px; background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 28px; box-shadow: 0 12px 30px rgba(15, 23, 42, 0.06); }
    .badge { display: inline-block; font-size: 11px; font-weight: 600; color: #1d4ed8; background: #eff6ff; border: 1px solid #bfdbfe; padding: 3px 9px; border-radius: 999px; margin-bottom: 10px; }
    h1 { font-size: 1.2rem; margin: 0 0 6px 0; }
    .sub { font-size: 0.86rem; color: #475569; margin: 0 0 18px 0; line-height: 1.45; }
    .err { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; padding: 10px 12px; border-radius: 8px; font-size: 0.83rem; margin-bottom: 14px; }
    .scopes { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-bottom: 16px; }
    .scopes h2 { font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b; margin: 0 0 8px 0; }
    .scope-row { display: flex; align-items: flex-start; gap: 8px; font-size: 0.82rem; margin-bottom: 6px; color: #1e293b; }
    .scope-row:last-child { margin-bottom: 0; }
    label.field-label { display: block; font-size: 0.8rem; font-weight: 600; color: #334155; margin-bottom: 5px; }
    input[type="email"], input[type="password"] { width: 100%; box-sizing: border-box; height: 38px; padding: 0 11px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 0.9rem; margin-bottom: 12px; }
    .actions { display: flex; gap: 10px; margin-top: 8px; }
    button { flex: 1; height: 40px; border-radius: 8px; font-size: 0.88rem; font-weight: 600; cursor: pointer; border: 1px solid transparent; }
    .btn-primary { background: #0f172a; color: #fff; }
    .btn-ghost { background: #fff; color: #334155; border-color: #cbd5e1; }
    .note { font-size: 0.75rem; color: #64748b; margin-top: 14px; line-height: 1.4; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">Qualiflow QMS · OAuth 2.1 + PKCE</span>
    <h1>Authorize ${escapeHtml(clientName)}</h1>
    <p class="sub">Sign in with your Qualiflow account to grant ChatGPT access according to your assigned QMS role.</p>
    ${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
    <form method="POST" action="${escapeHtml(baseUrl)}/oauth/authorize">
      <input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}" />
      <input type="hidden" name="client_id" value="${escapeHtml(clientId)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}" />
      <input type="hidden" name="state" value="${escapeHtml(state)}" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(codeChallengeMethod)}" />
      <input type="hidden" name="resource" value="${escapeHtml(resource)}" />

      <div class="scopes">
        <h2>Requested Permissions</h2>
        ${scopes
          .map(
            (s) =>
              `<label class="scope-row"><input type="checkbox" name="scopes" value="${escapeHtml(
                s
              )}" checked /><span><strong>${escapeHtml(s)}</strong> — ${escapeHtml(
                scopeLabels[s] || s
              )}</span></label>`
          )
          .join('')}
      </div>

      <label class="field-label" for="email">Qualiflow Email</label>
      <input id="email" name="email" type="email" autocomplete="username" required />

      <label class="field-label" for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required />

      <div class="actions">
        <button type="submit" name="decision" value="deny" class="btn-ghost" formnovalidate>Cancel</button>
        <button type="submit" name="decision" value="approve" class="btn-primary">Approve &amp; Connect</button>
      </div>
      ${
        googleClientId
          ? `<p class="note">Note: Use your Qualiflow Email &amp; Password configured in Account → Password Settings.</p>`
          : ''
      }
    </form>
  </div>
</body>
</html>`;
}

export function getProtectedResourceMetadata(req, res) {
  const baseUrl = getMcpBaseUrl(req);
  return res.json({
    resource: `${baseUrl}/mcp`,
    authorization_servers: [baseUrl],
    scopes_supported: MCP_SCOPES,
    bearer_methods_supported: ['header'],
    resource_documentation: `${baseUrl}/`,
  });
}

export function getAuthorizationServerMetadata(req, res) {
  const baseUrl = getMcpBaseUrl(req);
  return res.json({
    issuer: baseUrl,
    authorization_endpoint: `${baseUrl}/oauth/authorize`,
    token_endpoint: `${baseUrl}/oauth/token`,
    registration_endpoint: `${baseUrl}/oauth/register`,
    revocation_endpoint: `${baseUrl}/oauth/revoke`,
    scopes_supported: MCP_SCOPES,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
  });
}

export async function registerOAuthClient(req, res, next) {
  try {
    if (!(await ensureDBConnected())) {
      return res.status(503).json({ error: 'temporarily_unavailable' });
    }
    const rawRedirects = Array.isArray(req.body?.redirect_uris) ? req.body.redirect_uris : [];
    const validRedirects = rawRedirects
      .map((u) => String(u || '').trim())
      .filter((u) => isAllowedRedirectUri(u));

    if (validRedirects.length === 0) {
      return res.status(400).json({
        error: 'invalid_client_metadata',
        error_description: 'At least one valid HTTPS (or localhost HTTP) redirect_uri is required.',
      });
    }

    const clientId = `mcp_${crypto.randomBytes(12).toString('hex')}`;
    const clientName = String(req.body?.client_name || 'ChatGPT Connector').trim().slice(0, 120);
    const created = await McpOAuthClient.create({
      clientId,
      clientName,
      redirectUris: validRedirects,
      grantTypes: ['authorization_code', 'refresh_token'],
      responseTypes: ['code'],
      tokenEndpointAuthMethod: String(req.body?.token_endpoint_auth_method || 'none'),
      scope: MCP_SCOPES.join(' '),
    });

    return res.status(201).json({
      client_id: created.clientId,
      client_name: created.clientName,
      redirect_uris: created.redirectUris,
      grant_types: created.grantTypes,
      response_types: created.responseTypes,
      token_endpoint_auth_method: created.tokenEndpointAuthMethod,
      scope: created.scope,
    });
  } catch (error) {
    return next(error);
  }
}

export async function authorizeOAuthGet(req, res, next) {
  try {
    if (!(await ensureDBConnected())) {
      return res.status(503).send('Database unavailable.');
    }
    const baseUrl = getMcpBaseUrl(req);
    const clientId = String(req.query?.client_id || '').trim();
    const redirectUri = String(req.query?.redirect_uri || '').trim();
    const responseType = String(req.query?.response_type || '').trim();
    const state = String(req.query?.state || '').trim();
    const codeChallenge = String(req.query?.code_challenge || '').trim();
    const codeChallengeMethod = String(req.query?.code_challenge_method || 'S256').trim();
    const resource = String(req.query?.resource || `${baseUrl}/mcp`).trim();
    const scopes = parseRequestedScopes(req.query?.scope);

    if (!clientId || !redirectUri || responseType !== 'code') {
      return res.status(400).send('Invalid OAuth authorization request (client_id, redirect_uri, response_type=code required).');
    }
    if (!codeChallenge || codeChallengeMethod !== 'S256') {
      return res.status(400).send('PKCE with code_challenge_method=S256 is required.');
    }

    const client = await McpOAuthClient.findOne({ clientId }).lean();
    if (!client || !client.redirectUris.includes(redirectUri)) {
      return res.status(400).send('Unknown client_id or unregistered redirect_uri.');
    }

    const csrfToken = signConsentCsrf({ clientId, redirectUri, codeChallenge });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(
      renderConsentHtml({
        baseUrl,
        clientName: client.clientName || 'ChatGPT Connector',
        clientId,
        redirectUri,
        state,
        codeChallenge,
        codeChallengeMethod,
        scopes,
        resource,
        csrfToken,
        googleClientId: process.env.GOOGLE_CLIENT_ID || '',
      })
    );
  } catch (error) {
    return next(error);
  }
}

export async function authorizeOAuthPost(req, res, next) {
  try {
    if (!(await ensureDBConnected())) {
      return res.status(503).send('Database unavailable.');
    }
    const baseUrl = getMcpBaseUrl(req);
    const {
      csrf_token: csrfToken,
      client_id: clientId,
      redirect_uri: redirectUri,
      state = '',
      code_challenge: codeChallenge,
      code_challenge_method: codeChallengeMethod = 'S256',
      resource = `${baseUrl}/mcp`,
      decision = 'approve',
      email: rawEmail = '',
      password = '',
      idToken = '',
    } = req.body || {};

    let csrf;
    try {
      csrf = verifyConsentCsrf(csrfToken);
    } catch {
      return res.status(400).send('Authorization session expired. Please restart connection from ChatGPT.');
    }

    if (csrf.clientId !== clientId || csrf.redirectUri !== redirectUri || csrf.codeChallenge !== codeChallenge) {
      return res.status(400).send('Mismatched OAuth authorization parameters.');
    }

    const client = await McpOAuthClient.findOne({ clientId }).lean();
    if (!client || !client.redirectUris.includes(redirectUri)) {
      return res.status(400).send('Invalid client or redirect URI.');
    }

    if (decision === 'deny') {
      return res.redirect(
        buildRedirectWithParams(redirectUri, { error: 'access_denied', state })
      );
    }

    const rawScopes = Array.isArray(req.body?.scopes)
      ? req.body.scopes
      : req.body?.scopes
        ? [req.body.scopes]
        : ['qms:read'];
    const scopes = parseRequestedScopes(rawScopes.join(' '));

    const rerenderError = (msg) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(401).send(
        renderConsentHtml({
          baseUrl,
          clientName: client.clientName || 'ChatGPT Connector',
          clientId,
          redirectUri,
          state,
          codeChallenge,
          codeChallengeMethod,
          scopes,
          resource,
          csrfToken: signConsentCsrf({ clientId, redirectUri, codeChallenge }),
          googleClientId: process.env.GOOGLE_CLIENT_ID || '',
          error: msg,
        })
      );
    };

    await ensureRbacConfigLoaded();
    let dbUser = null;

    if (idToken && process.env.GOOGLE_CLIENT_ID) {
      try {
        const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
        const ticket = await googleClient.verifyIdToken({
          idToken,
          audience: process.env.GOOGLE_CLIENT_ID,
        });
        const gEmail = normalizeEmail(ticket.getPayload()?.email);
        if (gEmail) {
          dbUser = await User.findOne({ email: gEmail });
        }
      } catch {
        return rerenderError('Google sign-in verification failed.');
      }
    } else {
      const email = normalizeEmail(rawEmail);
      if (!email || !password) {
        return rerenderError('Email and password are required.');
      }
      dbUser = await User.findOne({ email }).select('+passwordHash');
      if (!dbUser || !dbUser.passwordHash || !verifyPassword(password, dbUser.passwordHash)) {
        return rerenderError('Invalid Qualiflow email or password.');
      }
    }

    if (!dbUser) {
      return rerenderError('Qualiflow account not found.');
    }

    const role = resolveUserRole(dbUser.email, dbUser.role);
    const settings = await getOrCreateMcpSettings('default');
    if (settings.enabled === false) {
      return rerenderError('MCP integration is currently disabled by administrator.');
    }
    const rolePolicy = settings.rolePolicies?.[role];
    if (rolePolicy && rolePolicy.enabled === false) {
      return rerenderError(`Role "${role}" is not enabled for ChatGPT MCP connections.`);
    }
    const perms = getPermissionsForRole(role);
    if (!perms?.tasks?.view) {
      return rerenderError(`Role "${role}" is not permitted to access QMS inspection data via MCP.`);
    }

    const plainCode = crypto.randomBytes(32).toString('base64url');
    await McpAuthCode.create({
      codeHash: sha256Hex(plainCode),
      clientId,
      redirectUri,
      codeChallenge,
      codeChallengeMethod: 'S256',
      organizationId: 'default',
      userId: dbUser._id,
      userEmail: normalizeEmail(dbUser.email),
      scopes,
      resource,
      used: false,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });

    return res.redirect(
      buildRedirectWithParams(redirectUri, {
        code: plainCode,
        state,
      })
    );
  } catch (error) {
    return next(error);
  }
}

export async function exchangeOAuthToken(req, res, next) {
  try {
    if (!(await ensureDBConnected())) {
      return res.status(503).json({ error: 'temporarily_unavailable' });
    }
    const baseUrl = getMcpBaseUrl(req);
    const grantType = String(req.body?.grant_type || '').trim();
    const clientId = String(req.body?.client_id || '').trim();

    if (grantType === 'authorization_code') {
      const code = String(req.body?.code || '').trim();
      const redirectUri = String(req.body?.redirect_uri || '').trim();
      const codeVerifier = String(req.body?.code_verifier || '').trim();

      if (!code || !redirectUri || !codeVerifier || !clientId) {
        return res.status(400).json({ error: 'invalid_request', error_description: 'Missing required token parameters.' });
      }

      const authCode = await McpAuthCode.findOne({ codeHash: sha256Hex(code) });
      if (!authCode || authCode.used || authCode.expiresAt.getTime() < Date.now()) {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'Authorization code is invalid or expired.' });
      }
      if (authCode.clientId !== clientId || authCode.redirectUri !== redirectUri) {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'Client or redirect_uri mismatch.' });
      }

      const computedChallenge = sha256Base64Url(codeVerifier);
      if (computedChallenge !== authCode.codeChallenge) {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'PKCE verification failed.' });
      }

      // Mark code as single-use immediately
      authCode.used = true;
      await authCode.save();

      const dbUser = await User.findById(authCode.userId);
      if (!dbUser) {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'User account not found.' });
      }

      await ensureRbacConfigLoaded();
      const email = normalizeEmail(dbUser.email);
      const role = resolveUserRole(email, dbUser.role);
      const client = await McpOAuthClient.findOne({ clientId }).lean();

      const connectionId = `MCPC-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const refreshToken = `mcpr_${crypto.randomBytes(32).toString('base64url')}`;
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      await McpConnection.create({
        connectionId,
        organizationId: authCode.organizationId || 'default',
        clientId,
        clientName: client?.clientName || 'ChatGPT Connector',
        userId: dbUser._id,
        userEmail: email,
        userName: dbUser.name,
        userRole: role,
        scopes: authCode.scopes,
        refreshTokenHash: sha256Hex(refreshToken),
        status: 'active',
        expiresAt,
      });

      const { token: accessToken, expiresInSeconds } = signMcpAccessToken({
        userId: dbUser._id,
        email,
        name: dbUser.name,
        role,
        connectionId,
        organizationId: authCode.organizationId || 'default',
        scopes: authCode.scopes,
        issuer: baseUrl,
        audience: `${baseUrl}/mcp`,
        expiresInSeconds: 3600,
      });

      return res.json({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: expiresInSeconds,
        refresh_token: refreshToken,
        scope: authCode.scopes.join(' '),
      });
    }

    if (grantType === 'refresh_token') {
      const refreshToken = String(req.body?.refresh_token || '').trim();
      if (!refreshToken) {
        return res.status(400).json({ error: 'invalid_request', error_description: 'refresh_token is required.' });
      }

      const connection = await McpConnection.findOne({
        refreshTokenHash: sha256Hex(refreshToken),
      }).select('+refreshTokenHash');

      if (!connection || connection.status !== 'active' || connection.expiresAt.getTime() < Date.now()) {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'Refresh token is revoked or expired.' });
      }
      if (clientId && connection.clientId !== clientId) {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'Client mismatch.' });
      }

      const dbUser = await User.findById(connection.userId);
      if (!dbUser) {
        return res.status(400).json({ error: 'invalid_grant', error_description: 'User account not found.' });
      }

      await ensureRbacConfigLoaded();
      const email = normalizeEmail(dbUser.email);
      const role = resolveUserRole(email, dbUser.role);
      const nextRefresh = `mcpr_${crypto.randomBytes(32).toString('base64url')}`;

      connection.refreshTokenHash = sha256Hex(nextRefresh);
      connection.userRole = role;
      connection.userName = dbUser.name;
      connection.lastUsedAt = new Date();
      await connection.save();

      const { token: accessToken, expiresInSeconds } = signMcpAccessToken({
        userId: dbUser._id,
        email,
        name: dbUser.name,
        role,
        connectionId: connection.connectionId,
        organizationId: connection.organizationId || 'default',
        scopes: connection.scopes,
        issuer: baseUrl,
        audience: `${baseUrl}/mcp`,
        expiresInSeconds: 3600,
      });

      return res.json({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: expiresInSeconds,
        refresh_token: nextRefresh,
        scope: connection.scopes.join(' '),
      });
    }

    return res.status(400).json({ error: 'unsupported_grant_type' });
  } catch (error) {
    return next(error);
  }
}

export async function revokeOAuthToken(req, res, next) {
  try {
    if (!(await ensureDBConnected())) {
      return res.status(503).json({ error: 'temporarily_unavailable' });
    }
    const token = String(req.body?.token || '').trim();
    if (!token) {
      return res.status(200).json({ revoked: true });
    }

    let connection = await McpConnection.findOne({ refreshTokenHash: sha256Hex(token) });
    if (!connection) {
      try {
        const decoded = verifyMcpAccessToken(token);
        connection = await McpConnection.findOne({ connectionId: decoded.cid });
      } catch {
        // Ignore unparseable token per RFC 7009
      }
    }

    if (connection && connection.status === 'active') {
      connection.status = 'revoked';
      connection.revokedAt = new Date();
      connection.revokeReason = 'Revoked via OAuth revocation endpoint';
      await connection.save();
    }

    return res.status(200).json({ revoked: true });
  } catch (error) {
    return next(error);
  }
}
