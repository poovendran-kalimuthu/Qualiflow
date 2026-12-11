import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireDatabase } from '../middleware/requireDatabase.js';
import {
  getMcpOverview,
  listMcpAuditLogs,
  listMcpConnectors,
  revokeMcpConnector,
  toggleMcpTool,
  updateMcpRolePermissions,
  updateMcpSettings,
} from './mcpAdminController.js';

const router = Router();

function requireMcpAdmin(req, res, next) {
  if (req.user?.role !== 'Administration') {
    return res.status(403).json({
      error: 'Access denied: only Administration can manage AI & MCP Integrations.',
    });
  }
  return next();
}

router.use(requireAuth, requireMcpAdmin, requireDatabase);

router.get('/overview', getMcpOverview);
router.get('/connectors', listMcpConnectors);
router.post('/connectors/:id/revoke', revokeMcpConnector);
router.put('/tools/:name/toggle', toggleMcpTool);
router.put('/permissions', updateMcpRolePermissions);
router.get('/logs', listMcpAuditLogs);
router.put('/settings', updateMcpSettings);

export default router;
