import { RbacSkeletonRows, SyncStatusBadge } from './SkeletonLoaders.jsx';

const MATRIX_ROWS = [
  {
    role: 'Administration',
    pill: 'um-role-admin',
    tasks: 'View, Create, Edit & Delete Before Acceptance (Assigner), Advance & Complete IIR',
    userMgmt: 'View, Add User, Edit User, Modify Roles, Remove User',
    auth: 'Email/Password + Google OAuth',
  },
  {
    role: 'QC Manager',
    pill: 'um-role-manager',
    tasks: 'View, Create, Edit & Delete Before Acceptance (Assigner), Advance & Complete IIR',
    userMgmt: 'No Access',
    auth: 'Email/Password + Google OAuth',
  },
  {
    role: 'QC Engineer',
    pill: 'um-role-engineer',
    tasks: 'View, Create, Edit & Delete Before Acceptance (Assigner), Advance & Complete IIR',
    userMgmt: 'No Access',
    auth: 'Email/Password + Google OAuth',
  },
  {
    role: 'QC Inspector',
    pill: 'um-role-inspector',
    tasks: 'View, Accept Assigned Tasks & Complete IIR',
    userMgmt: 'No Access',
    auth: 'Email/Password + Google OAuth',
  },
];

export default function RbacMatrixPanel({ loading = false }) {
  return (
    <section className="panel" aria-label="Role Permissions Matrix">
      <div className="panel-header">
        <div>
          <h2>Role Permissions (RBAC)</h2>
          <p className="panel-subtitle">
            Active access control roles configured for Qualiflow.
          </p>
        </div>
        {loading && <SyncStatusBadge label="Syncing permissions..." />}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Role</th>
              <th>Task Manager</th>
              <th>User Management</th>
              <th>Login Methods</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <RbacSkeletonRows count={4} />
            ) : (
              MATRIX_ROWS.map((row) => (
                <tr key={row.role}>
                  <td className="nowrap">
                    <span className={`um-role-pill ${row.pill}`}>{row.role}</span>
                  </td>
                  <td>{row.tasks}</td>
                  <td>{row.userMgmt}</td>
                  <td className="nowrap">{row.auth}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
