export function DefaultLoader({
  label = 'Loading Qualiflow Workspace...',
  sublabel = 'Checking session and syncing realtime QMS data',
}) {
  return (
    <main className="auth-screen">
      <section className="default-loader-card" role="status" aria-live="polite" aria-busy="true">
        <div className="default-loader-brand">
          <div className="default-loader-spinner" aria-hidden="true" />
          <div>
            <div className="default-loader-title">{label}</div>
            <div className="default-loader-sub">{sublabel}</div>
          </div>
        </div>

        <div className="default-loader-progress" aria-hidden="true">
          <div className="default-loader-progress-bar" />
        </div>

        <div className="default-loader-preview" aria-hidden="true">
          <span className="skeleton-block skeleton-line is-w-75" />
          <span className="skeleton-block skeleton-line is-w-100" />
          <span className="skeleton-block skeleton-line is-w-60" />
        </div>
      </section>
    </main>
  );
}

export function SyncStatusBadge({ label = 'Syncing live data...' }) {
  return (
    <span className="sync-status-badge" role="status" aria-live="polite">
      <span className="sync-spinner-sm" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function TasksSkeletonGrid({ count = 6 }) {
  return (
    <div
      className="kb-cards-grid"
      role="status"
      aria-busy="true"
      aria-label="Loading tasks"
    >
      {Array.from({ length: count }, (_, idx) => (
        <article key={idx} className="kb-card skeleton-card" aria-hidden="true">
          <div className="kb-card-top">
            <div className="kb-card-tags">
              <span className="skeleton-block skeleton-pill is-w-110" />
              <span className="skeleton-block skeleton-pill is-w-64" />
              <span className="skeleton-block skeleton-pill is-w-80" />
            </div>
            <span className="skeleton-block skeleton-dot-btn" />
          </div>

          <span className="skeleton-block skeleton-line-sm is-w-140-px" style={{ marginBottom: '8px' }} />

          <span className="skeleton-block skeleton-title is-w-80" />
          <div className="skeleton-stack">
            <span className="skeleton-block skeleton-line is-w-100" />
            <span className="skeleton-block skeleton-line is-w-68" />
          </div>

          <div className="kb-progress-block">
            <div className="kb-progress-header">
              <span className="skeleton-block skeleton-line-sm is-w-60-px" />
              <span className="skeleton-block skeleton-line-sm is-w-30-px" />
            </div>
            <div className="kb-progress-segments">
              {[1, 2, 3, 4].map((seg) => (
                <span key={seg} className="skeleton-block skeleton-segment" />
              ))}
            </div>
          </div>

          <div className="kb-card-footer">
            <div className="kb-assignee">
              <span className="skeleton-block skeleton-circle-sm" />
              <span className="skeleton-block skeleton-line is-w-90-px" />
            </div>
            <div className="kb-footer-right">
              <span className="skeleton-block skeleton-pill is-w-64" />
              <span className="skeleton-block skeleton-pill is-w-84" />
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

export function UsersSkeletonRows({ count = 6 }) {
  return Array.from({ length: count }, (_, idx) => (
    <tr key={`skeleton-user-${idx}`} className="um-row skeleton-row" aria-hidden="true">
      <td className="um-col-check">
        <span className="skeleton-block skeleton-checkbox" />
      </td>
      <td className="um-col-name">
        <div className="um-user-cell">
          <div className="um-user-main">
            <span className="skeleton-block skeleton-avatar-lg" />
            <div className="skeleton-stack is-tight">
              <span className="skeleton-block skeleton-line is-w-130-px" />
              <span className="skeleton-block skeleton-line-sm is-w-170-px" />
            </div>
          </div>
        </div>
      </td>
      <td className="um-col-designation">
        <div className="skeleton-stack is-tight">
          <span className="skeleton-block skeleton-line is-w-140-px" />
          <span className="skeleton-block skeleton-line-sm is-w-110-px" />
        </div>
      </td>
      <td className="um-col-role">
        <span className="skeleton-block skeleton-pill is-w-100-px" />
      </td>
      <td className="um-col-actions">
        <div className="um-actions">
          <span className="skeleton-block skeleton-btn-sm" />
          <span className="skeleton-block skeleton-btn-sm" />
          <span className="skeleton-block skeleton-btn-sm" />
        </div>
      </td>
    </tr>
  ));
}

export function RbacSkeletonRows({ count = 4 }) {
  return Array.from({ length: count }, (_, idx) => (
    <tr key={`skeleton-rbac-${idx}`} className="skeleton-row" aria-hidden="true">
      <td>
        <span className="skeleton-block skeleton-pill is-w-110" />
      </td>
      <td>
        <span className="skeleton-block skeleton-line is-w-90" />
      </td>
      <td>
        <span className="skeleton-block skeleton-line is-w-75" />
      </td>
      <td>
        <span className="skeleton-block skeleton-line is-w-140-px" />
      </td>
    </tr>
  ));
}

export function ProfileSkeletonCards() {
  return (
    <div
      className="kpi-grid"
      style={{ marginBottom: 0 }}
      role="status"
      aria-busy="true"
      aria-label="Loading account profile"
    >
      {[1, 2, 3].map((item) => (
        <div key={item} className="kpi-card skeleton-card" aria-hidden="true">
          <span className="skeleton-block skeleton-line-sm is-w-90-px" />
          <span className="skeleton-block skeleton-title is-w-75" style={{ marginTop: '10px' }} />
          <span className="skeleton-block skeleton-line is-w-68" style={{ marginTop: '10px' }} />
        </div>
      ))}
    </div>
  );
}
