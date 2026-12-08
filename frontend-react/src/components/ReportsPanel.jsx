import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertOctagon,
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileBarChart2,
  FileDown,
  FileSpreadsheet,
  Search,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from './ui/chart.jsx';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { downloadIirPdfReport } from '../utils/iirPdfReport.js';
import {
  buildQmsReportsSnapshot,
  DATE_RANGE_OPTIONS,
  exportReportCsv,
  exportReportPdf,
  REPORT_PACKS,
} from '../utils/qmsReportsGenerator.js';

const PACK_ICONS = {
  executive: BarChart3,
  inspections: ClipboardCheck,
  ncrs: AlertTriangle,
  vendors: Award,
  workload: Clock,
  complaints: AlertOctagon,
};

function yieldTone(pct) {
  if (pct === null || pct === undefined) return 'is-neutral';
  if (pct >= 98) return 'is-pass';
  if (pct >= 92) return 'is-warn';
  return 'is-fail';
}

function statusPillClass(status = '') {
  const s = String(status).toLowerCase();
  if (s === 'complete' || s === 'approved' || s === 'closed' || s === 'resolved') return 'is-pass';
  if (s === 'review' || s === 'pending approval' || s === 'capa in progress' || s === 'under investigation') {
    return 'is-warn';
  }
  if (s === 'drn issued' || s === 'returned' || s === 'critical') return 'is-fail';
  return 'is-info';
}

function severityPillClass(sev = '') {
  const s = String(sev).toLowerCase();
  if (s === 'critical' || s === 'high') return 'is-fail';
  if (s === 'medium') return 'is-warn';
  return 'is-info';
}

export default function ReportsPanel({
  user,
  tasks = [],
  ncrs = [],
  dirs = [],
  complaints = [],
  loading = false,
  onOpenIir,
  onOpenNcrReview,
  onOpenComplaint,
  onOpenDirs,
}) {
  const [activePackId, setActivePackId] = useState('executive');
  const [rangeKey, setRangeKey] = useState('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [streamFilter, setStreamFilter] = useState('All');
  const [search, setSearch] = useState('');

  const snapshot = useMemo(
    () =>
      buildQmsReportsSnapshot({
        tasks,
        ncrs,
        dirs,
        complaints,
        rangeKey,
        customFrom,
        customTo,
        streamFilter,
        searchQuery: search,
      }),
    [tasks, ncrs, dirs, complaints, rangeKey, customFrom, customTo, streamFilter, search]
  );

  const activePack =
    REPORT_PACKS.find((p) => p.id === activePackId) || REPORT_PACKS[0];

  const ex = snapshot.executive;

  return (
    <section
      className="panel reports-shell section-transition"
      aria-label="Reports & Quality Analytics"
    >
      {/* Header & Global Export Actions */}
      <div className="panel-header reports-header-bar">
        <div>
          <div className="iir-band-title">
            <FileBarChart2
              size={20}
              strokeWidth={1.9}
              style={{ color: '#4f46e5' }}
              aria-hidden="true"
            />
            <h2>Reports &amp; Quality Analytics</h2>
            <span className="reports-code-pill">{activePack.code}</span>
            <span className="reports-window-pill">{snapshot.rangeLabel}</span>
          </div>
          <p className="panel-subtitle">
            Generate controlled quality reports, analyze supplier &amp; yield performance, and export
            audit-ready PDF or CSV packs.
          </p>
        </div>

        <div className="reports-header-actions">
          {loading && <SyncStatusBadge label="Syncing reports..." />}
          <button
            type="button"
            className="btn btn-secondary reports-action-btn"
            onClick={() => exportReportCsv(activePack.id, snapshot)}
          >
            <FileSpreadsheet size={15} strokeWidth={1.9} aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            className="btn btn-primary reports-action-btn"
            onClick={() =>
              exportReportPdf(activePack.id, snapshot, user?.name || user?.email || 'QMS Team')
            }
          >
            <FileDown size={15} strokeWidth={1.9} aria-hidden="true" />
            <span>Download PDF</span>
          </button>
        </div>
      </div>

      {/* Report Pack Selector Tabs */}
      <div className="reports-pack-tabs" role="tablist" aria-label="Report packs">
        {REPORT_PACKS.map((pack) => {
          const Icon = PACK_ICONS[pack.id] || BarChart3;
          const active = activePack.id === pack.id;
          return (
            <button
              key={pack.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`reports-pack-tab ${active ? 'is-active' : ''}`}
              onClick={() => setActivePackId(pack.id)}
            >
              <Icon size={15} strokeWidth={1.9} aria-hidden="true" />
              <span>{pack.label}</span>
            </button>
          );
        })}
      </div>

      {/* Global Filter Controls */}
      <div className="reports-toolbar">
        <div className="reports-range-pills" aria-label="Date range">
          {DATE_RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`reports-range-pill ${rangeKey === opt.id ? 'is-active' : ''}`}
              onClick={() => setRangeKey(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {rangeKey === 'custom' && (
          <div className="reports-custom-dates">
            <label className="reports-date-field">
              <span>From</span>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
            </label>
            <label className="reports-date-field">
              <span>To</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </label>
          </div>
        )}

        <div className="reports-toolbar-right">
          {(activePackId === 'executive' ||
            activePackId === 'inspections' ||
            activePackId === 'ncrs' ||
            activePackId === 'vendors') && (
            <select
              className="reports-stream-select"
              aria-label="Filter by inspection stream"
              value={streamFilter}
              onChange={(e) => setStreamFilter(e.target.value)}
            >
              <option value="All">All Streams (IIR/FIR/VIR)</option>
              <option value="Inward Inspection">Inward Inspection (IIR)</option>
              <option value="Device Inspection">Device Inspection (FIR)</option>
              <option value="Vendor-line Inspection">Vendor-line Inspection (VIR)</option>
            </select>
          )}

          <div className="reports-search-box">
            <Search size={14} strokeWidth={1.9} aria-hidden="true" />
            <input
              type="search"
              placeholder="Filter part, vendor, task, NCR..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {loading && tasks.length === 0 ? (
        <TasksSkeletonGrid count={4} />
      ) : (
        <>
          {/* 1. EXECUTIVE SUMMARY PACK */}
          {activePackId === 'executive' && (
            <div className="reports-pack-body">
              <div className="reports-kpi-grid">
                <div className="reports-kpi-card">
                  <div className="reports-kpi-top">
                    <span className="reports-kpi-label">Inspection Lots</span>
                    <ClipboardCheck size={15} className="reports-kpi-icon is-indigo" />
                  </div>
                  <div className="reports-kpi-value">{ex.totalInspections}</div>
                  <div className="reports-kpi-sub">
                    {ex.completedInspections} completed · {ex.totalSampled} sampled
                  </div>
                </div>

                <div className="reports-kpi-card">
                  <div className="reports-kpi-top">
                    <span className="reports-kpi-label">First-Pass Yield</span>
                    <TrendingUp size={15} className="reports-kpi-icon is-emerald" />
                  </div>
                  <div className="reports-kpi-value">
                    {ex.yieldPct !== null ? `${ex.yieldPct}%` : '—'}
                  </div>
                  <div className="reports-kpi-sub">
                    {ex.totalAccepted} accepted / {ex.totalRejected} rejected pcs
                  </div>
                </div>

                <div className="reports-kpi-card">
                  <div className="reports-kpi-top">
                    <span className="reports-kpi-label">NCR &amp; DRN Exposure</span>
                    <AlertTriangle size={15} className="reports-kpi-icon is-amber" />
                  </div>
                  <div className="reports-kpi-value">{ex.totalNcrs}</div>
                  <div className="reports-kpi-sub">
                    {ex.openNcrs} open NCR · {ex.drnsIssued} DRNs issued
                  </div>
                </div>

                <div className="reports-kpi-card">
                  <div className="reports-kpi-top">
                    <span className="reports-kpi-label">GRN / Orders Released</span>
                    <ShieldCheck size={15} className="reports-kpi-icon is-cyan" />
                  </div>
                  <div className="reports-kpi-value">
                    {ex.grnReleasedCount}/{ex.grnTrackedCount}
                  </div>
                  <div className="reports-kpi-sub">Verified lot &amp; work order closures</div>
                </div>

                <div className="reports-kpi-card">
                  <div className="reports-kpi-top">
                    <span className="reports-kpi-label">Field Complaints &amp; DIR</span>
                    <AlertOctagon size={15} className="reports-kpi-icon is-rose" />
                  </div>
                  <div className="reports-kpi-value">{ex.openComplaints} open</div>
                  <div className="reports-kpi-sub">
                    {ex.complaintsResolutionRate}% resolved · {ex.dirTotalLoggedHours} DIR hrs
                  </div>
                </div>
              </div>

              <div className="reports-two-col">
                {/* Chart: Monthly Inspection Outcome */}
                <div className="reports-card">
                  <div className="reports-card-head">
                    <div>
                      <h3>Inspection Acceptance vs Rejection Volume</h3>
                      <p>Period trend across sampled inspection units</p>
                    </div>
                  </div>
                  {ex.periodTrend.length > 0 ? (
                    <ChartContainer
                      config={{
                        accepted: { label: 'Accepted Units', color: '#10b981' },
                        rejected: { label: 'Rejected Units', color: '#f43f5e' },
                      }}
                      height={230}
                    >
                      <BarChart
                        data={ex.periodTrend}
                        margin={{ top: 10, right: 12, left: -10, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 11.5, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 11.5, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <ChartTooltip content={<ChartTooltipContent />} />
                        <ChartLegend content={<ChartLegendContent />} />
                        <Bar
                          dataKey="accepted"
                          fill="#10b981"
                          radius={[5, 5, 0, 0]}
                          maxBarSize={36}
                        />
                        <Bar
                          dataKey="rejected"
                          fill="#f43f5e"
                          radius={[5, 5, 0, 0]}
                          maxBarSize={36}
                        />
                      </BarChart>
                    </ChartContainer>
                  ) : (
                    <div className="reports-empty-inline">
                      No sampled units logged in this reporting window yet.
                    </div>
                  )}
                </div>

                {/* Stream Breakdown */}
                <div className="reports-card">
                  <div className="reports-card-head">
                    <div>
                      <h3>Stream Yield Comparison</h3>
                      <p>Inward (IIR), Device/Final (FIR), and Vendor-line (VIR)</p>
                    </div>
                  </div>
                  <div className="reports-stream-list">
                    {ex.streamBreakdown.map((st) => {
                      const pct = st.yieldPct ?? 0;
                      return (
                        <div key={st.streamCode} className="reports-stream-row">
                          <div className="reports-stream-top">
                            <span className="reports-stream-name">
                              <span
                                className="reports-stream-dot"
                                style={{ backgroundColor: st.color }}
                              />
                              {st.label}
                            </span>
                            <span className="reports-stream-meta">
                              {st.completed}/{st.total} complete · {st.sampled} sampled ·{' '}
                              <strong>
                                {st.yieldPct !== null ? `${st.yieldPct}% yield` : '—'}
                              </strong>
                            </span>
                          </div>
                          <div className="reports-meter-track">
                            <div
                              className="reports-meter-fill"
                              style={{
                                width: `${Math.max(st.sampled > 0 ? 4 : 0, Math.min(100, pct))}%`,
                                backgroundColor: st.color,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {ex.defectPareto.length > 0 && (
                    <div className="reports-subpareto">
                      <div className="reports-subpareto-title">Top Defect Drivers</div>
                      <div className="reports-subpareto-tags">
                        {ex.defectPareto.slice(0, 4).map((d) => (
                          <span key={d.reason} className="reports-defect-chip">
                            {d.reason}: <strong>{d.qty} pcs</strong>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. INSPECTION & YIELD ANALYTICS PACK */}
          {activePackId === 'inspections' && (
            <div className="reports-pack-body">
              <div className="reports-kpi-grid is-four">
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Inspection Tasks</div>
                  <div className="reports-kpi-value">{snapshot.inspections.summary.count}</div>
                  <div className="reports-kpi-sub">
                    {snapshot.inspections.summary.completedCount} approved / completed
                  </div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Total Sampled Qty</div>
                  <div className="reports-kpi-value">
                    {snapshot.inspections.summary.totalSampled}
                  </div>
                  <div className="reports-kpi-sub">Verified across selected window</div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Accepted / Rejected</div>
                  <div className="reports-kpi-value">
                    {snapshot.inspections.summary.totalAccepted} /{' '}
                    <span style={{ color: '#e11d48' }}>
                      {snapshot.inspections.summary.totalRejected}
                    </span>
                  </div>
                  <div className="reports-kpi-sub">Lot acceptance unit balance</div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Acceptance Yield</div>
                  <div className="reports-kpi-value">
                    {snapshot.inspections.summary.yieldPct !== null
                      ? `${snapshot.inspections.summary.yieldPct}%`
                      : '—'}
                  </div>
                  <div className="reports-kpi-sub">Accepted / Sampled ratio</div>
                </div>
              </div>

              <div className="reports-table-card">
                <div className="reports-table-wrap">
                  <table className="reports-table">
                    <thead>
                      <tr>
                        <th>Task / Report</th>
                        <th>Stream</th>
                        <th>Part / Device</th>
                        <th>Vendor / Site</th>
                        <th>GRN / WO Ref</th>
                        <th className="num">Sampled</th>
                        <th className="num">Accepted</th>
                        <th className="num">Rejected</th>
                        <th className="num">Yield</th>
                        <th>Status</th>
                        <th>Inspector</th>
                        <th className="num">PDF</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.inspections.rows.length === 0 ? (
                        <tr>
                          <td colSpan={12} className="reports-table-empty">
                            No inspection records match the active filters.
                          </td>
                        </tr>
                      ) : (
                        snapshot.inspections.rows.map((r) => (
                          <tr key={r.id}>
                            <td>
                              <button
                                type="button"
                                className="reports-link-btn"
                                onClick={() => onOpenIir?.(r.task)}
                              >
                                {r.taskCode}
                              </button>
                              <div className="reports-cell-sub">{r.reportNumber}</div>
                            </td>
                            <td>
                              <span className="reports-badge is-neutral">{r.streamCode}</span>
                            </td>
                            <td>
                              <div className="reports-cell-main">{r.partName}</div>
                              <div className="reports-cell-sub">{r.subCategory}</div>
                            </td>
                            <td>{r.vendorName}</td>
                            <td>{r.refNumber}</td>
                            <td className="num">{r.sampledQty}</td>
                            <td className="num">{r.acceptedQty}</td>
                            <td className="num">{r.rejectedQty}</td>
                            <td className="num">
                              <span className={`reports-badge ${yieldTone(r.yieldPct)}`}>
                                {r.yieldPct !== null ? `${r.yieldPct}%` : '—'}
                              </span>
                            </td>
                            <td>
                              <span className={`reports-badge ${statusPillClass(r.status)}`}>
                                {r.status}
                              </span>
                            </td>
                            <td>
                              <div className="reports-cell-main">{r.inspectorName}</div>
                              <div className="reports-cell-sub">{r.dateLabel}</div>
                            </td>
                            <td className="num">
                              <button
                                type="button"
                                className="btn-icon-mini"
                                title={`Download ${r.streamCode} PDF`}
                                onClick={() => downloadIirPdfReport(r.task)}
                              >
                                <Download size={14} />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 3. NCR / DRN & DEFECTS PACK */}
          {activePackId === 'ncrs' && (
            <div className="reports-pack-body">
              <div className="reports-kpi-grid is-four">
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Total NCRs</div>
                  <div className="reports-kpi-value">{snapshot.ncrs.summary.count}</div>
                  <div className="reports-kpi-sub">
                    {snapshot.ncrs.summary.openCount} pending review/action
                  </div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">DRNs Issued</div>
                  <div className="reports-kpi-value">{snapshot.ncrs.summary.drnCount}</div>
                  <div className="reports-kpi-sub">Vendor rejection/return notes</div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Total Rejected Units</div>
                  <div className="reports-kpi-value" style={{ color: '#e11d48' }}>
                    {snapshot.ncrs.summary.totalRejected}
                  </div>
                  <div className="reports-kpi-sub">Units quarantined under NCR</div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">CAPA Coverage</div>
                  <div className="reports-kpi-value">
                    {snapshot.ncrs.summary.capaCovered}/{snapshot.ncrs.summary.count}
                  </div>
                  <div className="reports-kpi-sub">NCRs with saved CAPA entries</div>
                </div>
              </div>

              {snapshot.ncrs.dispositionBreakdown.length > 0 && (
                <div className="reports-two-col">
                  <div className="reports-card">
                    <div className="reports-card-head">
                      <div>
                        <h3>NCR Status &amp; Disposition Mix</h3>
                        <p>Count of NCRs by current workflow outcome</p>
                      </div>
                    </div>
                    <ChartContainer
                      config={{ count: { label: 'NCR Count', color: '#4f46e5' } }}
                      height={200}
                    >
                      <BarChart
                        data={snapshot.ncrs.dispositionBreakdown}
                        margin={{ top: 8, right: 12, left: -14, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="status" tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                        <ChartTooltip content={<ChartTooltipContent />} />
                        <Bar dataKey="count" radius={[5, 5, 0, 0]} maxBarSize={42}>
                          {snapshot.ncrs.dispositionBreakdown.map((entry) => (
                            <Cell
                              key={entry.status}
                              fill={
                                entry.status === 'DRN Issued'
                                  ? '#e11d48'
                                  : entry.status === 'Review'
                                    ? '#d97706'
                                    : '#4f46e5'
                              }
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ChartContainer>
                  </div>

                  <div className="reports-card">
                    <div className="reports-card-head">
                      <div>
                        <h3>Defect Reason Pareto</h3>
                        <p>Highest-volume rejection causes across filtered NCRs</p>
                      </div>
                    </div>
                    {snapshot.ncrs.defectPareto.length > 0 ? (
                      <div className="reports-stream-list">
                        {snapshot.ncrs.defectPareto.map((d) => {
                          const topQty = snapshot.ncrs.defectPareto[0]?.qty || 1;
                          return (
                            <div key={d.reason} className="reports-stream-row">
                              <div className="reports-stream-top">
                                <span className="reports-stream-name">{d.reason}</span>
                                <span className="reports-stream-meta">
                                  <strong>{d.qty} pcs</strong> ({d.cases} cases)
                                </span>
                              </div>
                              <div className="reports-meter-track">
                                <div
                                  className="reports-meter-fill"
                                  style={{
                                    width: `${Math.max(8, Math.round((d.qty / topQty) * 100))}%`,
                                    backgroundColor: '#e11d48',
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="reports-empty-inline">No rejection reasons logged yet.</div>
                    )}
                  </div>
                </div>
              )}

              <div className="reports-table-card">
                <div className="reports-table-wrap">
                  <table className="reports-table">
                    <thead>
                      <tr>
                        <th>NCR / DRN No.</th>
                        <th>Part Name</th>
                        <th>Vendor</th>
                        <th>GRN Ref</th>
                        <th className="num">Sampled</th>
                        <th className="num">Rejected</th>
                        <th>CAPA</th>
                        <th>Status</th>
                        <th>Defect Reason</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.ncrs.rows.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="reports-table-empty">
                            No NCR / DRN records match the active filters.
                          </td>
                        </tr>
                      ) : (
                        snapshot.ncrs.rows.map((r) => (
                          <tr key={r.id}>
                            <td>
                              <button
                                type="button"
                                className="reports-link-btn"
                                onClick={() => onOpenNcrReview?.(r.ncr)}
                              >
                                {r.ncrNumber}
                              </button>
                              {r.drnNumber !== '—' && (
                                <div className="reports-cell-sub">{r.drnNumber}</div>
                              )}
                            </td>
                            <td>
                              <div className="reports-cell-main">{r.partName}</div>
                              <div className="reports-cell-sub">{r.partNumber}</div>
                            </td>
                            <td>{r.vendorName}</td>
                            <td>{r.grnNumber}</td>
                            <td className="num">{r.sampledQty}</td>
                            <td className="num" style={{ color: '#e11d48', fontWeight: 600 }}>
                              {r.rejectedQty}
                            </td>
                            <td>
                              <span
                                className={`reports-badge ${
                                  r.capaCount > 0 ? 'is-pass' : 'is-neutral'
                                }`}
                              >
                                {r.capaCount} saved
                              </span>
                            </td>
                            <td>
                              <span className={`reports-badge ${statusPillClass(r.status)}`}>
                                {r.status}
                              </span>
                            </td>
                            <td className="reports-reason-cell">{r.reasonText}</td>
                            <td>{r.dateLabel}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 4. VENDOR QUALITY SCORECARD PACK */}
          {activePackId === 'vendors' && (
            <div className="reports-pack-body">
              <div className="reports-kpi-grid is-four">
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Evaluated Suppliers</div>
                  <div className="reports-kpi-value">{snapshot.vendors.summary.vendorCount}</div>
                  <div className="reports-kpi-sub">
                    {snapshot.vendors.summary.totalLots} total lots inspected
                  </div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Preferred Tier (≥98%)</div>
                  <div className="reports-kpi-value" style={{ color: '#059669' }}>
                    {snapshot.vendors.summary.preferredCount}
                  </div>
                  <div className="reports-kpi-sub">Zero or minimal defect exposure</div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Watchlist Suppliers</div>
                  <div className="reports-kpi-value" style={{ color: '#e11d48' }}>
                    {snapshot.vendors.summary.watchlistCount}
                  </div>
                  <div className="reports-kpi-sub">Yield &lt;92% or repeat DRN/NCR</div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Supplier Weighted Yield</div>
                  <div className="reports-kpi-value">
                    {snapshot.vendors.summary.avgYieldPct !== null
                      ? `${snapshot.vendors.summary.avgYieldPct}%`
                      : '—'}
                  </div>
                  <div className="reports-kpi-sub">Across all inward &amp; vendor lots</div>
                </div>
              </div>

              <div className="reports-table-card">
                <div className="reports-table-wrap">
                  <table className="reports-table">
                    <thead>
                      <tr>
                        <th>Vendor / Supplier</th>
                        <th className="num">Lots</th>
                        <th className="num">Received</th>
                        <th className="num">Sampled</th>
                        <th className="num">Accepted</th>
                        <th className="num">Rejected</th>
                        <th>Yield Performance</th>
                        <th className="num">NCRs (Open)</th>
                        <th className="num">DRNs</th>
                        <th>Quality Tier</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.vendors.rows.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="reports-table-empty">
                            No supplier inspection data found in this reporting window.
                          </td>
                        </tr>
                      ) : (
                        snapshot.vendors.rows.map((v) => (
                          <tr key={v.vendorName}>
                            <td className="reports-cell-main">{v.vendorName}</td>
                            <td className="num">{v.lotCount}</td>
                            <td className="num">{v.receivedQty}</td>
                            <td className="num">{v.sampledQty}</td>
                            <td className="num">{v.acceptedQty}</td>
                            <td className="num">{v.rejectedQty}</td>
                            <td>
                              <div className="reports-inline-meter">
                                <span className={`reports-badge ${yieldTone(v.yieldPct)}`}>
                                  {v.yieldPct !== null ? `${v.yieldPct}%` : '—'}
                                </span>
                                <div className="reports-meter-track is-mini">
                                  <div
                                    className="reports-meter-fill"
                                    style={{
                                      width: `${v.yieldPct ?? 0}%`,
                                      backgroundColor:
                                        v.tierTone === 'pass'
                                          ? '#10b981'
                                          : v.tierTone === 'warn'
                                            ? '#f59e0b'
                                            : '#ef4444',
                                    }}
                                  />
                                </div>
                              </div>
                            </td>
                            <td className="num">
                              {v.ncrCount} ({v.openNcrCount})
                            </td>
                            <td className="num">{v.drnCount}</td>
                            <td>
                              <span
                                className={`reports-badge is-${v.tierTone}`}
                              >
                                {v.tier}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 5. DIR HOURS & WORKLOAD PACK */}
          {activePackId === 'workload' && (
            <div className="reports-pack-body">
              <div className="reports-kpi-grid is-four">
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Active QC Staff</div>
                  <div className="reports-kpi-value">{snapshot.workload.summary.staffCount}</div>
                  <div className="reports-kpi-sub">Staff members logging DIRs</div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">DIR Reports Filed</div>
                  <div className="reports-kpi-value">{snapshot.workload.summary.dirCount}</div>
                  <div className="reports-kpi-sub">
                    {snapshot.workload.summary.approvedCount} manager-approved
                  </div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Total Logged Hours</div>
                  <div className="reports-kpi-value">
                    {snapshot.workload.summary.loggedHours} hrs
                  </div>
                  <div className="reports-kpi-sub">
                    {snapshot.workload.summary.actualHours} auto-tracked hrs
                  </div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">DIR Units Inspected</div>
                  <div className="reports-kpi-value">{snapshot.workload.summary.inspectedQty}</div>
                  <div className="reports-kpi-sub">Across filtered work logs</div>
                </div>
              </div>

              <div className="reports-table-card">
                <div className="reports-table-card-head">
                  <h3>Staff Summary by Inspector / Engineer</h3>
                  <button
                    type="button"
                    className="reports-link-btn"
                    onClick={() => onOpenDirs?.()}
                  >
                    Open DIR Register →
                  </button>
                </div>
                <div className="reports-table-wrap">
                  <table className="reports-table">
                    <thead>
                      <tr>
                        <th>Staff Member</th>
                        <th>Role</th>
                        <th className="num">DIR Logs</th>
                        <th className="num">Approved</th>
                        <th className="num">Logged Hrs</th>
                        <th className="num">Actual Hrs</th>
                        <th className="num">Inspected</th>
                        <th className="num">Passed</th>
                        <th className="num">Failed</th>
                        <th className="num">Pass Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.workload.staffRows.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="reports-table-empty">
                            No DIR logs found in this reporting window.
                          </td>
                        </tr>
                      ) : (
                        snapshot.workload.staffRows.map((s) => (
                          <tr key={s.staffEmail || s.staffName}>
                            <td>
                              <div className="reports-cell-main">{s.staffName}</div>
                              <div className="reports-cell-sub">{s.staffEmail}</div>
                            </td>
                            <td>{s.staffRole}</td>
                            <td className="num">{s.dirCount}</td>
                            <td className="num">{s.approvedCount}</td>
                            <td className="num">
                              <strong>{s.loggedHours}</strong>
                            </td>
                            <td className="num">{s.actualHours}</td>
                            <td className="num">{s.inspectedQty}</td>
                            <td className="num">{s.passedQty}</td>
                            <td className="num">{s.failedQty}</td>
                            <td className="num">
                              <span className={`reports-badge ${yieldTone(s.yieldPct)}`}>
                                {s.yieldPct !== null ? `${s.yieldPct}%` : '—'}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 6. FIELD COMPLAINTS & CAPA PACK */}
          {activePackId === 'complaints' && (
            <div className="reports-pack-body">
              <div className="reports-kpi-grid is-four">
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Total Cases</div>
                  <div className="reports-kpi-value">{snapshot.complaints.summary.count}</div>
                  <div className="reports-kpi-sub">
                    {snapshot.complaints.summary.openCount} active / open
                  </div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Critical / High Open</div>
                  <div className="reports-kpi-value" style={{ color: '#e11d48' }}>
                    {snapshot.complaints.summary.criticalHighCount}
                  </div>
                  <div className="reports-kpi-sub">Priority field escalations</div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Affected Field Units</div>
                  <div className="reports-kpi-value">
                    {snapshot.complaints.summary.affectedUnits}
                  </div>
                  <div className="reports-kpi-sub">Total units impacted</div>
                </div>
                <div className="reports-kpi-card">
                  <div className="reports-kpi-label">Resolution &amp; CAPA</div>
                  <div className="reports-kpi-value">
                    {snapshot.complaints.summary.resolutionRate}%
                  </div>
                  <div className="reports-kpi-sub">
                    {snapshot.complaints.summary.capaDocumentedCount} cases with CAPA
                  </div>
                </div>
              </div>

              <div className="reports-table-card">
                <div className="reports-table-wrap">
                  <table className="reports-table">
                    <thead>
                      <tr>
                        <th>Case No.</th>
                        <th>Type</th>
                        <th>Severity</th>
                        <th>Customer / Site</th>
                        <th>Device Model</th>
                        <th>Defect Category</th>
                        <th className="num">Qty</th>
                        <th>Investigator</th>
                        <th>RCA / CAPA</th>
                        <th>Status</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.complaints.rows.length === 0 ? (
                        <tr>
                          <td colSpan={11} className="reports-table-empty">
                            No field failures or complaints recorded in this window.
                          </td>
                        </tr>
                      ) : (
                        snapshot.complaints.rows.map((c) => (
                          <tr key={c.id}>
                            <td>
                              <button
                                type="button"
                                className="reports-link-btn"
                                onClick={() => onOpenComplaint?.(c.complaint)}
                              >
                                {c.complaintNumber}
                              </button>
                            </td>
                            <td>{c.recordType}</td>
                            <td>
                              <span
                                className={`reports-badge ${severityPillClass(c.severity)}`}
                              >
                                {c.severity}
                              </span>
                            </td>
                            <td>{c.customerName}</td>
                            <td className="reports-cell-main">{c.deviceModel}</td>
                            <td>{c.defectCategory}</td>
                            <td className="num">{c.affectedQty}</td>
                            <td>{c.assignedToName}</td>
                            <td>
                              <span
                                className={`reports-badge ${
                                  c.hasCapa ? 'is-pass' : c.hasRca ? 'is-warn' : 'is-neutral'
                                }`}
                              >
                                {c.hasCapa ? 'CAPA Done' : c.hasRca ? 'RCA Only' : 'Pending'}
                              </span>
                            </td>
                            <td>
                              <span className={`reports-badge ${statusPillClass(c.status)}`}>
                                {c.status}
                              </span>
                            </td>
                            <td>{c.dateLabel}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
