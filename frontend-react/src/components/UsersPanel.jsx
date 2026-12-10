import { useMemo, useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import Modal from './Modal.jsx';
import CustomSelect, { handleFormEnterAdvance } from './CustomSelect.jsx';
import { SyncStatusBadge, UsersSkeletonRows } from './SkeletonLoaders.jsx';
import { reportAlert } from '../utils/toastBus.js';

const ALL_ROLES = [
  'Administration',
  'QC Manager',
  'QC Engineer',
  'QC Engineer Vendor Line',
  'QC Inspector',
  'Tester',
  'Customer Support Manager (CSM)',
  'Current Product Support Manager (CPSM)',
];
const ASSIGNABLE_ROLES = [
  'QC Manager',
  'QC Engineer',
  'QC Engineer Vendor Line',
  'QC Inspector',
  'Tester',
  'Customer Support Manager (CSM)',
  'Current Product Support Manager (CPSM)',
];
const PAGE_SIZE = 8;

const ROLE_PILL_CLASS = {
  Administration: 'um-role-admin',
  'QC Manager': 'um-role-manager',
  'QC Engineer': 'um-role-engineer',
  'QC Engineer Vendor Line': 'um-role-vendor-engineer',
  'QC Inspector': 'um-role-inspector',
  Tester: 'um-role-inspector',
  'Customer Support Manager (CSM)': 'um-role-manager',
  'Current Product Support Manager (CPSM)': 'um-role-engineer',
};

const createEmptyForm = () => ({
  name: '',
  email: '',
  password: '',
  dateOfJoining: new Date().toISOString().slice(0, 10),
  role: 'QC Inspector',
  designation: '',
});

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.78 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
    </svg>
  );
}

function RemoveCircleIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="m15 9-6 6" />
      <path d="m9 9 6 6" />
    </svg>
  );
}

export default function UsersPanel({
  items,
  loading = false,
  currentUserEmail,
  currentUserRole = 'Administration',
  canManageUsers = true,
  roleFilter = '',
  currentPage = 1,
  onRoleFilterChange,
  onPageChange,
  onNavigateHome,
  onCreate,
  onUpdate,
  onRoleChange,
  onDelete,
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [roleEditingId, setRoleEditingId] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState(createEmptyForm);
  const [formError, setFormError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  const filterRole = roleFilter;
  const page = currentPage;
  const setFilterRole = (val) => onRoleFilterChange?.(val);
  const setPage = (val) => {
    const next = typeof val === 'function' ? val(page) : val;
    onPageChange?.(next);
  };

  const hasFilters = Boolean(search.trim() || filterRole);
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((u) => {
      const matchesRole = !filterRole || u.role === filterRole;
      const matchesSearch =
        !term ||
        u.name.toLowerCase().includes(term) ||
        u.email.toLowerCase().includes(term) ||
        (u.designation || '').toLowerCase().includes(term) ||
        u.role.toLowerCase().includes(term);
      return matchesRole && matchesSearch;
    });
  }, [items, search, filterRole]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedUsers = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const pageUserIds = paginatedUsers.map((u) => u.id);
  const allPageSelected =
    pageUserIds.length > 0 && pageUserIds.every((id) => selectedIds.includes(id));

  function toggleSelectAll() {
    if (allPageSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageUserIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageUserIds])));
    }
  }

  function toggleSelectOne(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function openCreateModal() {
    setEditingUser(null);
    setForm(createEmptyForm());
    setFormError('');
    setShowPassword(false);
    setModalOpen(true);
  }

  function openEditModal(u) {
    setEditingUser(u);
    setForm({
      name: u.name || '',
      email: u.email || '',
      password: '',
      dateOfJoining: u.dateOfJoining
        ? String(u.dateOfJoining).slice(0, 10)
        : new Date().toISOString().slice(0, 10),
      role: u.role || 'QC Inspector',
      designation: u.designation || '',
    });
    setFormError('');
    setShowPassword(false);
    setModalOpen(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError('');

    if (!form.name.trim() || !form.email.trim() || !form.designation.trim()) {
      reportAlert(
        setFormError,
        'User name, Email, and Designation are required.',
        'User Details Required'
      );
      return;
    }
    if (!editingUser && form.password.length < 6) {
      reportAlert(setFormError, 'Password must be at least 6 characters.', 'Password Validation');
      return;
    }
    if (editingUser && form.password && form.password.length < 6) {
      reportAlert(
        setFormError,
        'New password must be at least 6 characters.',
        'Password Validation'
      );
      return;
    }
    if (!String(form.dateOfJoining || '').trim()) {
      reportAlert(setFormError, 'Date of joining is required.', 'User Details Required');
      return;
    }

    setSubmitting(true);
    try {
      if (editingUser) {
        const payload = {
          name: form.name,
          email: form.email,
          dateOfJoining: form.dateOfJoining,
          role: form.role,
          designation: form.designation,
        };
        if (form.password) {
          payload.password = form.password;
        }
        await onUpdate(editingUser.id, payload);
      } else {
        await onCreate(form);
      }
      setModalOpen(false);
      setEditingUser(null);
      setForm(createEmptyForm());
    } catch (err) {
      reportAlert(setFormError, err.message, 'User Save Failed');
    } finally {
      setSubmitting(false);
    }
  }

  const actorIsAdmin = currentUserRole === 'Administration';
  const editingPrimaryAdmin = editingUser?.email === 'poovendranhari@gmail.com';
  const modalRoleOptions =
    actorIsAdmin &&
    (editingPrimaryAdmin || (editingUser && editingUser.role === 'Administration'))
      ? ALL_ROLES
      : ASSIGNABLE_ROLES;

  const pageNumbers = Array.from({ length: totalPages }, (_, idx) => idx + 1);

  return (
    <section className="um-page" aria-label="User Management">
      <div className="um-header-row">
        <div className="um-title-block">
          <h1>User Management</h1>
          <div className="um-breadcrumb" aria-label="Breadcrumb">
            <button type="button" onClick={onNavigateHome}>
              Home
            </button>
            <span aria-hidden="true">&gt;</span>
            <span>Permissions &amp; Accounts</span>
            <span aria-hidden="true">&gt;</span>
            <span className="um-breadcrumb-current">User Management</span>
          </div>
        </div>

        <div className="um-toolbar">
          {loading && <SyncStatusBadge label="Syncing users..." />}

          <div className="um-search-wrap">
            <input
              type="search"
              autoComplete="off"
              aria-label="Search User"
              placeholder="Search User"
              value={search}
              disabled={loading}
              onChange={(e) => {
                setSearch(e.target.value);
                if (page !== 1) setPage(1);
              }}
            />
            <span className="um-search-icon">
              <SearchIcon />
            </span>
          </div>

          <CustomSelect
            ariaLabel="Filter by role"
            triggerClassName="um-role-filter"
            value={filterRole}
            disabled={loading}
            placeholder="All Roles"
            options={[
              { value: '', label: 'All Roles' },
              ...ALL_ROLES.map((role) => ({ value: role, label: role })),
            ]}
            onChange={(nextVal) => setFilterRole(nextVal)}
          />

          {canManageUsers && (
            <button
              type="button"
              className="btn-um-add"
              disabled={loading}
              onClick={openCreateModal}
            >
              Add User
            </button>
          )}
        </div>
      </div>

      <div className="um-card">
        <div className="um-table-wrap">
          <table className="um-table">
            <thead>
              <tr className="um-thead-row">
                <th className="um-col-check">
                  <input
                    type="checkbox"
                    className="um-checkbox"
                    aria-label="Select all users on page"
                    checked={allPageSelected}
                    onChange={toggleSelectAll}
                  />
                </th>
                <th className="um-col-name">Name</th>
                <th className="um-col-designation">Designation &amp; Joined</th>
                <th className="um-col-role">User Role</th>
                <th className="um-col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr className="um-count-row">
                <td colSpan={5}>
                  <div className="um-count-strip">
                    {loading ? (
                      <span className="skeleton-block skeleton-line is-w-170-px" />
                    ) : (
                      <span>
                        Showing {paginatedUsers.length} of {filtered.length} total Users
                      </span>
                    )}
                    {!loading && selectedIds.length > 0 && (
                      <span className="um-selected-count">
                        {selectedIds.length} selected
                      </span>
                    )}
                  </div>
                </td>
              </tr>

              {loading ? (
                <UsersSkeletonRows count={6} />
              ) : paginatedUsers.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <div className="empty-state">
                      <span>
                        {hasFilters
                          ? 'No users match the current search or role filter.'
                          : 'No users found in the database yet.'}
                      </span>
                      {hasFilters ? (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => {
                            setSearch('');
                            setFilterRole('');
                          }}
                        >
                          Clear filters
                        </button>
                      ) : canManageUsers ? (
                        <button type="button" className="btn-um-add" onClick={openCreateModal}>
                          Add User
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((u) => {
                  const isPrimaryAdmin = u.email === 'poovendranhari@gmail.com';
                  const isTargetAdmin = u.role === 'Administration';
                  const isSelf = u.email === currentUserEmail;
                  const roleLocked =
                    !canManageUsers || isPrimaryAdmin || (!actorIsAdmin && isTargetAdmin);
                  const editLocked =
                    !canManageUsers || (!actorIsAdmin && (isPrimaryAdmin || isTargetAdmin));
                  const deleteLocked =
                    !canManageUsers ||
                    isPrimaryAdmin ||
                    isSelf ||
                    (!actorIsAdmin && isTargetAdmin);
                  const initials = (u.name || 'U')
                    .split(' ')
                    .map((p) => p[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase();
                  const isEditingRole = roleEditingId === u.id;

                  return (
                    <tr key={u.id} className="um-row">
                      <td className="um-col-check">
                        <input
                          type="checkbox"
                          className="um-checkbox"
                          aria-label={`Select ${u.name}`}
                          checked={selectedIds.includes(u.id)}
                          onChange={() => toggleSelectOne(u.id)}
                        />
                      </td>

                      <td className="um-col-name">
                        <div className="um-user-cell">
                          <div className="um-user-main">
                            {u.picture ? (
                              <img
                                className="um-avatar"
                                src={u.picture}
                                alt={u.name}
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <span className="um-avatar">{initials}</span>
                            )}
                            <div className="um-user-identity">
                              <div className="um-user-name">
                                {u.name}
                                {isSelf && <span className="um-self-tag">You</span>}
                              </div>
                              <div className="um-user-email">{u.email}</div>
                            </div>
                          </div>
                          {!u.lastLoginAt && (
                            <span className="um-login-status">Not Logged in</span>
                          )}
                        </div>
                      </td>

                      <td className="um-col-designation">
                        <div className="um-desig-text">{u.designation || 'Quality Team'}</div>
                        <div className="um-joined-text">
                          {u.dateOfJoining
                            ? `Joined ${String(u.dateOfJoining).slice(0, 10)}`
                            : 'Joining date N/A'}
                        </div>
                      </td>

                      <td className="um-col-role">
                        {isEditingRole && !roleLocked ? (
                          <CustomSelect
                            ariaLabel={`Modify role for ${u.email}`}
                            triggerClassName="um-inline-role-select"
                            value={u.role}
                            defaultOpen
                            options={actorIsAdmin ? ALL_ROLES : ASSIGNABLE_ROLES}
                            onClose={() => setRoleEditingId('')}
                            onChange={async (nextRole) => {
                              setRoleEditingId('');
                              if (nextRole !== u.role) {
                                await onRoleChange(u.id, nextRole);
                              }
                            }}
                          />
                        ) : (
                          <span className={`um-role-pill ${ROLE_PILL_CLASS[u.role] || ''}`}>
                            {u.role}
                          </span>
                        )}
                      </td>

                      <td className="um-col-actions">
                        <div className="um-actions">
                          <button
                            type="button"
                            className="um-action-btn"
                            disabled={roleLocked}
                            onClick={() =>
                              setRoleEditingId((prev) => (prev === u.id ? '' : u.id))
                            }
                            title={
                              isPrimaryAdmin
                                ? 'Primary Administration role is locked'
                                : !actorIsAdmin && isTargetAdmin
                                  ? 'Only Administration can modify Administration accounts'
                                  : !canManageUsers
                                    ? 'User management changes disabled by Admin access control'
                                    : 'Modify user role'
                            }
                          >
                            <GearIcon />
                            <span>Modify Roles</span>
                          </button>

                          <button
                            type="button"
                            className="um-action-btn"
                            disabled={editLocked}
                            title={
                              !actorIsAdmin && isTargetAdmin
                                ? 'Only Administration can edit Administration accounts'
                                : 'Edit user'
                            }
                            onClick={() => openEditModal(u)}
                          >
                            <EditIcon />
                            <span>Edit User</span>
                          </button>

                          <button
                            type="button"
                            className="um-action-btn um-action-remove"
                            disabled={deleteLocked}
                            onClick={() => onDelete(u.id, u.email)}
                            title={
                              isPrimaryAdmin
                                ? 'Primary Administration account cannot be removed'
                                : isSelf
                                  ? 'Cannot remove active user'
                                  : !actorIsAdmin && isTargetAdmin
                                    ? 'Only Administration can remove Administration accounts'
                                    : !canManageUsers
                                      ? 'User management changes disabled by Admin access control'
                                      : 'Remove user'
                            }
                          >
                            <RemoveCircleIcon />
                            <span>Remove User</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="um-pagination-bar">
        <span className="um-pagination-label">displaying page</span>
        <div className="um-pagination-controls">
          <button
            type="button"
            className="um-page-btn"
            disabled={safePage <= 1}
            onClick={() => setPage(1)}
          >
            First
          </button>
          <button
            type="button"
            className="um-page-btn um-page-arrow"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            aria-label="Previous page"
          >
            ‹
          </button>

          {pageNumbers.map((num) => (
            <button
              key={num}
              type="button"
              className={`um-page-btn ${num === safePage ? 'is-active' : ''}`}
              onClick={() => setPage(num)}
            >
              {num}
            </button>
          ))}

          <button
            type="button"
            className="um-page-btn um-page-arrow"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            aria-label="Next page"
          >
            ›
          </button>
          <button
            type="button"
            className="um-page-btn"
            disabled={safePage >= totalPages}
            onClick={() => setPage(totalPages)}
          >
            Last
          </button>
        </div>
      </div>

      <Modal
        open={modalOpen}
        label={editingUser ? 'Edit User' : 'Add User'}
        cardClassName="modal-card-wide"
        onClose={() => setModalOpen(false)}
      >
            <div className="modal-header">
              <div className="modal-title-with-icon">
                <span className="tm-mono-icon-box is-sm" aria-hidden="true">
                  <UserPlus size={16} strokeWidth={1.75} />
                </span>
                <h3>{editingUser ? 'Edit User' : 'Add User'}</h3>
              </div>
              <button
                type="button"
                className="modal-close-icon-btn"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>
            <p className="panel-subtitle" style={{ marginBottom: '18px' }}>
              {editingUser
                ? 'Update user profile details, designation, role, or set a new password.'
                : 'New users can sign in with both Email/Password and Google OAuth using their work email.'}
            </p>

            {formError && (
              <div className="auth-error" role="alert">
                {formError}
              </div>
            )}

            <form
              className="modal-form-grid"
              noValidate
              autoComplete="off"
              data-enter-skip-optional="true"
              onSubmit={handleSubmit}
              onKeyDown={handleFormEnterAdvance}
            >
              <div className="auth-field">
                <label htmlFor="user-modal-name">User name</label>
                <input
                  id="user-modal-name"
                  type="text"
                  autoComplete="off"
                  placeholder="e.g. Arun Kumar"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>

              <div className="auth-field">
                <label htmlFor="user-modal-email">Email</label>
                <input
                  id="user-modal-email"
                  type="email"
                  autoComplete="off"
                  placeholder="name@sectorqube.com"
                  value={form.email}
                  disabled={editingPrimaryAdmin}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  required
                />
              </div>

              <div className="auth-field">
                <label htmlFor="user-modal-password">
                  {editingUser ? 'Password (optional)' : 'Password'}
                </label>
                <div className="password-wrap">
                  <input
                    id="user-modal-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={editingUser && !form.password ? undefined : 6}
                    placeholder={
                      editingUser
                        ? 'Leave blank to keep current'
                        : 'At least 6 characters'
                    }
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    required={!editingUser}
                  />
                  <button
                    type="button"
                    className="btn-password-toggle"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              <div className="auth-field">
                <label htmlFor="user-modal-doj">Date of joining</label>
                <input
                  id="user-modal-doj"
                  type="date"
                  autoComplete="off"
                  value={form.dateOfJoining}
                  onChange={(e) => setForm({ ...form, dateOfJoining: e.target.value })}
                  required
                />
              </div>

              <div className="auth-field">
                <label htmlFor="user-modal-role">User role</label>
                <CustomSelect
                  id="user-modal-role"
                  ariaLabel="User role"
                  value={form.role}
                  disabled={editingPrimaryAdmin}
                  options={modalRoleOptions}
                  advanceOnEnter
                  required
                  onChange={(nextVal) => setForm({ ...form, role: nextVal })}
                />
              </div>

              <div className="auth-field">
                <label htmlFor="user-modal-designation">Designation</label>
                <input
                  id="user-modal-designation"
                  type="text"
                  autoComplete="off"
                  placeholder="e.g. Senior QC Engineer"
                  value={form.designation}
                  onChange={(e) => setForm({ ...form, designation: e.target.value })}
                  required
                />
              </div>

              <div className="modal-actions-full">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-um-add" disabled={submitting}>
                  {submitting
                    ? editingUser
                      ? 'Saving...'
                      : 'Adding User...'
                    : editingUser
                      ? 'Save Changes'
                      : 'Add User'}
                </button>
              </div>
            </form>
      </Modal>
    </section>
  );
}
