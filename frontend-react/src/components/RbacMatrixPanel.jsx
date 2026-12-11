import { Fragment, useEffect, useMemo, useState } from 'react';
import { Lock, RotateCcw, Save, Search, ShieldCheck } from 'lucide-react';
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
    adminOnly: true,
  },
  {
    category: 'Users & Access',
    resource: 'rbac',
    action: 'manage',
    label: 'Modify Role Permissions',
    description: 'Update and reset role permission policies across QMS modules',
    adminOnly: true,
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
    description: 'Permanently delete field complaint records (Administration only)',
    adminOnly: true,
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
    adminOnly: true,
  },
  {
    category: 'Complaints, Automation & System',
    resource: 'admin',
    action: 'flush',
    label: 'Database Flush & Counter Reset',
    description: 'Password-verified operational data wipe and counter reset',
    adminOnly: true,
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
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [permSearch, setPermSearch] = useState('');

  useEffect(() => {
    if (rbacConfig?.permissions) {
      setDraft(clonePermissionsMap(rbacConfig.permissions));
      setError('');
    }
  }, [rbacConfig]);

  const catalog = useMemo(
    () =>
      Array.isArray(rbacConfig?.catalog) && rbacConfig.catalog.length > 0
        ? rbacConfig.catalog
        : FALLBACK_CATALOG,
    [rbacConfig]
  );

  const categories = useMemo(() => {
    const seen = new Set();
    const list = ['All'];
    for (const p of catalog) {
      const cat = p.category || 'General';
      if (!seen.has(cat)) {
        seen.add(cat);
        list.push(cat);
      }
    }
    return list;
  }, [catalog]);

  const filteredCatalog = useMemo(() => {
    const term = permSearch.trim().toLowerCase();
    return catalog.filter((perm) => {
      const cat = perm.category || 'General';
      if (categoryFilter !== 'All' && cat !== categoryFilter) return false;
      if (!term) return true;
      return (
        (perm.label || '').toLowerCase().includes(term) ||
        (perm.description || '').toLowerCase().includes(term) ||
        `${perm.resource}.${perm.action}`.toLowerCase().includes(term)
      );
    });
  }, [catalog, categoryFilter, permSearch]);

  const isDirty = useMemo(() => {
    if (!rbacConfig?.permissions) return false;
    return JSON.stringify(draft) !== JSON.stringify(rbacConfig.permissions);
  }, [draft, rbacConfig]);

  function getPermValue(role, resource, action) {
    return Boolean(draft?.[role]?.[resource]?.[action]);
  }

  function handleTogglePermission(role, perm) {
    if (role === 'Administration' || perm.qcManagerOnly || perm.adminOnly || saving || resetting) {
      return;
    }
    const { resource, action } = perm;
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

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 10,
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 14,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`approvals-tab ${categoryFilter === cat ? 'is-active' : ''}`}
              style={{ padding: '6px 12px', fontSize: '0.78rem' }}
              onClick={() => setCategoryFilter(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
        <div className="kb-search-box" style={{ minWidth: 220 }}>
          <span className="kb-search-icon" aria-hidden="true">
            <Search size={14} />
          </span>
          <input
            type="search"
            placeholder="Filter operations..."
            value={permSearch}
            onChange={(e) => setPermSearch(e.target.value)}
          />
        </div>
      </div>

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
              filteredCatalog.map((perm, idx) => {
                const key = `${perm.resource}.${perm.action}`;
                const cat = perm.category || 'General';
                const prevCat = idx > 0 ? filteredCatalog[idx - 1].category || 'General' : null;
                const showGroupHeader = cat !== prevCat;
                return (
                  <Fragment key={key}>
                    {showGroupHeader && (
                      <tr>
                        <td
                          colSpan={ROLE_META.length + 1}
                          style={{
                            background: '#f8fafc',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            letterSpacing: '0.05em',
                            color: '#475569',
                            padding: '8px 12px',
                            borderTop: '1px solid #e2e8f0',
                            borderBottom: '1px solid #e2e8f0',
                          }}
                        >
                          {cat}
                        </td>
                      </tr>
                    )}
                    <tr>
                      <td>
                        <div className="rbac-perm-meta">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <strong>{perm.label}</strong>
                            <code style={{ fontSize: '0.7rem', color: '#64748b' }}>{key}</code>
                            {perm.qcManagerOnly && (
                              <span className="rbac-role-locked" title="Restricted strictly to QC Manager">
                                <Lock size={10} strokeWidth={2} aria-hidden="true" />
                                <span>QC Manager Only</span>
                              </span>
                            )}
                            {perm.adminOnly && (
                              <span className="rbac-role-locked" title="Restricted strictly to Administration">
                                <Lock size={10} strokeWidth={2} aria-hidden="true" />
                                <span>Admin Only</span>
                              </span>
                            )}
                          </div>
                          <span>{perm.description}</span>
                        </div>
                      </td>
                      {ROLE_META.map((item) => {
                        const isLockedCell =
                          item.locked || Boolean(perm.qcManagerOnly) || Boolean(perm.adminOnly);
                        const checked = perm.qcManagerOnly
                          ? item.role === 'QC Manager'
                          : perm.adminOnly
                            ? item.role === 'Administration'
                            : item.locked
                              ? true
                              : getPermValue(item.role, perm.resource, perm.action);
                        return (
                          <td key={item.role} className="rbac-toggle-cell">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={checked}
                              aria-label={`${perm.label} for ${item.role}`}
                              disabled={isLockedCell || saving || resetting}
                              className={`rbac-toggle ${checked ? 'is-on' : ''} ${
                                isLockedCell ? 'is-locked' : ''
                              }`}
                              onClick={() => handleTogglePermission(item.role, perm)}
                            >
                              <span className="rbac-toggle-knob" />
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
