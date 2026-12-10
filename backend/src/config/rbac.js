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
    resource: 'users',
    action: 'view',
    label: 'View Users Directory',
    description: 'Open User Management and view team accounts',
  },
  {
    resource: 'users',
    action: 'manage',
    label: 'Create & Manage Users',
    description: 'Add, edit, change roles, and remove non-Admin users',
  },
  {
    resource: 'tasks',
    action: 'view',
    label: 'View Tasks & Registers',
    description: 'View Task Manager, NCR Register, and DRN Register',
  },
  {
    resource: 'tasks',
    action: 'create',
    label: 'Create Tasks',
    description: 'Create Inward, Device, and Vendor-line inspection tasks',
  },
  {
    resource: 'tasks',
    action: 'update',
    label: 'Work & Update IIR',
    description: 'Accept tasks, record checks, and submit IIR reports',
  },
  {
    resource: 'tasks',
    action: 'delete',
    label: 'Delete Unaccepted Tasks',
    description: 'Delete own tasks before inspector acceptance',
  },
  {
    resource: 'ncrs',
    action: 'work',
    label: 'NCR CAPA & Disposition',
    description: 'Edit Part/Vendor, add CAPA, and submit NCRs for approval',
  },
  {
    resource: 'approvals',
    action: 'approve',
    label: 'Approvals & GRN Closure',
    description: 'Access Approvals and approve Tasks, IIRs, NCRs, DRNs, and GRNs',
  },
  {
    resource: 'traceability',
    action: 'view',
    label: 'Lot Traceability',
    description: 'View end-to-end Traceability chain and export CSV reports',
  },
  {
    resource: 'complaints',
    action: 'access',
    label: 'Field Complaints Access',
    description: 'Register, inspect, update, and manage Field Complaints',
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
  },
  ncrs: { work: false },
  approvals: { view: false, approve: false },
  traceability: { view: false },
  complaints: { access: true },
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
    },
    ncrs: { work: true },
    approvals: { view: true, approve: true },
    traceability: { view: true },
    complaints: { access: true },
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
    },
    ncrs: { work: true },
    approvals: { view: true, approve: true },
    traceability: { view: true },
    complaints: { access: true },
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
    },
    ncrs: { work: true },
    approvals: { view: false, approve: false },
    traceability: { view: false },
    complaints: { access: true },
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
    },
    ncrs: { work: true },
    approvals: { view: false, approve: false },
    traceability: { view: false },
    complaints: { access: true },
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
    },
    ncrs: { work: false },
    approvals: { view: false, approve: false },
    traceability: { view: false },
    complaints: { access: true },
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
    },
    ncrs: { work: false },
    approvals: { view: false, approve: false },
    traceability: { view: false },
    complaints: { access: true },
    rbac: { view: false, manage: false },
  },
  'Customer Support Manager (CSM)': { ...COMPLAINTS_ONLY_PERM },
  'Current Product Support Manager (CPSM)': { ...COMPLAINTS_ONLY_PERM },
};

function cloneRolePerm(base, override = {}) {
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
    },
    ncrs: {
      work: Boolean(override?.ncrs?.work ?? base.ncrs.work),
    },
    approvals: {
      view: approvalsApprove,
      approve: approvalsApprove,
    },
    traceability: {
      view: Boolean(override?.traceability?.view ?? base.traceability.view),
    },
    complaints: {
      access: Boolean(override?.complaints?.access ?? base.complaints?.access ?? true),
    },
    rbac: {
      view: Boolean(base.rbac?.view),
      manage: Boolean(base.rbac?.manage),
    },
  };
}

export function normalizeRolePermissionsMap(rawMap = {}) {
  const next = {
    Administration: cloneRolePerm(DEFAULT_ROLE_PERMISSIONS.Administration),
  };
  for (const role of EDITABLE_ROLES) {
    next[role] = cloneRolePerm(DEFAULT_ROLE_PERMISSIONS[role], rawMap?.[role] || {});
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
