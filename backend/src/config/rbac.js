export const ROLES = [
  'Administration',
  'QC Manager',
  'QC Engineer',
  'QC Inspector',
];

export const PRIMARY_ADMIN_EMAIL = 'poovendranhari@gmail.com';
export const DEFAULT_ROLE = 'QC Inspector';

const TASK_FULL_STATUSES = ['To Do', 'In Progress', 'Review', 'Complete'];

export const ROLE_PERMISSIONS = {
  Administration: {
    users: { view: true, manage: true },
    tasks: {
      view: true,
      create: true,
      update: true,
      allowedStatuses: TASK_FULL_STATUSES,
      delete: true,
    },
  },
  'QC Manager': {
    users: { view: false, manage: false },
    tasks: {
      view: true,
      create: true,
      update: true,
      allowedStatuses: TASK_FULL_STATUSES,
      delete: true,
    },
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
  },
};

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
  return ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS[DEFAULT_ROLE];
}
