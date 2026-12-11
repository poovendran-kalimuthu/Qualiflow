import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { requireMcpAuth } from './mcpAuthMiddleware.js';
import { createQualiflowMcpServer } from './mcpServerFactory.js';

const router = Router();

const mcpLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: (req) => Number(req?.mcpAuth?.settings?.rateLimitPerMinute || 60),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    jsonrpc: '2.0',
    error: { code: -32029, message: 'MCP rate limit exceeded. Please retry shortly.' },
    id: null,
  },
});

router.use(requireMcpAuth, mcpLimiter);

async function handleMcpRequest(req, res) {
  if (req.mcpAuth?.settings?.enabled === false) {
    return res.status(503).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Qualiflow MCP integration is currently disabled.' },
      id: null,
    });
  }

  const server = createQualiflowMcpServer(req.mcpAuth);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('[Qualiflow MCP] Transport error:', err?.message || err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal MCP server error.' },
        id: null,
      });
    }
  }
}

router.post('/', handleMcpRequest);
router.get('/', handleMcpRequest);
router.delete('/', handleMcpRequest);

export default router;
