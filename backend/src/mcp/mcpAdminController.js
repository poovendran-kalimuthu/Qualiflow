import { ROLES, normalizeEmail } from '../config/rbac.js';
import { McpAuditLog } from '../models/McpAuditLog.js';
import { McpConnection } from '../models/McpConnection.js';
import { buildDefaultRoleMcpPolicy } from '../models/McpToolSettings.js';
import { getOrCreateMcpSettings } from './mcpAuthMiddleware.js';
import { MCP_SCOPES, MCP_TOOL_CATALOG } from './mcpPermissions.js';
import { getMcpBaseUrl } from './mcpSecurity.js';

function getOrgId(req) {
  return String(req.user?.organizationId || req.headers['x-organization-id'] || 'default').trim();
}

export async function getMcpOverview(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const baseUrl = getMcpBaseUrl(req);
    const settings = await getOrCreateMcpSettings(organizationId);

    const [
      activeConnections,
      totalConnections,
      successRequests,
      failedRequests,
      recentLogs,
      toolCounts,
    ] = await Promise.all([
      McpConnection.countDocuments({
        organizationId,
        status: 'active',
        expiresAt: { $gt: new Date() },
      }),
      McpConnection.countDocuments({ organizationId }),
      McpAuditLog.countDocuments({ organizationId, status: 'success' }),
      McpAuditLog.countDocuments({
        organizationId,
        status: { $in: ['denied', 'error', 'timeout'] },
      }),
      McpAuditLog.find({ organizationId }).sort({ createdAt: -1 }).limit(12).lean(),
      McpAuditLog.aggregate([
        { $match: { organizationId } },
        {
          $group: {
            _id: '$toolName',
            totalCalls: { $sum: 1 },
            successCalls: {
              $sum: { $cond: [{ $eq: ['$status', 'success'] }, 1, 0] },
            },
            failedCalls: {
              $sum: { $cond: [{ $ne: ['$status', 'success'] }, 1, 0] },
            },
          },
        },
      ]),
    ]);

    const disabledSet = new Set(settings.disabledTools || []);
    const activeToolsCount = MCP_TOOL_CATALOG.filter((t) => !disabledSet.has(t.name)).length;
    const statsByTool = Object.fromEntries(toolCounts.map((c) => [c._id, c]));

    return res.json({
      data: {
        serverAvailable: true,
        mcpEnabled: Boolean(settings.enabled),
        mcpEndpointUrl: `${baseUrl}/mcp`,
        protectedResourceMetadataUrl: `${baseUrl}/.well-known/oauth-protected-resource`,
        oauthMetadataUrl: `${baseUrl}/.well-known/oauth-authorization-server`,
        scopesSupported: MCP_SCOPES,
        metrics: {
          activeConnections,
          totalConnections,
          availableTools: activeToolsCount,
          totalTools: MCP_TOOL_CATALOG.length,
          successfulRequests: successRequests,
          failedRequests,
        },
        tools: MCP_TOOL_CATALOG.map((t) => ({
          ...t,
          enabled: !disabledSet.has(t.name),
          totalCalls: statsByTool[t.name]?.totalCalls || 0,
          successCalls: statsByTool[t.name]?.successCalls || 0,
          failedCalls: statsByTool[t.name]?.failedCalls || 0,
        })),
        recentActivity: recentLogs,
        settings,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function listMcpConnectors(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const baseUrl = getMcpBaseUrl(req);
    const connections = await McpConnection.find({ organizationId })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    return res.json({
      data: {
        mcpEndpointUrl: `${baseUrl}/mcp`,
        oauthAuthorizationUrl: `${baseUrl}/oauth/authorize`,
        oauthTokenUrl: `${baseUrl}/oauth/token`,
        oauthRegistrationUrl: `${baseUrl}/oauth/register`,
        protectedResourceMetadataUrl: `${baseUrl}/.well-known/oauth-protected-resource`,
        authorizationServerMetadataUrl: `${baseUrl}/.well-known/oauth-authorization-server`,
        connections,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function revokeMcpConnector(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const id = String(req.params.id || '').trim();
    const filter = {
      organizationId,
      $or: [{ connectionId: id }],
    };
    if (/^[a-f\d]{24}$/i.test(id)) {
      filter.$or.push({ _id: id });
    }
    const conn = await McpConnection.findOne(filter);
    if (!conn) {
      return res.status(404).json({ error: 'MCP connection not found.' });
    }
    conn.status = 'revoked';
    conn.revokedAt = new Date();
    conn.revokedBy = normalizeEmail(req.user?.email || '');
    conn.revokeReason = String(req.body?.reason || 'Revoked by Administrator').trim();
    await conn.save();

    return res.json({ data: conn });
  } catch (error) {
    return next(error);
  }
}

export async function toggleMcpTool(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const toolName = String(req.params.name || '').trim();
    if (!MCP_TOOL_CATALOG.some((t) => t.name === toolName)) {
      return res.status(404).json({ error: `Unknown MCP tool "${toolName}".` });
    }
    const settings = await getOrCreateMcpSettings(organizationId);
    const disabled = new Set(settings.disabledTools || []);
    const enable = typeof req.body?.enabled === 'boolean' ? req.body.enabled : disabled.has(toolName);
    if (enable) {
      disabled.delete(toolName);
    } else {
      disabled.add(toolName);
    }
    settings.disabledTools = Array.from(disabled);
    settings.updatedBy = normalizeEmail(req.user?.email || '');
    settings.updatedByName = req.user?.name || '';
    await settings.save();

    return res.json({ data: { toolName, enabled: enable, disabledTools: settings.disabledTools } });
  } catch (error) {
    return next(error);
  }
}

export async function updateMcpRolePermissions(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const settings = await getOrCreateMcpSettings(organizationId);
    const defaults = buildDefaultRoleMcpPolicy();
    const incoming = req.body?.rolePolicies || {};
    const nextPolicies = {};

    for (const role of ROLES) {
      const base = defaults[role] || {};
      const patch = incoming[role] || settings.rolePolicies?.[role] || {};
      nextPolicies[role] = {
        enabled: role === 'Administration' ? true : Boolean(patch.enabled ?? base.enabled),
        allowRead: Boolean(patch.allowRead ?? base.allowRead),
        allowReports: Boolean(patch.allowReports ?? base.allowReports),
        allowAutomation:
          ['Administration', 'QC Manager'].includes(role) &&
          Boolean(patch.allowAutomation ?? base.allowAutomation),
      };
    }

    settings.rolePolicies = nextPolicies;
    settings.updatedBy = normalizeEmail(req.user?.email || '');
    settings.updatedByName = req.user?.name || '';
    await settings.save();

    return res.json({ data: settings.rolePolicies });
  } catch (error) {
    return next(error);
  }
}

export async function listMcpAuditLogs(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const filter = { organizationId };
    if (req.query?.toolName) filter.toolName = String(req.query.toolName).trim();
    if (req.query?.status) filter.status = String(req.query.status).trim();
    if (req.query?.q) {
      const rx = new RegExp(
        String(req.query.q)
          .trim()
          .replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i'
      );
      filter.$or = [{ userEmail: rx }, { toolName: rx }, { errorMessage: rx }, { requestId: rx }];
    }

    const page = Math.max(1, Number(req.query?.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query?.limit || 20)));
    const [total, logs] = await Promise.all([
      McpAuditLog.countDocuments(filter),
      McpAuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);

    return res.json({
      data: logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateMcpSettings(req, res, next) {
  try {
    const organizationId = getOrgId(req);
    const settings = await getOrCreateMcpSettings(organizationId);
    const body = req.body || {};

    if (typeof body.enabled === 'boolean') settings.enabled = body.enabled;
    if (body.rateLimitPerMinute !== undefined) {
      settings.rateLimitPerMinute = Math.min(600, Math.max(5, Number(body.rateLimitPerMinute) || 60));
    }
    if (body.toolTimeoutMs !== undefined) {
      settings.toolTimeoutMs = Math.min(60000, Math.max(1000, Number(body.toolTimeoutMs) || 15000));
    }
    if (body.maxResultSize !== undefined) {
      settings.maxResultSize = Math.min(200, Math.max(5, Number(body.maxResultSize) || 50));
    }
    if (body.auditRetentionDays !== undefined) {
      settings.auditRetentionDays = Math.min(365, Math.max(7, Number(body.auditRetentionDays) || 90));
    }

    settings.updatedBy = normalizeEmail(req.user?.email || '');
    settings.updatedByName = req.user?.name || '';
    await settings.save();

    return res.json({ data: settings });
  } catch (error) {
    return next(error);
  }
}
