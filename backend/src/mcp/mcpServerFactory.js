import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { recordMcpAudit } from './mcpAudit.js';
import { evaluateToolPermission, MCP_TOOL_MAP } from './mcpPermissions.js';
import { serializeToolError, serializeToolResult, withToolTimeout } from './mcpSecurity.js';
import { registerQmsReadTools } from './tools/qmsReadTools.js';
import { registerQmsAutomationTools } from './tools/qmsAutomationTools.js';

export function createQualiflowMcpServer(mcpAuth) {
  const server = new McpServer({
    name: 'qualiflow-qms-mcp',
    version: '1.0.0',
  });

  const timeoutMs = Number(mcpAuth?.settings?.toolTimeoutMs || 15000);
  const retentionDays = Number(mcpAuth?.settings?.auditRetentionDays || 90);

  const registerSecuredTool = (name, config, handler) => {
    const toolMeta = MCP_TOOL_MAP[name] || {
      name,
      category: 'read',
      readOnly: true,
      requiredScope: 'qms:read',
    };

    // Least-privilege discovery: only expose tools permitted for this user & scopes
    const preCheck = evaluateToolPermission({
      user: mcpAuth.user,
      scopes: mcpAuth.scopes,
      toolMeta,
      settings: mcpAuth.settings,
    });
    if (!preCheck.allowed && name !== 'get_system_status') {
      return;
    }

    server.registerTool(name, config, async (args = {}) => {
      const started = Date.now();
      const permCheck = evaluateToolPermission({
        user: mcpAuth.user,
        scopes: mcpAuth.scopes,
        toolMeta,
        settings: mcpAuth.settings,
      });

      if (!permCheck.allowed) {
        await recordMcpAudit({
          organizationId: mcpAuth.organizationId,
          connectionId: mcpAuth.connection?.connectionId,
          userEmail: mcpAuth.user.email,
          userName: mcpAuth.user.name,
          userRole: mcpAuth.user.role,
          toolName: name,
          category: toolMeta.category,
          status: 'denied',
          durationMs: Date.now() - started,
          args,
          errorMessage: permCheck.reason,
          retentionDays,
        });
        return serializeToolError(permCheck.reason, 'FORBIDDEN');
      }

      try {
        const result = await withToolTimeout(handler(args), timeoutMs, name);
        await recordMcpAudit({
          organizationId: mcpAuth.organizationId,
          connectionId: mcpAuth.connection?.connectionId,
          userEmail: mcpAuth.user.email,
          userName: mcpAuth.user.name,
          userRole: mcpAuth.user.role,
          toolName: name,
          category: toolMeta.category,
          status: 'success',
          durationMs: Date.now() - started,
          args,
          resultSummary: `${name} completed`,
          retentionDays,
        });
        return serializeToolResult(result, {
          untrustedNotice: toolMeta.category === 'read',
        });
      } catch (err) {
        const isTimeout = err?.code === 'MCP_TIMEOUT';
        await recordMcpAudit({
          organizationId: mcpAuth.organizationId,
          connectionId: mcpAuth.connection?.connectionId,
          userEmail: mcpAuth.user.email,
          userName: mcpAuth.user.name,
          userRole: mcpAuth.user.role,
          toolName: name,
          category: toolMeta.category,
          status: isTimeout ? 'timeout' : 'error',
          durationMs: Date.now() - started,
          args,
          errorMessage: err?.message || 'Tool execution failed.',
          retentionDays,
        });
        return serializeToolError(
          err?.message || 'Tool execution failed.',
          isTimeout ? 'TIMEOUT' : 'EXECUTION_ERROR'
        );
      }
    });
  };

  registerQmsReadTools({ registerSecuredTool, mcpAuth });
  registerQmsAutomationTools({ registerSecuredTool, mcpAuth });

  return server;
}
