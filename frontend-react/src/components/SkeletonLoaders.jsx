export function DefaultLoader({
  label = 'Loading ikin Workspace...',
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

export function TasksSkeletonGrid({ count = 6, label = 'Loading cards' }) {
  return (
    <div
      className="kb-cards-grid"
      role="status"
      aria-busy="true"
      aria-label={label}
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

          <div className="kb-card-subcat-row">
            <span className="skeleton-block skeleton-line-sm is-w-140-px" />
            <span className="skeleton-block skeleton-line-sm is-w-60-px" />
          </div>

          <span className="skeleton-block skeleton-title is-w-80" />

          <div className="kb-details-box">
            <div className="kb-details-grid">
              {[1, 2, 3, 4].map((cell) => (
                <div key={cell} className="kb-detail-item">
                  <span className="skeleton-block skeleton-line-sm is-w-60-px" />
                  <span className="skeleton-block skeleton-line is-w-90" />
                </div>
              ))}
            </div>
          </div>

          <div className="kb-card-bottom">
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
          </div>
        </article>
      ))}
    </div>
  );
}

export function TraceabilitySkeletonList({ count = 3 }) {
  return (
    <div
      className="trace-list"
      role="status"
      aria-busy="true"
      aria-label="Loading traceability records"
    >
      {Array.from({ length: count }, (_, idx) => (
        <article key={`trace-skel-${idx}`} className="trace-card skeleton-card" aria-hidden="true">
          <div className="trace-card-head">
            <div className="skeleton-stack" style={{ maxWidth: 460 }}>
              <div className="kb-card-tags">
                <span className="skeleton-block skeleton-pill is-w-64" />
                <span className="skeleton-block skeleton-pill is-w-110" />
                <span className="skeleton-block skeleton-pill is-w-80" />
              </div>
              <span className="skeleton-block skeleton-title is-w-75" />
              <span className="skeleton-block skeleton-line-sm is-w-90" />
            </div>
            <div className="kb-card-tags">
              <span className="skeleton-block skeleton-btn-sm" />
              <span className="skeleton-block skeleton-btn-sm" />
            </div>
          </div>

          <div className="trace-chain">
            {[1, 2, 3, 4, 5].map((node) => (
              <div key={node} className="trace-node">
                <span className="skeleton-block skeleton-line-sm is-w-60-px" />
                <span className="skeleton-block skeleton-line is-w-90" />
                <span className="skeleton-block skeleton-line-sm is-w-75" />
                <span className="skeleton-block skeleton-line-sm is-w-60" />
              </div>
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}

export function IirSkeletonSheet() {
  return (
    <section
      className="iir-page"
      role="status"
      aria-busy="true"
      aria-label="Loading Inspection Report"
    >
      <div className="iir-sheet" style={{ padding: 24 }}>
        <div className="skeleton-stack" style={{ gap: 18 }}>
          <div className="iir-band-head">
            <div className="skeleton-stack" style={{ maxWidth: 420 }}>
              <span className="skeleton-block skeleton-line-sm is-w-140-px" />
              <span className="skeleton-block skeleton-title is-w-80" />
            </div>
            <span className="skeleton-block skeleton-pill is-w-110" />
          </div>

          <div className="iir-ledger" aria-hidden="true">
            {[1, 2, 3, 4, 5, 6].map((cell) => (
              <div key={cell} className="iir-ledger-cell">
                <span className="skeleton-block skeleton-line-sm is-w-60-px" />
                <span className="skeleton-block skeleton-line is-w-110-px" />
              </div>
            ))}
          </div>

          <div className="skeleton-stack" style={{ gap: 10 }}>
            {[1, 2, 3, 4].map((row) => (
              <span key={row} className="skeleton-block skeleton-line is-w-100" style={{ height: 38 }} />
            ))}
          </div>

          <div className="iir-summary-strip" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((card) => (
              <div key={card} className="iir-summary-card skeleton-card">
                <span className="skeleton-block skeleton-line-sm is-w-64" />
                <span className="skeleton-block skeleton-title is-w-60" style={{ marginTop: 6 }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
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

export function DashboardSkeletonView() {
  return (
    <div className="dash-skeleton-wrap" role="status" aria-busy="true" aria-label="Loading dashboard">
      <div className="dash-kpi-grid">
        {[1, 2, 3, 4].map((item) => (
          <div key={item} className="dash-kpi-card skeleton-card" aria-hidden="true">
            <span className="skeleton-block skeleton-pill is-w-64" />
            <span className="skeleton-block skeleton-title is-w-60" style={{ marginTop: '14px' }} />
            <span className="skeleton-block skeleton-line is-w-80" style={{ marginTop: '10px' }} />
          </div>
        ))}
      </div>
      <div className="dash-bento-main">
        <div className="dash-card skeleton-card" style={{ minHeight: '320px' }} aria-hidden="true">
          <span className="skeleton-block skeleton-title is-w-45" />
          <span className="skeleton-block skeleton-line is-w-100" style={{ marginTop: '18px', height: '220px', borderRadius: '12px' }} />
        </div>
        <div className="dash-right-stack">
          <div className="dash-card skeleton-card" style={{ minHeight: '150px' }} aria-hidden="true">
            <span className="skeleton-block skeleton-title is-w-60" />
            <span className="skeleton-block skeleton-line is-w-100" style={{ marginTop: '14px', height: '22px' }} />
          </div>
          <div className="dash-card skeleton-card" style={{ minHeight: '150px' }} aria-hidden="true">
            <span className="skeleton-block skeleton-title is-w-60" />
            <span className="skeleton-block skeleton-line is-w-75" style={{ marginTop: '14px', height: '86px' }} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function MastersQuickAddSkeleton({ showPartNo = false }) {
  return (
    <div className="mst-add-card skeleton-card" aria-hidden="true">
      <div className="mst-add-fields">
        <div className="mst-add-field is-grow">
          <span className="skeleton-block skeleton-line-sm is-w-100-px" />
          <span className="skeleton-block mst-skel-input" />
        </div>
        {showPartNo && (
          <div className="mst-add-field is-part-no">
            <span className="skeleton-block skeleton-line-sm is-w-64" />
            <span className="skeleton-block mst-skel-input" />
          </div>
        )}
      </div>
      <span className="skeleton-block mst-skel-cta" />
    </div>
  );
}

export function MastersSubfilterSkeleton() {
  return (
    <div className="mst-subfilter-bar skeleton-card" aria-hidden="true">
      <div className="mst-subfilter-pills">
        <span className="skeleton-block mst-skel-subpill" />
        <span className="skeleton-block mst-skel-subpill is-wide" />
        <span className="skeleton-block mst-skel-subpill is-wide" />
      </div>
      <span className="skeleton-block skeleton-line-sm is-w-110-px" />
    </div>
  );
}

export function MastersTableSkeleton({
  showPartNo = false,
  canManage = true,
  count = 6,
}) {
  const widths = ['is-w-68', 'is-w-80', 'is-w-60', 'is-w-75', 'is-w-90'];
  return (
    <div
      className="mst-table-wrap"
      role="status"
      aria-busy="true"
      aria-label="Loading master entries"
    >
      <table className="mst-table">
        <thead>
          <tr>
            <th style={{ width: 56 }}>#</th>
            <th>{showPartNo ? 'Part Name' : 'Master Entry'}</th>
            {showPartNo && <th style={{ width: 220 }}>Part No</th>}
            <th style={{ width: 140 }}>Updated</th>
            {canManage && <th style={{ width: 160, textAlign: 'right' }}>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: count }, (_, idx) => (
            <tr key={`mst-skel-row-${idx}`} className="skeleton-row" aria-hidden="true">
              <td className="mst-td-num">
                <span className="skeleton-block skeleton-line-sm" style={{ width: 20 }} />
              </td>
              <td>
                <span
                  className={`skeleton-block skeleton-line ${widths[idx % widths.length]}`}
                  style={{ height: 15 }}
                />
              </td>
              {showPartNo && (
                <td>
                  <span className="skeleton-block mst-skel-badge" />
                </td>
              )}
              <td className="mst-td-date">
                <span className="skeleton-block skeleton-line-sm is-w-80" />
              </td>
              {canManage && (
                <td style={{ textAlign: 'right' }}>
                  <div className="mst-row-actions">
                    <span className="skeleton-block mst-skel-row-btn" />
                    <span className="skeleton-block mst-skel-row-btn is-icon" />
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MastersFormatSkeleton({ canManage = true }) {
  return (
    <div
      className="mst-card skeleton-card"
      role="status"
      aria-busy="true"
      aria-label="Loading formatting variables"
    >
      <div className="mst-card-head">
        <span className="skeleton-block skeleton-title is-w-170-px" style={{ width: 240 }} />
        <span
          className="skeleton-block skeleton-line-sm is-w-68"
          style={{ marginTop: 8, maxWidth: 420 }}
        />
      </div>

      <div className="mst-format-grid" aria-hidden="true">
        {Array.from({ length: 8 }, (_, idx) => (
          <div key={`mst-fmt-skel-${idx}`} className="iir-cell-field">
            <span className="skeleton-block skeleton-line-sm is-w-100-px" />
            <span className="skeleton-block mst-skel-input" style={{ marginTop: 4 }} />
          </div>
        ))}
      </div>

      {canManage && (
        <div className="mst-card-foot" aria-hidden="true">
          <span className="skeleton-block mst-skel-cta is-sm" />
          <span className="skeleton-block mst-skel-cta" style={{ width: 196 }} />
        </div>
      )}
    </div>
  );
}

export function MastersSectionSkeleton({
  activeTab = 'vendor',
  canManage = true,
  rows = 6,
}) {
  if (activeTab === 'format') {
    return <MastersFormatSkeleton canManage={canManage} />;
  }
  const showPartNo = activeTab === 'part';
  return (
    <div
      className="mst-workspace"
      role="status"
      aria-busy="true"
      aria-label="Syncing master data"
    >
      {canManage && <MastersQuickAddSkeleton showPartNo={showPartNo} />}
      {showPartNo && <MastersSubfilterSkeleton />}
      <MastersTableSkeleton showPartNo={showPartNo} canManage={canManage} count={rows} />
    </div>
  );
}
