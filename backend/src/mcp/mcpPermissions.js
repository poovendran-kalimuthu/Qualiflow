import { getPermissionsForRole } from '../config/rbac.js';

export const MCP_SCOPES = ['qms:read', 'qms:reports', 'qms:automation'];

export const MCP_TOOL_CATALOG = [
  {
    name: 'get_system_status',
    title: 'Get System Status',
    category: 'system',
    readOnly: true,
    requiredScope: 'qms:read',
    description: 'Returns minimal non-sensitive Qualiflow QMS MCP server health and user context.',
  },
  {
    name: 'get_quality_summary',
    title: 'Get Quality Summary',
    category: 'read',
    readOnly: true,
    requiredScope: 'qms:read',
    description: 'Retrieve QMS quality metrics (tasks, IIR acceptance/rejection, NCRs, DIR hours) for a date range.',
  },
  {
    name: 'get_iir_records',
    title: 'Get IIR Records',
    category: 'read',
    readOnly: true,
    requiredScope: 'qms:read',
    description: 'Retrieve paginated Inward Inspection Report (IIR) records with quantities and statuses.',
  },
  {
    name: 'get_ncr_records',
    title: 'Get NCR Records',
    category: 'read',
    readOnly: true,
    requiredScope: 'qms:read',
    description: 'Retrieve Non-Conformance Report (NCR) records with rejections, CAPA, and conditional approvals.',
  },
  {
    name: 'get_pending_approvals',
    title: 'Get Pending Approvals',
    category: 'read',
    readOnly: true,
    requiredScope: 'qms:read',
    description: 'Retrieve IIR, NCR, DRN, GRN, and DIR items currently awaiting QC Manager review.',
  },
  {
    name: 'get_grn_status',
    title: 'Get GRN Status',
    category: 'read',
    readOnly: true,
    requiredScope: 'qms:read',
    description: 'Retrieve GRN readiness and closure status across inward inspection tasks and NCRs.',
  },
  {
    name: 'get_drn_records',
    title: 'Get DRN Records',
    category: 'read',
    readOnly: true,
    requiredScope: 'qms:read',
    description: 'Retrieve Delivery Rejection Note (DRN) records from the NCR workflow.',
  },
  {
    name: 'trace_material',
    title: 'Trace Material',
    category: 'read',
    readOnly: true,
    requiredScope: 'qms:read',
    description: 'Trace a lot from GRN/Task -> IIR -> NCR -> Conditional Approval / DRN -> GRN closure.',
  },
  {
    name: 'get_supplier_performance',
    title: 'Get Supplier Performance',
    category: 'read',
    readOnly: true,
    requiredScope: 'qms:read',
    description: 'Compute supplier-wise inward inspection quantities, acceptance rate, and rejection rate.',
  },
  {
    name: 'get_automation_status',
    title: 'Get Automation Status',
    category: 'read',
    readOnly: true,
    requiredScope: 'qms:read',
    description: 'Retrieve scheduled report automation metrics, next run, and Google Drive connection status.',
  },
  {
    name: 'get_generated_reports',
    title: 'Get Generated Reports',
    category: 'read',
    readOnly: true,
    requiredScope: 'qms:read',
    description: 'Retrieve generated daily report metadata and authorized private Google Drive links.',
  },
  {
    name: 'get_automation_history',
    title: 'Get Automation History',
    category: 'read',
    readOnly: true,
    requiredScope: 'qms:read',
    description: 'Retrieve paginated automation execution history logs.',
  },
  {
    name: 'generate_quality_report',
    title: 'Generate Quality Report',
    category: 'report',
    readOnly: false,
    requiredScope: 'qms:reports',
    description: 'Generate an authorized QMS PDF or Excel report for a report type and date (requires confirmation).',
  },
  {
    name: 'archive_report_to_drive',
    title: 'Archive Report to Google Drive',
    category: 'automation',
    readOnly: false,
    requiredScope: 'qms:automation',
    description: 'Generate and upload a QMS report into the Qualiflow Google Drive date folder (requires confirmation).',
  },
  {
    name: 'run_report_automation',
    title: 'Run Report Automation',
    category: 'automation',
    readOnly: false,
    requiredScope: 'qms:automation',
    description: 'Trigger the daily report automation batch for a specific date (requires confirmation).',
  },
  {
    name: 'retry_failed_automation',
    title: 'Retry Failed Automation',
    category: 'automation',
    readOnly: false,
    requiredScope: 'qms:automation',
    description: 'Retry a failed or partially completed automation execution (requires confirmation).',
  },
];

export const MCP_TOOL_MAP = Object.fromEntries(MCP_TOOL_CATALOG.map((t) => [t.name, t]));

export function evaluateToolPermission({ user, scopes = [], toolMeta, settings }) {
  if (!toolMeta) {
    return { allowed: false, reason: 'Unknown MCP tool.' };
  }
  if (settings && settings.enabled === false) {
    return { allowed: false, reason: 'MCP integration is currently disabled by administrator.' };
  }
  if (Array.isArray(settings?.disabledTools) && settings.disabledTools.includes(toolMeta.name)) {
    return { allowed: false, reason: `Tool "${toolMeta.name}" is disabled by administrator.` };
  }

  // Connectivity check is always allowed for any authenticated, active MCP user
  if (toolMeta.name === 'get_system_status') {
    return { allowed: true };
  }

  // OAuth scope check
  if (toolMeta.requiredScope && !scopes.includes(toolMeta.requiredScope)) {
    return {
      allowed: false,
      reason: `Missing required OAuth scope "${toolMeta.requiredScope}" for ${toolMeta.name}.`,
    };
  }

  const role = user?.role || '';
  const rbacPerms = user?.permissions || getPermissionsForRole(role);
  const rolePolicy = settings?.rolePolicies?.[role];

  if (rolePolicy && rolePolicy.enabled === false) {
    return {
      allowed: false,
      reason: `Role "${role}" is not permitted to use MCP QMS tools.`,
    };
  }

  // Complaints-only roles cannot access IIR/NCR/DRN/Automation tools
  if (!rbacPerms?.tasks?.view) {
    return {
      allowed: false,
      reason: `Role "${role}" does not have QMS task/inspection view permissions.`,
    };
  }

  if (toolMeta.category === 'read' && rolePolicy && rolePolicy.allowRead === false) {
    return { allowed: false, reason: `Read tools are disabled for role "${role}".` };
  }

  if (toolMeta.category === 'report') {
    if (rolePolicy && rolePolicy.allowReports === false) {
      return { allowed: false, reason: `Report generation tools are disabled for role "${role}".` };
    }
    if (!['Administration', 'QC Manager', 'QC Engineer', 'QC Engineer Vendor Line'].includes(role)) {
      return {
        allowed: false,
        reason: `Role "${role}" is not authorized to generate QMS reports via MCP.`,
      };
    }
  }

  if (toolMeta.category === 'automation') {
    if (rolePolicy && rolePolicy.allowAutomation === false) {
      return { allowed: false, reason: `Automation tools are disabled for role "${role}".` };
    }
    if (!['Administration', 'QC Manager'].includes(role)) {
      return {
        allowed: false,
        reason: `Only Administration or QC Manager can execute Google Drive automation tools.`,
      };
    }
  }

  // Automation status/reports/history read tools: require tasks.view + for sensitive automation config, restrict or allow read
  if (
    ['get_automation_status', 'get_generated_reports', 'get_automation_history'].includes(
      toolMeta.name
    ) &&
    !['Administration', 'QC Manager'].includes(role)
  ) {
    return {
      allowed: false,
      reason: `Only Administration or QC Manager can view automation status and Drive report logs.`,
    };
  }

  if (toolMeta.name === 'trace_material' && !rbacPerms?.traceability?.view) {
    return {
      allowed: false,
      reason: `Role "${role}" does not have traceability view permission.`,
    };
  }

  if (toolMeta.name === 'get_pending_approvals' && !rbacPerms?.approvals?.approve) {
    return {
      allowed: false,
      reason: `Role "${role}" does not have manager approval review permission.`,
    };
  }

  return { allowed: true };
}
