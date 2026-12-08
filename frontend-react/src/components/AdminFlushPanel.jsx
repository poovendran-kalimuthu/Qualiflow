import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { qmsApi } from '../api/client.js';
import { notifyError } from '../utils/toastBus.js';
import Modal from './Modal.jsx';
import { SyncStatusBadge } from './SkeletonLoaders.jsx';

const CONFIRM_PHRASE = 'FLUSH DATABASE';

const PRESET_MODES = [
  {
    id: 'all_operational',
    title: 'Full Operational Flush',
    badge: 'Keep Users & RBAC',
    tone: 'danger',
    description:
      'Purges Tasks (IIR/FIR/VIR/GRN), NCRs, DRNs, Daily Work Logs (DIR), and resets all serial counters to 0001.',
  },
  {
    id: 'selective',
    title: 'Selective Collection Flush',
    badge: 'Custom Scope',
    tone: 'amber',
    description:
      'Choose specific collections, closed-only archival purge, age cutoff (older than N days), and optional counter reset.',
  },
  {
    id: 'counters_only',
    title: 'Reset Serial Counters Only',
    badge: 'Keep Records',
    tone: 'indigo',
    description:
      'Resets IIR, NCR, DRN, and DIR numbering sequences back to 0001 while retaining all existing records.',
  },
  {
    id: 'rbac_reset',
    title: 'Reset RBAC Overrides',
    badge: 'Factory Roles',
    tone: 'slate',
    description:
      'Clears saved custom RBAC permission overrides so all non-Admin roles revert immediately to default policies.',
  },
];

const SELECTIVE_TARGETS = [
  {
    id: 'tasks',
    label: 'Tasks & Inspections (IIR / FIR / VIR / GRN)',
    description: 'Removes inspection task records, measurements, and GRN closure records.',
    countKey: 'tasks',
    closedKey: 'tasksClosed',
  },
  {
    id: 'ncrs',
    label: 'NCR Records (Non-Conformance Reports)',
    description: 'Removes NCR records awaiting or completed in QC Manager review (without DRN).',
    countKey: 'ncrs',
    closedKey: 'ncrsClosed',
  },
  {
    id: 'drns',
    label: 'DRN Records (Discrepant Rejection Notes)',
    description: 'Removes rejected lots registered under DRN workflow and closure logs.',
    countKey: 'drns',
    closedKey: 'drnsApproved',
  },
  {
    id: 'dirs',
    label: 'Daily Inspection Reports (DIR Work Logs)',
    description: 'Removes inspector daily work logs, draft/submitted entries, and approvals.',
    countKey: 'dirs',
    closedKey: 'dirsApproved',
  },
  {
    id: 'counters',
    label: 'Serial Counters (IIR, NCR, DRN, DIR)',
    description: 'Resets next generated document numbers back to 0001.',
    countKey: 'counters',
    closedKey: null,
  },
  {
    id: 'rbac',
    label: 'Custom RBAC Policy Overrides',
    description: 'Deletes custom Role Permission matrix document and reloads defaults.',
    countKey: 'rbacconfigs',
    closedKey: null,
  },
  {
    id: 'legacy',
    label: 'Legacy Audit & QA Collections',
    description: 'Clears legacy audits, nonconformances, and qualitydocuments if present.',
    countKey: 'legacy',
    closedKey: null,
  },
  {
    id: 'users',
    label: 'User Accounts (Team Directory)',
    description: 'Deletes non-Admin, selected role, or all other user accounts (your active Admin login stays safe).',
    countKey: 'usersNonAdmin',
    closedKey: null,
    isUserTarget: true,
  },
];

const USER_POLICY_OPTIONS = [
  {
    id: 'non_admin',
    label: 'Non-Admin Team Users Only',
    description: 'Removes Managers, Engineers, and Inspectors. Keeps all Administration logins.',
  },
  {
    id: 'by_role',
    label: 'Selected Role(s) Only',
    description: 'Delete only specific roles (e.g., QC Inspector or QC Engineer test accounts).',
  },
  {
    id: 'all_except_self',
    label: 'All Users Except Current Admin',
    description: 'Deletes every other user including secondary Admins; keeps only your session.',
  },
];

const FALLBACK_ROLES = [
  'QC Manager',
  'QC Engineer',
  'QC Engineer Vendor Line',
  'QC Inspector',
  'Administration',
];

const SCOPE_OPTIONS = [
  {
    id: 'all',
    label: 'All Records in Selected Collections',
    hint: 'Deletes every matching document regardless of status or date.',
  },
  {
    id: 'closed_only',
    label: 'Closed / Approved Historical Only',
    hint: 'Keeps active in-progress workflows intact; only removes Complete, Closed, or Approved rows.',
  },
  {
    id: 'older_than_days',
    label: 'Created Older Than N Days',
    hint: 'Retains recent activity and deletes records created before the cutoff window.',
  },
];

export default function AdminFlushPanel({
  user,
  onOpenPassword,
  onFlushCompleted,
}) {
  const [summary, setSummary] = useState(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [mode, setMode] = useState('selective');
  const [scope, setScope] = useState('all');
  const [olderThanDays, setOlderThanDays] = useState('30');
  const [selectedTargets, setSelectedTargets] = useState(['tasks', 'ncrs', 'drns', 'dirs']);
  const [resetCounters, setResetCounters] = useState(true);
  const [includeUsersInAll, setIncludeUsersInAll] = useState(false);
  const [userFlushPolicy, setUserFlushPolicy] = useState('non_admin');
  const [selectedUserRoles, setSelectedUserRoles] = useState(['QC Inspector']);
  const [confirmUserDeletion, setConfirmUserDeletion] = useState(false);

  const [verifyOpen, setVerifyOpen] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState('');
  const [executing, setExecuting] = useState(false);
  const [lastResult, setLastResult] = useState(null);

  const loadSummary = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoadingSummary(true);
    try {
      const res = await qmsApi.getAdminFlushSummary();
      if (res?.data) {
        setSummary(res.data);
      }
    } catch (err) {
      notifyError(err.message || 'Unable to load database summary.', 'Database Flush');
    } finally {
      setLoadingSummary(false);
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const counts = summary?.counts || {};
  const preservedUsers = summary?.preserved?.users ?? 0;
  const usersByRole = counts.usersByRole || {};
  const availableRoles = useMemo(() => {
    const serverRoles = Array.isArray(summary?.roles) && summary.roles.length > 0 ? summary.roles : [];
    const list = serverRoles.length > 0 ? serverRoles : FALLBACK_ROLES;
    return [
      ...list.filter((r) => r !== 'Administration'),
      ...list.filter((r) => r === 'Administration'),
    ];
  }, [summary]);
  const hasPassword = Boolean(summary?.adminUser?.hasPassword ?? user?.hasPassword);
  const adminEmail = summary?.adminUser?.email || user?.email || '';

  const effectiveTargets = useMemo(() => {
    if (mode === 'all_operational') {
      const list = ['tasks', 'ncrs', 'drns', 'dirs', 'counters', 'legacy'];
      if (includeUsersInAll) list.push('users');
      return list;
    }
    if (mode === 'counters_only') {
      return ['counters'];
    }
    if (mode === 'rbac_reset') {
      return ['rbac'];
    }
    const base = new Set(selectedTargets);
    if (resetCounters) base.add('counters');
    return Array.from(base);
  }, [mode, selectedTargets, resetCounters, includeUsersInAll]);

  const usersTargeted = effectiveTargets.includes('users');
  const activeUserPolicy = mode === 'all_operational' ? 'non_admin' : userFlushPolicy;

  const estimatedUsersToDelete = useMemo(() => {
    if (!usersTargeted) return 0;
    if (activeUserPolicy === 'non_admin') {
      return Number(counts.usersNonAdmin ?? 0);
    }
    if (activeUserPolicy === 'all_except_self') {
      return Number(counts.usersDeletableExceptSelf ?? Math.max(0, preservedUsers - 1));
    }
    let total = 0;
    for (const role of selectedUserRoles) {
      const roleCount = Number(usersByRole[role] ?? 0);
      total += role === 'Administration' ? Math.max(0, roleCount - 1) : roleCount;
    }
    return total;
  }, [
    usersTargeted,
    activeUserPolicy,
    counts.usersNonAdmin,
    counts.usersDeletableExceptSelf,
    preservedUsers,
    selectedUserRoles,
    usersByRole,
  ]);

  const effectiveScope =
    mode === 'counters_only' || mode === 'rbac_reset' ? 'all' : scope;

  const estimatedAffectedDocs = useMemo(() => {
    if (!summary) return 0;
    let total = 0;
    for (const key of effectiveTargets) {
      if (key === 'users') {
        total += estimatedUsersToDelete;
        continue;
      }
      const targetDef = SELECTIVE_TARGETS.find((t) => t.id === key);
      if (!targetDef) continue;
      if (effectiveScope === 'closed_only' && targetDef.closedKey) {
        total += Number(counts[targetDef.closedKey] || 0);
      } else {
        total += Number(counts[targetDef.countKey] || 0);
      }
    }
    return total;
  }, [summary, effectiveTargets, effectiveScope, counts, estimatedUsersToDelete]);

  function toggleTarget(targetId) {
    setSelectedTargets((prev) =>
      prev.includes(targetId) ? prev.filter((id) => id !== targetId) : [...prev, targetId]
    );
  }

  function toggleUserRole(role) {
    setSelectedUserRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  }

  function openVerificationModal() {
    if (effectiveTargets.length === 0) {
      notifyError(
        'Select at least one collection target or counter reset before flushing.',
        'Selection Required'
      );
      return;
    }
    if (usersTargeted && activeUserPolicy === 'by_role' && selectedUserRoles.length === 0) {
      notifyError(
        'Select at least one user role to delete under Role-based User Deletion.',
        'Role Selection Required'
      );
      return;
    }
    if (effectiveScope === 'older_than_days') {
      const days = Number(olderThanDays);
      if (!Number.isInteger(days) || days < 1 || days > 3650) {
        notifyError(
          'Enter a valid retention window between 1 and 3650 days.',
          'Invalid Retention Window'
        );
        return;
      }
    }
    setConfirmPhrase('');
    setAdminPassword('');
    setShowPassword(false);
    setVerifyEmail('');
    setConfirmUserDeletion(false);
    setVerifyOpen(true);
  }

  async function handleConfirmFlush(e) {
    e.preventDefault();
    const typedPhrase = confirmPhrase.trim();
    if (typedPhrase !== CONFIRM_PHRASE) {
      notifyError(
        `Type exact confirmation phrase "${CONFIRM_PHRASE}" to proceed.`,
        'Verification Required'
      );
      return;
    }
    if (hasPassword && !adminPassword) {
      notifyError(
        'Enter your Administrator password to verify this database flush.',
        'Password Required'
      );
      return;
    }
    if (!hasPassword && verifyEmail.trim().toLowerCase() !== adminEmail.toLowerCase()) {
      notifyError(
        'Enter your exact Administrator email address (or set a password first) to verify.',
        'Verification Required'
      );
      return;
    }
    if (usersTargeted && !confirmUserDeletion) {
      notifyError(
        'Acknowledge user account deletion before executing the flush.',
        'Acknowledgement Required'
      );
      return;
    }

    setExecuting(true);
    try {
      const payload = {
        mode,
        scope: effectiveScope,
        olderThanDays:
          effectiveScope === 'older_than_days' ? Number(olderThanDays) : undefined,
        targets: effectiveTargets,
        resetCounters:
          mode === 'all_operational' || mode === 'counters_only' || resetCounters,
        includeUsers: mode === 'all_operational' ? includeUsersInAll : undefined,
        userFlushPolicy: usersTargeted ? activeUserPolicy : undefined,
        userRoles:
          usersTargeted && activeUserPolicy === 'by_role' ? selectedUserRoles : undefined,
        confirmUserDeletion: usersTargeted ? confirmUserDeletion : false,
        confirmPhrase: typedPhrase,
        password: hasPassword ? adminPassword : '',
        verifyEmail: !hasPassword ? verifyEmail.trim() : '',
      };
      const res = await qmsApi.executeAdminDbFlush(payload);
      const data = res?.data || {};
      setLastResult(data);
      setVerifyOpen(false);
      setAdminPassword('');
      setConfirmPhrase('');
      setVerifyEmail('');
      await loadSummary({ silent: true });
      if (onFlushCompleted) {
        await onFlushCompleted(data);
      }
    } catch (err) {
      notifyError(err.message || 'Database flush failed.', 'Flush Failed');
    } finally {
      setExecuting(false);
    }
  }

  return (
    <section className="panel flush-panel" aria-label="Database Flush Utility">
      <div className="panel-header">
        <div>
          <div className="flush-title-row">
            <span className="flush-title-badge">
              <ShieldAlert size={16} />
              <span>Administration Only</span>
            </span>
            <h2>Database Flush &amp; Counter Maintenance</h2>
          </div>
          <p className="panel-subtitle">
            Purge operational QMS data, trim closed history, or reset document serial numbers with mandatory Administrator verification.
          </p>
        </div>

        <div className="flush-header-actions">
          {loadingSummary && <SyncStatusBadge label="Scanning collections..." />}
          <button
            type="button"
            className="btn btn-ghost flush-refresh-btn"
            onClick={() => loadSummary()}
            disabled={loadingSummary || executing}
          >
            <RefreshCw size={14} />
            <span>Refresh Counts</span>
          </button>
        </div>
      </div>

      {/* User Directory Protection / Deletion Status Banner */}
      {usersTargeted ? (
        <div className="flush-user-danger-banner">
          <div className="flush-protected-left">
            <span className="flush-user-danger-icon">
              <AlertTriangle size={18} />
            </span>
            <div>
              <div className="flush-banner-title">
                User Deletion Armed (~{estimatedUsersToDelete} of {preservedUsers} account
                {preservedUsers === 1 ? '' : 's'} targeted)
              </div>
              <div className="flush-banner-sub">
                Deleted users lose sign-in access immediately. Your active Administration login (
                <code>{adminEmail}</code>) is always excluded so you cannot lock yourself out.
              </div>
            </div>
          </div>
          <span className="flush-user-danger-pill">
            <ShieldAlert size={14} />
            <span>Users Included</span>
          </span>
        </div>
      ) : (
        <div className="flush-protected-banner">
          <div className="flush-protected-left">
            <span className="flush-protected-icon">
              <Users size={18} />
            </span>
            <div>
              <div className="flush-banner-title">
                User Directory Protected ({preservedUsers} account
                {preservedUsers === 1 ? '' : 's'} · {counts.usersAdmin ?? 0} Admin /{' '}
                {counts.usersNonAdmin ?? 0} Team)
              </div>
              <div className="flush-banner-sub">
                The <code>users</code> collection stays untouched unless you explicitly include{' '}
                <strong>User Accounts</strong> in Selective Flush or opt in below.
              </div>
            </div>
          </div>
          <span className="flush-protected-pill">
            <ShieldCheck size={14} />
            <span>Users Preserved</span>
          </span>
        </div>
      )}

      {/* Live Collection Inventory */}
      <div className="flush-stats-grid" aria-label="Collection counts">
        <div className="flush-stat-card">
          <div className="flush-stat-label">Tasks / IIR / GRN</div>
          <div className="flush-stat-value">{counts.tasks ?? 0}</div>
          <div className="flush-stat-sub">
            {counts.tasksActive ?? 0} active · {counts.tasksClosed ?? 0} complete/closed
          </div>
        </div>
        <div className="flush-stat-card">
          <div className="flush-stat-label">NCR Records</div>
          <div className="flush-stat-value">{counts.ncrs ?? 0}</div>
          <div className="flush-stat-sub">{counts.ncrsClosed ?? 0} closed / deviated</div>
        </div>
        <div className="flush-stat-card">
          <div className="flush-stat-label">DRN Records</div>
          <div className="flush-stat-value">{counts.drns ?? 0}</div>
          <div className="flush-stat-sub">{counts.drnsApproved ?? 0} approved / closed</div>
        </div>
        <div className="flush-stat-card">
          <div className="flush-stat-label">Daily Logs (DIR)</div>
          <div className="flush-stat-value">{counts.dirs ?? 0}</div>
          <div className="flush-stat-sub">
            {counts.dirsPendingOrDraft ?? 0} draft/pending · {counts.dirsApproved ?? 0} approved
          </div>
        </div>
        <div className="flush-stat-card">
          <div className="flush-stat-label">Serial Counters</div>
          <div className="flush-stat-value">{counts.counters ?? 0}</div>
          <div className="flush-stat-sub">
            IIR {counts.countersDetail?.iir ?? 0} · NCR {counts.countersDetail?.ncr ?? 0} · DRN{' '}
            {counts.countersDetail?.drn ?? 0} · DIR {counts.countersDetail?.dir ?? 0}
          </div>
        </div>
        <div className="flush-stat-card">
          <div className="flush-stat-label">RBAC &amp; Legacy QA</div>
          <div className="flush-stat-value">
            {(counts.rbacconfigs ?? 0) + (counts.legacy ?? 0)}
          </div>
          <div className="flush-stat-sub">
            {counts.rbacconfigs ?? 0} RBAC override · {counts.legacy ?? 0} legacy docs
          </div>
        </div>
      </div>

      {lastResult && (
        <div className="flush-result-banner" role="status">
          <CheckCircle2 size={18} />
          <div>
            <div className="flush-result-title">
              Last Flush Executed ({lastResult.totalDeleted ?? 0} document
              {lastResult.totalDeleted === 1 ? '' : 's'} removed ·{' '}
              {lastResult.preservedUsersCount ?? preservedUsers} users preserved)
            </div>
            <div className="flush-result-sub">
              Mode: <code>{lastResult.mode}</code> · Scope: <code>{lastResult.scope}</code> ·
              Deleted: Tasks {lastResult.deletedCounts?.tasks ?? 0}, NCRs{' '}
              {lastResult.deletedCounts?.ncrs ?? 0}, DRNs {lastResult.deletedCounts?.drns ?? 0},
              DIRs {lastResult.deletedCounts?.dirs ?? 0}, Counters{' '}
              {lastResult.deletedCounts?.counters ?? 0}, RBAC{' '}
              {lastResult.deletedCounts?.rbacconfigs ?? 0}, Legacy{' '}
              {lastResult.deletedCounts?.legacy ?? 0}, Users{' '}
              {lastResult.deletedCounts?.users ?? 0}
            </div>
          </div>
        </div>
      )}

      {/* Preset Mode Selector */}
      <div className="flush-section-block">
        <div className="flush-section-head">
          <h3>1. Choose Flush Operation Mode</h3>
          <span>Each mode is gated by Administrator confirmation &amp; credential check</span>
        </div>

        <div className="flush-preset-grid">
          {PRESET_MODES.map((preset) => {
            const active = mode === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className={`flush-preset-card tone-${preset.tone} ${active ? 'is-selected' : ''}`}
                onClick={() => setMode(preset.id)}
              >
                <div className="flush-preset-top">
                  <span className="flush-preset-title">{preset.title}</span>
                  <span className="flush-preset-badge">{preset.badge}</span>
                </div>
                <p className="flush-preset-desc">{preset.description}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scope & Selective Builder */}
      {(mode === 'selective' || mode === 'all_operational') && (
        <div className="flush-section-block">
          <div className="flush-section-head">
            <h3>
              {mode === 'selective'
                ? '2. Select Collections & Retention Scope'
                : '2. Scope & Targets Included'}
            </h3>
            <span>
              Estimated documents affected: <strong>{estimatedAffectedDocs}</strong>
            </span>
          </div>

          <div className="flush-scope-row" role="radiogroup" aria-label="Flush scope">
            {SCOPE_OPTIONS.map((opt) => {
              const selected = scope === opt.id;
              return (
                <label
                  key={opt.id}
                  className={`flush-scope-chip ${selected ? 'is-selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="flushScope"
                    value={opt.id}
                    checked={selected}
                    onChange={() => setScope(opt.id)}
                  />
                  <div>
                    <strong>{opt.label}</strong>
                    <span>{opt.hint}</span>
                  </div>
                </label>
              );
            })}
          </div>

          {scope === 'older_than_days' && (
            <div className="flush-days-box">
              <label htmlFor="flushOlderThanDays">Delete records created more than</label>
              <input
                id="flushOlderThanDays"
                type="number"
                min={1}
                max={3650}
                value={olderThanDays}
                onChange={(e) => setOlderThanDays(e.target.value)}
              />
              <span>days ago (today&apos;s and recent logs stay untouched).</span>
            </div>
          )}

          {mode === 'all_operational' && (
            <label className="flush-counter-toggle is-danger-opt">
              <input
                type="checkbox"
                checked={includeUsersInAll}
                onChange={(e) => setIncludeUsersInAll(e.target.checked)}
              />
              <Users size={15} />
              <span>
                Also delete all <strong>non-Admin</strong> user accounts ({counts.usersNonAdmin ?? 0}{' '}
                accounts — keeps all Administration logins)
              </span>
            </label>
          )}

          {mode === 'selective' && (
            <>
              <div className="flush-targets-grid">
                {SELECTIVE_TARGETS.map((target) => {
                  const checked = selectedTargets.includes(target.id);
                  const totalCount = target.isUserTarget
                    ? estimatedUsersToDelete
                    : counts[target.countKey] ?? 0;
                  const closedCount = target.closedKey ? counts[target.closedKey] ?? 0 : null;
                  return (
                    <label
                      key={target.id}
                      className={`flush-target-item ${checked ? 'is-checked' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTarget(target.id)}
                      />
                      <div className="flush-target-meta">
                        <div className="flush-target-head">
                          <strong>{target.label}</strong>
                          <span className="flush-target-count">
                            {target.isUserTarget
                              ? `${
                                  checked ? estimatedUsersToDelete : counts.usersNonAdmin ?? 0
                                } targeted / ${preservedUsers} total`
                              : scope === 'closed_only' && closedCount !== null
                                ? `${closedCount} closed / ${totalCount} total`
                                : `${totalCount} docs`}
                          </span>
                        </div>
                        <span>{target.description}</span>
                      </div>
                    </label>
                  );
                })}
              </div>

              {selectedTargets.includes('users') && (
                <div className="flush-user-policy-box">
                  <div className="flush-user-policy-head">
                    <strong>User Deletion Policy</strong>
                    <span>
                      Targeting ~{estimatedUsersToDelete} of {preservedUsers} account
                      {preservedUsers === 1 ? '' : 's'} (Your active Admin session is always kept)
                    </span>
                  </div>

                  <div className="flush-user-policy-grid" role="radiogroup" aria-label="User deletion policy">
                    {USER_POLICY_OPTIONS.map((opt) => {
                      const selected = userFlushPolicy === opt.id;
                      return (
                        <label
                          key={opt.id}
                          className={`flush-scope-chip ${selected ? 'is-selected-danger' : ''}`}
                        >
                          <input
                            type="radio"
                            name="userFlushPolicy"
                            value={opt.id}
                            checked={selected}
                            onChange={() => setUserFlushPolicy(opt.id)}
                          />
                          <div>
                            <strong>{opt.label}</strong>
                            <span>{opt.description}</span>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  {userFlushPolicy === 'by_role' && (
                    <div className="flush-role-chips" role="group" aria-label="Roles to delete">
                      {availableRoles.map((role) => {
                        const isRoleChecked = selectedUserRoles.includes(role);
                        const rawCount = Number(usersByRole[role] ?? 0);
                        const deletableCount =
                          role === 'Administration' ? Math.max(0, rawCount - 1) : rawCount;
                        return (
                          <label
                            key={role}
                            className={`flush-role-chip ${isRoleChecked ? 'is-checked' : ''}`}
                          >
                            <input
                              type="checkbox"
                              checked={isRoleChecked}
                              onChange={() => toggleUserRole(role)}
                            />
                            <span>
                              {role === 'Administration' ? 'Administration (other Admins)' : role}
                            </span>
                            <strong>{deletableCount}</strong>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <label className="flush-counter-toggle">
                <input
                  type="checkbox"
                  checked={resetCounters || selectedTargets.includes('counters')}
                  onChange={(e) => setResetCounters(e.target.checked)}
                />
                <RotateCcw size={15} />
                <span>
                  Also reset serial numbering counters (IIR, NCR, DRN, DIR) back to <code>0001</code>
                </span>
              </label>
            </>
          )}
        </div>
      )}

      {/* Action Footer */}
      <div className={`flush-action-footer ${usersTargeted ? 'is-user-danger' : ''}`}>
        <div className="flush-action-summary">
          <span className="flush-footer-icon">
            <Database size={18} />
          </span>
          <div>
            <div className="flush-footer-title">
              Ready to Flush:{' '}
              {effectiveTargets.length > 0 ? effectiveTargets.join(', ').toUpperCase() : 'None'}
            </div>
            <div className="flush-footer-meta">
              Scope: <strong>{effectiveScope.replace(/_/g, ' ')}</strong> · Verification:{' '}
              <strong>
                {hasPassword
                  ? 'Admin Password + Phrase'
                  : 'Admin Email + Phrase (Password Optional / Recommended)'}
              </strong>
            </div>
          </div>
        </div>

        <div className="flush-action-buttons">
          {!hasPassword && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onOpenPassword}
            >
              <KeyRound size={15} />
              <span>Set Admin Password</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-danger-solid"
            onClick={openVerificationModal}
            disabled={executing || loadingSummary}
          >
            <Trash2 size={15} />
            <span>Verify &amp; Flush Selected Data...</span>
          </button>
        </div>
      </div>

      {/* Security Verification Modal */}
      <Modal
        open={verifyOpen}
        label="Verify Administrator Database Flush"
        cardClassName="modal-card-wide"
        onClose={() => {
          if (!executing) setVerifyOpen(false);
        }}
      >
        <div className="modal-header">
          <div className="modal-title-with-icon">
            <span className="flush-modal-shield">
              <ShieldAlert size={20} />
            </span>
            <div>
              <h3>Security Verification — Database Flush</h3>
              <p className="panel-subtitle" style={{ marginTop: 2 }}>
                {usersTargeted
                  ? 'Destructive action gated by Administrator verification. Targeted user accounts will be removed.'
                  : 'Destructive action gated by Administrator verification. Users remain untouched.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="modal-close-icon-btn"
            onClick={() => setVerifyOpen(false)}
            disabled={executing}
            aria-label="Close verification dialog"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleConfirmFlush} noValidate>
          <div className="flush-verify-box">
            <div className="flush-verify-row">
              <span>Operation Mode</span>
              <strong>{PRESET_MODES.find((p) => p.id === mode)?.title || mode}</strong>
            </div>
            <div className="flush-verify-row">
              <span>Target Collections</span>
              <strong>{effectiveTargets.join(', ').toUpperCase()}</strong>
            </div>
            <div className="flush-verify-row">
              <span>Retention Scope</span>
              <strong>
                {effectiveScope === 'older_than_days'
                  ? `Older than ${olderThanDays} days`
                  : effectiveScope === 'closed_only'
                    ? 'Closed / Approved Only'
                    : 'All Matching Records'}
              </strong>
            </div>
            <div className="flush-verify-row">
              <span>
                {usersTargeted ? 'Estimated Docs / Targeted Users' : 'Estimated Docs / Protected Users'}
              </span>
              <strong>
                {usersTargeted
                  ? `~${estimatedAffectedDocs} total (${estimatedUsersToDelete} user accounts · active Admin kept)`
                  : `~${estimatedAffectedDocs} to flush · ${preservedUsers} Users protected`}
              </strong>
            </div>
          </div>

          {usersTargeted && (
            <label className="flush-user-confirm-check">
              <input
                type="checkbox"
                checked={confirmUserDeletion}
                onChange={(e) => setConfirmUserDeletion(e.target.checked)}
                disabled={executing}
              />
              <span>
                I understand <strong>{estimatedUsersToDelete} user account(s)</strong> (
                {activeUserPolicy === 'non_admin'
                  ? 'Non-Admin Team Users'
                  : activeUserPolicy === 'by_role'
                    ? selectedUserRoles.join(', ')
                    : 'All Users Except Active Admin'}
                ) will be permanently deleted and immediately lose login access.
              </span>
            </label>
          )}

          <div className="flush-verify-form">
            <div className="flush-verify-field">
              <label htmlFor="flushConfirmPhrase">
                Confirmation Phrase (type <code>{CONFIRM_PHRASE}</code>) *
              </label>
              <input
                id="flushConfirmPhrase"
                type="text"
                autoComplete="off"
                placeholder={CONFIRM_PHRASE}
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                disabled={executing}
              />
            </div>

            {hasPassword ? (
              <div className="flush-verify-field">
                <label htmlFor="flushAdminPassword">
                  Administrator Password ({adminEmail}) *
                </label>
                <div className="flush-password-input-wrap">
                  <Lock size={15} className="flush-password-lock-icon" />
                  <input
                    id="flushAdminPassword"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your Administrator password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    disabled={executing}
                  />
                  <button
                    type="button"
                    className="flush-password-eye-btn"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flush-verify-field">
                <div className="flush-oauth-notice">
                  <AlertTriangle size={16} />
                  <div>
                    <strong>No Password Configured on This Admin Account</strong>
                    <span>
                      Your account uses Google OAuth without a local password. Verify by typing your exact Admin email (<code>{adminEmail}</code>), or{' '}
                      <button
                        type="button"
                        className="flush-inline-link"
                        onClick={() => {
                          setVerifyOpen(false);
                          onOpenPassword();
                        }}
                      >
                        Set an Admin Password now
                      </button>
                      .
                    </span>
                  </div>
                </div>
                <label htmlFor="flushVerifyEmail" style={{ marginTop: 8 }}>
                  Verify Administrator Email ({adminEmail}) *
                </label>
                <input
                  id="flushVerifyEmail"
                  type="email"
                  autoComplete="email"
                  placeholder={adminEmail}
                  value={verifyEmail}
                  onChange={(e) => setVerifyEmail(e.target.value)}
                  disabled={executing}
                />
              </div>
            )}
          </div>

          <div className="modal-actions modal-actions-full flush-verify-actions" style={{ marginTop: 18 }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setVerifyOpen(false)}
              disabled={executing}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-danger-solid"
              disabled={executing}
            >
              <Trash2 size={15} />
              <span>{executing ? 'Flushing Database...' : 'Confirm & Execute Flush'}</span>
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
