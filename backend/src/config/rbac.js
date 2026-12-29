export const ROLES = [
  'Administration',
  'QC Manager',
  'QC Engineer',
  'QC Engineer Vendor Line',
  'QC Inspector',
  'Tester',
  'Customer Support Manager (CSM)',
  'Current Product Support Manager (CPSM)',
];

export const EDITABLE_ROLES = [
  'QC Manager',
  'QC Engineer',
  'QC Engineer Vendor Line',
  'QC Inspector',
  'Tester',
  'Customer Support Manager (CSM)',
  'Current Product Support Manager (CPSM)',
];

export const COMPLAINTS_ONLY_ROLES = [
  'Customer Support Manager (CSM)',
  'Current Product Support Manager (CPSM)',
];

export const PRIMARY_ADMIN_EMAIL = 'poovendranhari@gmail.com';
export const DEFAULT_ROLE = 'QC Inspector';

const TASK_FULL_STATUSES = ['To Do', 'In Progress', 'Review', 'Complete'];

export const PERMISSION_CATALOG = [
  {
    category: 'Users & Access',
    resource: 'users',
    action: 'view',
    label: 'View Users Directory',
    description: 'Open User Management and view team accounts, roles, and active status',
  },
  {
    category: 'Users & Access',
    resource: 'users',
    action: 'manage',
    label: 'Create & Manage Users',
    description: 'Add new users, edit profiles/designations, assign roles, and remove non-Admin users',
  },
  {
    category: 'Users & Access',
    resource: 'rbac',
    action: 'view',
    label: 'View Role Permissions',
    description: 'View the Access Control & Role Permissions matrix',
  },
  {
    category: 'Users & Access',
    resource: 'rbac',
    action: 'manage',
    label: 'Modify Role Permissions',
    description: 'Update and reset role permission policies across QMS modules',
  },
  {
    category: 'Inspections & Registers',
    resource: 'tasks',
    action: 'view',
    label: 'View Tasks & Inspection Registers',
    description: 'Access Task Manager, IIR, FIR, VIR, GRN/Order, Dispatch, NCR, and DRN registers',
  },
  {
    category: 'Inspections & Registers',
    resource: 'tasks',
    action: 'create',
    label: 'Create & Assign Inspection Tasks',
    description: 'Create Inward, Device, and Vendor-line tasks and split quantities across inspectors',
  },
  {
    category: 'Inspections & Registers',
    resource: 'tasks',
    action: 'update',
    label: 'Execute Inspections & Submit IIR/FIR/VIR',
    description: 'Accept tasks, record measurements/checkpoints, save drafts, and submit reports',
  },
  {
    category: 'Inspections & Registers',
    resource: 'tasks',
    action: 'delete',
    label: 'Delete Unaccepted Tasks',
    description: 'Delete own inspection tasks before inspector acceptance',
  },
  {
    category: 'Inspections & Registers',
    resource: 'tasks',
    action: 'editMaster',
    label: 'Edit Inspection Master Data',
    description: 'Edit Part Name, Vendor, Qty, GRN, and Part No. on IIR, FIR, and VIR records',
  },
  {
    category: 'NCR, DRN & Approvals',
    resource: 'ncrs',
    action: 'work',
    label: 'NCR CAPA & Disposition Proposals',
    description: 'Edit NCR metadata, record Root Cause/CAPA, and submit disposition proposals',
  },
  {
    category: 'NCR, DRN & Approvals',
    resource: 'approvals',
    action: 'approve',
    label: 'Approve Tasks, IIRs, NCRs & DRNs',
    description: 'Review submitted inspections, approve/return NCRs, issue/edit DRNs, and grant conditional approvals',
  },
  {
    category: 'NCR, DRN & Approvals',
    resource: 'grn',
    action: 'approve',
    label: 'Approve & Close GRN / Work Orders',
    description: 'Final GRN verification and closure after inspection & DRN completion (QC Manager only)',
    qcManagerOnly: true,
  },
  {
    category: 'NCR, DRN & Approvals',
    resource: 'traceability',
    action: 'view',
    label: 'Lot Traceability & CSV Export',
    description: 'View end-to-end Material -> Task -> IIR -> NCR -> DRN -> GRN traceability and export CSV',
  },
  {
    category: 'Daily Logs, Masters & Reports',
    resource: 'dirs',
    action: 'manage',
    label: 'Daily Inspection Report (DIR) Work Log',
    description: 'Log daily QC worked hours/split tasks and view DIR records',
  },
  {
    category: 'Daily Logs, Masters & Reports',
    resource: 'masters',
    action: 'manage',
    label: 'Manage Masters & Formatting Variables',
    description: 'Add, edit, and maintain Vendors, Parts, Devices, Parameters, and Format Variables',
  },
  {
    category: 'Daily Logs, Masters & Reports',
    resource: 'reports',
    action: 'export',
    label: 'Generate & Export PDF/Excel Reports',
    description: 'Generate controlled IIR, FIR, VIR, NCR, DRN, GRN, Dispatch, and Summary reports',
  },
  {
    category: 'Complaints, Automation & System',
    resource: 'complaints',
    action: 'access',
    label: 'Field Complaints & Department Routing',
    description: 'Register field complaints, track timelines, and submit department review reports',
  },
  {
    category: 'Complaints, Automation & System',
    resource: 'complaints',
    action: 'delete',
    label: 'Delete Field Complaint Cases',
    description: 'Permanently delete field complaint records',
  },
  {
    category: 'Complaints, Automation & System',
    resource: 'automation',
    action: 'manage',
    label: 'Automation Center & Google Drive Sync',
    description: 'Configure scheduled daily PDF/Excel archival, Google Drive OAuth, and manual/cancel runs',
  },
  {
    category: 'Complaints, Automation & System',
    resource: 'announcements',
    action: 'manage',
    label: 'Publish & Manage Announcements',
    description: 'Create, edit, archive, and broadcast mandatory QMS announcements',
  },
  {
    category: 'Complaints, Automation & System',
    resource: 'mcp',
    action: 'manage',
    label: 'AI Integrations (ChatGPT MCP)',
    description: 'Manage ChatGPT OAuth 2.1 connectors, MCP tools, permissions, and audit logs',
  },
  {
    category: 'Complaints, Automation & System',
    resource: 'admin',
    action: 'flush',
    label: 'Database Flush & Counter Reset',
    description: 'Password-verified operational data wipe and counter reset',
  },
];

const COMPLAINTS_ONLY_PERM = {
  users: { view: false, manage: false },
  tasks: {
    view: false,
    create: false,
    update: false,
    allowedStatuses: [],
    delete: false,
    editMaster: false,
  },
  ncrs: { work: false },
  approvals: { view: false, approve: false },
  grn: { approve: false },
  traceability: { view: false },
  dirs: { manage: false },
  masters: { manage: false },
  reports: { export: false },
  complaints: { access: true, delete: false },
  automation: { manage: false },
  announcements: { manage: false },
  mcp: { manage: false },
  admin: { flush: false },
  rbac: { view: false, manage: false },
};

export const DEFAULT_ROLE_PERMISSIONS = {
  Administration: {
    users: { view: true, manage: true },
    tasks: {
      view: true,
      create: true,
      update: true,
      allowedStatuses: TASK_FULL_STATUSES,
      delete: true,
      editMaster: true,
    },
    ncrs: { work: true },
    approvals: { view: true, approve: true },
    grn: { approve: false },
    traceability: { view: true },
    dirs: { manage: true },
    masters: { manage: true },
    reports: { export: true },
    complaints: { access: true, delete: true },
    automation: { manage: true },
    announcements: { manage: true },
    mcp: { manage: true },
    admin: { flush: true },
    rbac: { view: true, manage: true },
  },
  'QC Manager': {
    users: { view: true, manage: true },
    tasks: {
      view: true,
      create: true,
      update: true,
      allowedStatuses: TASK_FULL_STATUSES,
      delete: true,
      editMaster: true,
    },
    ncrs: { work: true },
    approvals: { view: true, approve: true },
    grn: { approve: true },
    traceability: { view: true },
    dirs: { manage: true },
    masters: { manage: true },
    reports: { export: true },
    complaints: { access: true, delete: false },
    automation: { manage: true },
    announcements: { manage: true },
    mcp: { manage: false },
    admin: { flush: false },
    rbac: { view: false, manage: false },
  },
  'QC Engineer': {
    users: { view: false, manage: false },
    tasks: {
      view: true,
      create: true,
      update: true,
      allowedStatuses: TASK_FULL_STATUSES,
      delete: true,
      editMaster: true,
    },
    ncrs: { work: true },
    approvals: { view: false, approve: false },
    grn: { approve: false },
    traceability: { view: true },
    dirs: { manage: true },
    masters: { manage: false },
    reports: { export: true },
    complaints: { access: false, delete: false },
    automation: { manage: false },
    announcements: { manage: false },
    mcp: { manage: false },
    admin: { flush: false },
    rbac: { view: false, manage: false },
  },
  'QC Engineer Vendor Line': {
    users: { view: false, manage: false },
    tasks: {
      view: true,
      create: true,
      update: true,
      allowedStatuses: TASK_FULL_STATUSES,
      delete: true,
      editMaster: true,
    },
    ncrs: { work: true },
    approvals: { view: false, approve: false },
    grn: { approve: false },
    traceability: { view: true },
    dirs: { manage: true },
    masters: { manage: false },
    reports: { export: true },
    complaints: { access: false, delete: false },
    automation: { manage: false },
    announcements: { manage: false },
    mcp: { manage: false },
    admin: { flush: false },
    rbac: { view: false, manage: false },
  },
  'QC Inspector': {
    users: { view: false, manage: false },
    tasks: {
      view: true,
      create: false,
      update: true,
      allowedStatuses: TASK_FULL_STATUSES,
      delete: false,
      editMaster: false,
    },
    ncrs: { work: false },
    approvals: { view: false, approve: false },
    grn: { approve: false },
    traceability: { view: false },
    dirs: { manage: true },
    masters: { manage: false },
    reports: { export: true },
    complaints: { access: true, delete: false },
    automation: { manage: false },
    announcements: { manage: false },
    mcp: { manage: false },
    admin: { flush: false },
    rbac: { view: false, manage: false },
  },
  Tester: {
    users: { view: false, manage: false },
    tasks: {
      view: true,
      create: false,
      update: true,
      allowedStatuses: TASK_FULL_STATUSES,
      delete: false,
      editMaster: false,
    },
    ncrs: { work: false },
    approvals: { view: false, approve: false },
    grn: { approve: false },
    traceability: { view: false },
    dirs: { manage: true },
    masters: { manage: false },
    reports: { export: true },
    complaints: { access: true, delete: false },
    automation: { manage: false },
    announcements: { manage: false },
    mcp: { manage: false },
    admin: { flush: false },
    rbac: { view: false, manage: false },
  },
  'Customer Support Manager (CSM)': { ...COMPLAINTS_ONLY_PERM },
  'Current Product Support Manager (CPSM)': { ...COMPLAINTS_ONLY_PERM },
};

function cloneRolePerm(base, override = {}, roleName = '') {
  const usersView = Boolean(override?.users?.view ?? base.users.view);
  const usersManage = Boolean(override?.users?.manage ?? base.users.manage);
  const approvalsApprove = Boolean(
    override?.approvals?.approve ?? override?.approvals?.view ?? base.approvals.approve
  );

  return {
    users: {
      view: usersView || usersManage,
      manage: usersManage,
    },
    tasks: {
      view: Boolean(override?.tasks?.view ?? base.tasks.view),
      create: Boolean(override?.tasks?.create ?? base.tasks.create),
      update: Boolean(override?.tasks?.update ?? base.tasks.update),
      allowedStatuses: [...TASK_FULL_STATUSES],
      delete: Boolean(override?.tasks?.delete ?? base.tasks.delete),
      editMaster: Boolean(override?.tasks?.editMaster ?? base.tasks.editMaster),
    },
    ncrs: {
      work: Boolean(override?.ncrs?.work ?? base.ncrs.work),
    },
    approvals: {
      view: approvalsApprove,
      approve: approvalsApprove,
    },
    grn: {
      // Strictly QC Manager only
      approve: roleName === 'QC Manager',
    },
    traceability: {
      view: Boolean(override?.traceability?.view ?? base.traceability.view),
    },
    dirs: {
      manage: Boolean(override?.dirs?.manage ?? base.dirs?.manage ?? false),
    },
    masters: {
      manage: Boolean(override?.masters?.manage ?? base.masters?.manage ?? false),
    },
    reports: {
      export: Boolean(override?.reports?.export ?? base.reports?.export ?? false),
    },
    complaints: {
      access: Boolean(override?.complaints?.access ?? base.complaints?.access ?? true),
      delete: Boolean(override?.complaints?.delete ?? base.complaints?.delete ?? false),
    },
    automation: {
      manage: Boolean(override?.automation?.manage ?? base.automation?.manage ?? false),
    },
    announcements: {
      manage: Boolean(override?.announcements?.manage ?? base.announcements?.manage ?? false),
    },
    mcp: {
      manage: Boolean(override?.mcp?.manage ?? base.mcp?.manage ?? false),
    },
    admin: {
      flush: Boolean(override?.admin?.flush ?? base.admin?.flush ?? false),
    },
    rbac: {
      view: Boolean(override?.rbac?.view ?? base.rbac?.view ?? false),
      manage: Boolean(override?.rbac?.manage ?? base.rbac?.manage ?? false),
    },
  };
}

export function normalizeRolePermissionsMap(rawMap = {}) {
  const next = {
    Administration: cloneRolePerm(DEFAULT_ROLE_PERMISSIONS.Administration, {}, 'Administration'),
  };
  for (const role of EDITABLE_ROLES) {
    next[role] = cloneRolePerm(DEFAULT_ROLE_PERMISSIONS[role], rawMap?.[role] || {}, role);
  }
  return next;
}

let activeRolePermissions = normalizeRolePermissionsMap(DEFAULT_ROLE_PERMISSIONS);

export const ROLE_PERMISSIONS = activeRolePermissions;

export function getActiveRolePermissions() {
  return normalizeRolePermissionsMap(activeRolePermissions);
}

export function setActiveRolePermissions(rawMap = {}) {
  const normalized = normalizeRolePermissionsMap(rawMap);
  for (const role of ROLES) {
    activeRolePermissions[role] = normalized[role];
  }
  return getActiveRolePermissions();
}

export function resetActiveRolePermissions() {
  return setActiveRolePermissions(DEFAULT_ROLE_PERMISSIONS);
}

export function normalizeEmail(email = '') {
  return String(email).trim().toLowerCase();
}

export function resolveUserRole(email, currentRole) {
  if (normalizeEmail(email) === PRIMARY_ADMIN_EMAIL) {
    return 'Administration';
  }
  if (ROLES.includes(currentRole)) {
    return currentRole;
  }
  return DEFAULT_ROLE;
}

export function getPermissionsForRole(role) {
  return activeRolePermissions[role] || activeRolePermissions[DEFAULT_ROLE];
}
