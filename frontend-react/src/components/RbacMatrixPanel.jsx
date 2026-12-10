import { useEffect, useMemo, useState } from 'react';
import { Lock, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { RbacSkeletonRows, SyncStatusBadge } from './SkeletonLoaders.jsx';
import { reportAlert } from '../utils/toastBus.js';

const ROLE_META = [
  { role: 'Administration', pill: 'um-role-admin', locked: true },
  { role: 'QC Manager', pill: 'um-role-manager', locked: false },
  { role: 'QC Engineer', pill: 'um-role-engineer', locked: false },
  { role: 'QC Engineer Vendor Line', pill: 'um-role-vendor-engineer', locked: false },
  { role: 'QC Inspector', pill: 'um-role-inspector', locked: false },
  { role: 'Tester', pill: 'um-role-inspector', locked: false },
  { role: 'Customer Support Manager (CSM)', pill: 'um-role-manager', locked: false },
  { role: 'Current Product Support Manager (CPSM)', pill: 'um-role-engineer', locked: false },
];

const FALLBACK_CATALOG = [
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

function clonePermissionsMap(source = {}) {
  return JSON.parse(JSON.stringify(source || {}));
}

export default function RbacMatrixPanel({
  rbacConfig = null,
  loading = false,
  onSaveRbac,
  onResetRbac,
}) {
  const [draft, setDraft] = useState(() =>
    clonePermissionsMap(rbacConfig?.permissions || {})
  );
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (rbacConfig?.permissions) {
      setDraft(clonePermissionsMap(rbacConfig.permissions));
      setError('');
    }
  }, [rbacConfig]);

  const catalog =
    Array.isArray(rbacConfig?.catalog) && rbacConfig.catalog.length > 0
      ? rbacConfig.catalog
      : FALLBACK_CATALOG;

  const isDirty = useMemo(() => {
    if (!rbacConfig?.permissions) return false;
    return JSON.stringify(draft) !== JSON.stringify(rbacConfig.permissions);
  }, [draft, rbacConfig]);

  function getPermValue(role, resource, action) {
    return Boolean(draft?.[role]?.[resource]?.[action]);
  }

  function handleTogglePermission(role, resource, action) {
    if (role === 'Administration' || saving || resetting) return;
    setError('');
    setDraft((prev) => {
      const next = clonePermissionsMap(prev);
      if (!next[role]) next[role] = {};
      if (!next[role][resource]) next[role][resource] = {};
      const nextVal = !Boolean(next[role][resource][action]);
      next[role][resource][action] = nextVal;

      if (resource === 'users' && action === 'manage' && nextVal) {
        next[role].users.view = true;
      }
      if (resource === 'users' && action === 'view' && !nextVal) {
        next[role].users.manage = false;
      }
      if (resource === 'approvals' && action === 'approve') {
        next[role].approvals.view = nextVal;
      }
      return next;
    });
  }

  async function handleSave() {
    if (!onSaveRbac || saving || resetting) return;
    setError('');
    setSaving(true);
    try {
      await onSaveRbac(draft);
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to update access control.', 'Access Control');
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    if (!onResetRbac || saving || resetting) return;
    setError('');
    setResetting(true);
    try {
      await onResetRbac();
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to reset access control.', 'Access Control');
    } finally {
      setResetting(false);
    }
  }

  const lastUpdatedLabel = rbacConfig?.updatedAt
    ? `Updated ${new Date(rbacConfig.updatedAt).toLocaleString()}${
        rbacConfig.updatedByName ? ` by ${rbacConfig.updatedByName}` : ''
      }`
    : 'Default RBAC policy active';

  return (
    <section className="panel" aria-label="Admin Access Control">
      <div className="panel-header ncr-header-bar">
        <div>
          <div className="iir-band-title">
            <h2>Access Control &amp; Role Permissions</h2>
            <span className="rbac-lock-pill">
              <ShieldCheck size={13} strokeWidth={2} aria-hidden="true" />
              <span>Admin Controlled</span>
            </span>
          </div>
          <p className="panel-subtitle">
            Toggle module and action permissions per role in real time. Administration remains
            locked with full access. · <span>{lastUpdatedLabel}</span>
          </p>
        </div>

        <div className="kb-header-right">
          {loading && <SyncStatusBadge label="Syncing permissions..." />}

          <button
            type="button"
            className="btn btn-ghost tm-btn-icon"
            disabled={loading || saving || resetting}
            onClick={handleReset}
          >
            <RotateCcw size={14} strokeWidth={1.85} aria-hidden="true" />
            <span>{resetting ? 'Resetting...' : 'Reset Defaults'}</span>
          </button>

          <button
            type="button"
            className="btn btn-primary tm-btn-icon"
            disabled={loading || saving || resetting || !isDirty}
            onClick={handleSave}
          >
            <Save size={14} strokeWidth={1.85} aria-hidden="true" />
            <span>{saving ? 'Saving...' : isDirty ? 'Save Access Control' : 'Saved'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="auth-error" role="alert" style={{ marginBottom: 14 }}>
          {error}
        </div>
      )}

      <div className="table-wrap">
        <table className="rbac-matrix-table">
          <thead>
            <tr>
              <th>Permission / Capability</th>
              {ROLE_META.map((item) => (
                <th key={item.role} className="rbac-role-col">
                  <div className="rbac-role-head">
                    <span className={`um-role-pill ${item.pill}`}>{item.role}</span>
                    {item.locked && (
                      <span className="rbac-role-locked" title="Administration permissions are locked">
                        <Lock size={11} strokeWidth={2} aria-hidden="true" />
                        <span>Locked</span>
                      </span>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading || !rbacConfig?.permissions ? (
              <RbacSkeletonRows count={6} />
            ) : (
              catalog.map((perm) => {
                const key = `${perm.resource}.${perm.action}`;
                return (
                  <tr key={key}>
                    <td>
                      <div className="rbac-perm-meta">
                        <strong>{perm.label}</strong>
                        <span>{perm.description}</span>
                      </div>
                    </td>
                    {ROLE_META.map((item) => {
                      const checked = item.locked
                        ? true
                        : getPermValue(item.role, perm.resource, perm.action);
                      return (
                        <td key={item.role} className="rbac-toggle-cell">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={checked}
                            aria-label={`${perm.label} for ${item.role}`}
                            disabled={item.locked || saving || resetting}
                            className={`rbac-toggle ${checked ? 'is-on' : ''} ${
                              item.locked ? 'is-locked' : ''
                            }`}
                            onClick={() =>
                              handleTogglePermission(item.role, perm.resource, perm.action)
                            }
                          >
                            <span className="rbac-toggle-knob" />
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
