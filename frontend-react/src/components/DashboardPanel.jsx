import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  FileWarning,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from './ui/chart.jsx';
import { buildDashboardData } from '../utils/dashboardMetrics.js';
import { AnimatedNumber } from '../utils/animations.js';
import { DashboardSkeletonView, SyncStatusBadge } from './SkeletonLoaders.jsx';

const KPI_ICONS = {
  clipboard: ClipboardList,
  clock: Clock,
  check: CheckCircle2,
  fileText: FileText,
  alert: AlertTriangle,
  fileWarning: FileWarning,
  shield: ShieldCheck,
  users: Users,
};

function getInitials(name = 'Q') {
  return String(name || 'Q')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function getPriorityTone(priority = 'Medium') {
  const p = String(priority).toLowerCase();
  if (p === 'high' || p === 'urgent') return 'is-high';
  if (p === 'low') return 'is-low';
  return 'is-medium';
}

function SegmentedRadialGauge({ ratePct = 0, accentColor = '#059669' }) {
  const totalSegments = 20;
  const clamped = Math.max(0, Math.min(100, Number(ratePct || 0)));
  const filledCount = Math.round((clamped / 100) * totalSegments);

  const gaugeData = useMemo(
    () =>
      Array.from({ length: totalSegments }, (_, idx) => ({
        name: `seg-${idx + 1}`,
        value: 1,
        filled: idx < filledCount,
      })),
    [filledCount]
  );

  return (
    <div className="dash-gauge-wrap">
      <ChartContainer
        config={{
          gauge: { label: 'Rate', color: accentColor },
        }}
        height={172}
        className="dash-gauge-chart"
      >
        <PieChart>
          <Pie
            data={gaugeData}
            dataKey="value"
            startAngle={180}
            endAngle={0}
            cx="50%"
            cy="82%"
            innerRadius={68}
            outerRadius={92}
            paddingAngle={3}
            cornerRadius={4}
            stroke="none"
            isAnimationActive={false}
          >
            {gaugeData.map((entry, idx) => (
              <Cell
                key={entry.name}
                fill={
                  entry.filled
                    ? accentColor
                    : '#e2e8f0'
                }
                opacity={entry.filled ? 0.55 + (idx / totalSegments) * 0.45 : 0.85}
              />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
      <div className="dash-gauge-center">
        <span className="dash-gauge-pill" style={{ color: accentColor }}>
          {clamped.toFixed(1)}%
        </span>
        <strong className="dash-gauge-num">{clamped.toFixed(1)}%</strong>
      </div>
    </div>
  );
}

function InteractiveCalendarWidget({ eventsMap, onOpenTarget, isInspector = false }) {
  const [cursorDate, setCursorDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDayKey, setSelectedDayKey] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
  });
  const [showAllModal, setShowAllModal] = useState(false);

  const year = cursorDate.getFullYear();
  const month = cursorDate.getMonth();
  const monthLabel = cursorDate.toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
  });

  const cells = useMemo(() => {
    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const list = [];
    for (let i = 0; i < firstDow; i += 1) {
      list.push({ empty: true, key: `pad-${i}` });
    }
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(today.getDate()).padStart(2, '0')}`;

    for (let d = 1; d <= daysInMonth; d += 1) {
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(
        2,
        '0'
      )}`;
      const evs = eventsMap.get(key) || [];
      let tone = '';
      if (evs.some((e) => e.kind === 'ncr')) tone = 'is-rose';
      else if (evs.some((e) => e.kind === 'due')) tone = 'is-indigo';
      else if (evs.some((e) => e.kind === 'completed')) tone = 'is-emerald';
      else if (evs.length > 0) tone = 'is-amber';

      list.push({
        empty: false,
        day: d,
        key,
        isToday: key === todayKey,
        isSelected: key === selectedDayKey,
        count: evs.length,
        tone,
      });
    }
    return list;
  }, [year, month, eventsMap, selectedDayKey]);

  const selectedEvents = eventsMap.get(selectedDayKey) || [];

  return (
    <div className="dash-card dash-calendar-card">
      <div className="dash-card-head">
        <div className="dash-card-title-row">
          <CalendarIcon size={16} strokeWidth={1.9} className="dash-head-icon" aria-hidden="true" />
          <h3>QC Calendar</h3>
        </div>
        <div className="dash-cal-nav">
          <button
            type="button"
            className="dash-icon-btn"
            aria-label="Previous month"
            onClick={() => setCursorDate(new Date(year, month - 1, 1))}
          >
            <ChevronLeft size={14} />
          </button>
          <span className="dash-cal-month">{monthLabel}</span>
          <button
            type="button"
            className="dash-icon-btn"
            aria-label="Next month"
            onClick={() => setCursorDate(new Date(year, month + 1, 1))}
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>

      <div className="dash-cal-weekdays" aria-hidden="true">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>

      <div className="dash-cal-grid" role="grid" aria-label={`Calendar for ${monthLabel}`}>
        {cells.map((c) =>
          c.empty ? (
            <span key={c.key} className="dash-cal-cell is-empty" />
          ) : (
            <button
              key={c.key}
              type="button"
              className={`dash-cal-cell ${c.tone} ${c.isSelected ? 'is-selected' : ''} ${
                c.isToday ? 'is-today' : ''
              }`.trim()}
              onClick={() => setSelectedDayKey(c.key)}
              title={c.count > 0 ? `${c.count} QMS event(s) on ${c.key}` : c.key}
            >
              <span>{c.day}</span>
              {c.count > 0 && <span className="dash-cal-dot" aria-hidden="true" />}
            </button>
          )
        )}
      </div>

      <div className="dash-cal-events">
        <div className="dash-cal-events-head">
          <span>{selectedDayKey}</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <span>{selectedEvents.length} item{selectedEvents.length === 1 ? '' : 's'}</span>
            {selectedEvents.length > 0 && (
              <button
                type="button"
                className="dash-text-link"
                style={{ fontSize: '11px' }}
                onClick={() => setShowAllModal(true)}
              >
                View all
              </button>
            )}
          </span>
        </div>
        {selectedEvents.length === 0 ? (
          <div className="dash-cal-empty">No inspections, due dates, or DIR logs on this date.</div>
        ) : (
          <div className="dash-cal-event-list">
            {selectedEvents.slice(0, 2).map((ev) => (
              <button
                key={ev.id}
                type="button"
                className="dash-cal-event-item"
                onClick={() => onOpenTarget?.(ev.section, ev.entityId)}
              >
                <span className={`dash-cal-tag is-${ev.kind}`}>{ev.code}</span>
                <span className="dash-cal-event-label">{ev.label}</span>
                <ArrowUpRight size={12} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>

      {showAllModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`QC Calendar items for ${selectedDayKey}`}
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowAllModal(false);
            }}
          >
            <div className="modal-card modal-card-wide">
              <div className="modal-header">
                <div>
                  <div className="modal-title-with-icon">
                    <CalendarIcon size={17} strokeWidth={1.9} aria-hidden="true" />
                    <h3>QC Calendar · {selectedDayKey}</h3>
                    <span className="iir-count-tag">{selectedEvents.length}</span>
                  </div>
                  <p className="panel-subtitle" style={{ marginTop: 4, marginBottom: 0 }}>
                    {isInspector
                      ? 'Showing only tasks and daily logs assigned to you on this date.'
                      : 'All scheduled, in-progress, and completed QMS items on this date.'}
                  </p>
                </div>
                <button
                  type="button"
                  className="modal-close-icon-btn"
                  aria-label="Close calendar modal"
                  onClick={() => setShowAllModal(false)}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <div
                className="dash-cal-event-list"
                style={{ maxHeight: '55vh', overflowY: 'auto', padding: '2px', gap: 8 }}
              >
                {selectedEvents.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    className="dash-cal-event-item"
                    style={{ padding: '10px 12px', fontSize: '13px' }}
                    onClick={() => {
                      setShowAllModal(false);
                      onOpenTarget?.(ev.section, ev.entityId);
                    }}
                  >
                    <span className={`dash-cal-tag is-${ev.kind}`}>{ev.code}</span>
                    <span className="dash-cal-event-label">{ev.label}</span>
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

/**
 * Role-specific QMS Dashboard combining personalized KPI bento cards,
 * Shadcn/Recharts throughput & yield visualizations, focus queues, and QC calendar.
 */
export default function DashboardPanel({
  user,
  tasks = [],
  ncrs = [],
  dirs = [],
  users = [],
  loading = false,
  onNavigate,
}) {
  const [rangeDays, setRangeDays] = useState(30);

  const data = useMemo(
    () => buildDashboardData({ user, tasks, ncrs, dirs, users, rangeDays }),
    [user, tasks, ncrs, dirs, users, rangeDays]
  );

  function handleOpenEntity(targetSection, entityId) {
    if (!onNavigate) return;
    if (targetSection === 'task-iir' && entityId) {
      onNavigate({ section: 'task-iir', taskId: entityId });
      return;
    }
    if (targetSection === 'ncr-review' && entityId) {
      onNavigate({ section: 'ncr-review', ncrId: entityId });
      return;
    }
    onNavigate({ section: targetSection || 'tasks' });
  }

  if (loading && tasks.length === 0 && ncrs.length === 0) {
    return (
      <section className="panel dash-shell" aria-label="Dashboard">
        <div className="dash-top-row">
          <div>
            <h2>{data.greeting}</h2>
            <p className="panel-subtitle">Syncing role-specific QMS telemetry...</p>
          </div>
          <SyncStatusBadge label="Loading dashboard..." />
        </div>
        <DashboardSkeletonView />
      </section>
    );
  }

  return (
    <section className="panel dash-shell section-transition" aria-label="Dashboard">
      {/* Greeting & Controls Header (Image 2 + Image 1) */}
      <header className="dash-top-row">
        <div className="dash-greeting-block">
          <div className="dash-title-wrap">
            <h2>{data.greeting}</h2>
            <span className={`dash-role-pill is-${data.profileKey}`}>
              <Sparkles size={12} strokeWidth={2} aria-hidden="true" />
              <span>{data.roleLabel}</span>
            </span>
          </div>
          <p className="panel-subtitle">{data.subtitle}</p>
        </div>

        <div className="dash-controls-row">
          {loading && <SyncStatusBadge label="Syncing..." />}
          <div className="dash-range-tabs" role="tablist" aria-label="Chart date range">
            {[
              { days: 7, label: '7D' },
              { days: 30, label: '30D' },
              { days: 180, label: '6M' },
            ].map((opt) => (
              <button
                key={opt.days}
                type="button"
                role="tab"
                aria-selected={rangeDays === opt.days}
                className={`dash-range-btn ${rangeDays === opt.days ? 'is-active' : ''}`}
                onClick={() => setRangeDays(opt.days)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {data.primaryAction && (
            <button
              type="button"
              className="btn btn-primary dash-primary-cta"
              onClick={() => handleOpenEntity(data.primaryAction.section)}
            >
              <span>{data.primaryAction.label}</span>
              <ArrowUpRight size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {/* Row 1: 4 Role-Specific KPI Bento Cards */}
      <div className="dash-kpi-grid" aria-label="Key role metrics">
        {data.kpis.map((kpi) => {
          const IconComp = KPI_ICONS[kpi.iconName] || ClipboardList;
          const isNumericVal =
            typeof kpi.value === 'number' ||
            (typeof kpi.value === 'string' && /^\d+(\.\d+)?$/.test(kpi.value.trim()));
          return (
            <button
              key={kpi.id}
              type="button"
              className={`dash-kpi-card qms-expand-card is-${kpi.tone}`}
              onClick={() => handleOpenEntity(kpi.targetSection)}
            >
              <div className="dash-kpi-icon-row">
                <span className={`dash-kpi-icon is-${kpi.tone}`}>
                  <IconComp size={17} strokeWidth={1.85} aria-hidden="true" />
                </span>
                <ArrowUpRight size={14} className="dash-kpi-arrow" aria-hidden="true" />
              </div>
              <div className="dash-kpi-value">
                {isNumericVal ? <AnimatedNumber value={Number(kpi.value)} /> : kpi.value}
              </div>
              <div className="dash-kpi-label">{kpi.label}</div>
              <div className="dash-kpi-sub">{kpi.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Row 2: Shadcn Primary BarChart (8 cols) + Status & Shadcn Gauge Stack (4 cols) */}
      <div className="dash-bento-main">
        <article className="dash-card dash-chart-card">
          <div className="dash-card-head">
            <div>
              <h3>{data.primaryChart.title}</h3>
              <p className="dash-card-sub">{data.primaryChart.subtitle}</p>
            </div>
            <button
              type="button"
              className="dash-icon-btn"
              title="Open detailed register"
              aria-label="Open detailed register"
              onClick={() =>
                handleOpenEntity(data.profileKey === 'engineer' ? 'ncrs' : 'iirs')
              }
            >
              <ArrowUpRight size={15} />
            </button>
          </div>

          <div className="dash-chart-headlines">
            <div className="dash-headline-stat">
              <span className="dash-stat-kicker">{data.primaryChart.primaryLabel}</span>
              <div className="dash-stat-val-row">
                <strong>{data.primaryChart.primaryValue}</strong>
                <span className={`dash-delta-pill is-${data.primaryChart.primaryTone}`}>
                  {data.primaryChart.primaryBadge}
                </span>
              </div>
            </div>

            <div className="dash-headline-stat">
              <span className="dash-stat-kicker">{data.primaryChart.secondaryLabel}</span>
              <div className="dash-stat-val-row">
                <strong>{data.primaryChart.secondaryValue}</strong>
                <span className={`dash-delta-pill is-${data.primaryChart.secondaryTone}`}>
                  {data.primaryChart.secondaryBadge}
                </span>
              </div>
            </div>
          </div>

          <ChartContainer
            id={`primary-${data.profileKey}`}
            config={data.primaryChart.config}
            height={305}
            className="dash-recharts-box"
          >
            <BarChart
              data={data.primaryChart.data}
              margin={{ top: 10, right: 8, left: -18, bottom: 2 }}
              barGap={4}
            >
              <defs>
                <pattern
                  id="qmsBarHatch"
                  width="6"
                  height="6"
                  patternTransform="rotate(45 0 0)"
                  patternUnits="userSpaceOnUse"
                >
                  <rect width="6" height="6" fill="var(--color-primary)" fillOpacity="0.14" />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke="var(--color-primary)"
                    strokeWidth="2"
                    strokeOpacity="0.22"
                  />
                </pattern>
                <linearGradient id="qmsBarPrimaryGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="1" />
                  <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.78" />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#eef2f6" strokeDasharray="3 3" />
              <XAxis
                dataKey="period"
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#64748b', fontSize: 12 }}
                dy={6}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                allowDecimals={false}
              />
              <ChartTooltip
                cursor={{ fill: 'rgba(79, 70, 229, 0.06)', radius: 8 }}
                content={
                  <ChartTooltipContent
                    tone="dark"
                    indicator="square"
                    labelFormatter={(_, payload) =>
                      payload?.[0]?.payload?.fullLabel || payload?.[0]?.payload?.period
                    }
                  />
                }
              />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar
                dataKey="primary"
                stackId="a"
                radius={[6, 6, 6, 6]}
                maxBarSize={46}
                background={{ fill: 'url(#qmsBarHatch)', radius: 8 }}
              >
                {data.primaryChart.data.map((entry, idx) => (
                  <Cell
                    key={`p-${entry.period}-${idx}`}
                    fill={
                      entry.isCurrent || entry.primary > 0
                        ? 'url(#qmsBarPrimaryGrad)'
                        : 'url(#qmsBarHatch)'
                    }
                  />
                ))}
              </Bar>
              <Bar
                dataKey="secondary"
                stackId="a"
                fill="var(--color-secondary)"
                radius={[6, 6, 0, 0]}
                maxBarSize={46}
              />
            </BarChart>
          </ChartContainer>
        </article>

        <div className="dash-right-stack">
          {/* Pipeline Status Card (Image 2 Formation status) */}
          <article className="dash-card dash-pipeline-card">
            <div className="dash-card-head">
              <div>
                <h3>{data.pipelineCard.title}</h3>
                <p className="dash-card-sub">{data.pipelineCard.subtitle}</p>
              </div>
              <span className="dash-pipeline-badge">{data.pipelineCard.badge}</span>
            </div>

            <div className="dash-striped-progress" aria-label={`${data.pipelineCard.pct}% complete`}>
              <div
                className="dash-striped-fill"
                style={{ width: `${Math.max(8, Math.min(100, data.pipelineCard.pct))}%` }}
              />
            </div>

            <div className="dash-stage-chips">
              {data.pipelineCard.stages.map((st) => (
                <div key={st.label} className={`dash-stage-chip is-${st.tone}`}>
                  <span className="dash-stage-count">{st.count}</span>
                  <span className="dash-stage-name">{st.label}</span>
                </div>
              ))}
            </div>

            <p className="dash-pipeline-eta">{data.pipelineCard.etaLabel}</p>

            <button
              type="button"
              className="dash-outline-action"
              onClick={() => handleOpenEntity(data.pipelineCard.targetSection)}
            >
              <span>{data.pipelineCard.ctaLabel}</span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </article>

          {/* Segmented Semi-Circle Gauge Card (Image 2 Success Rate) */}
          <article className="dash-card dash-gauge-card">
            <div className="dash-card-head">
              <div>
                <h3>{data.gaugeCard.title}</h3>
                <p className="dash-card-sub">{data.gaugeCard.subtitle}</p>
              </div>
              <span className="dash-gauge-delta">{data.gaugeCard.deltaLabel}</span>
            </div>

            <SegmentedRadialGauge
              ratePct={data.gaugeCard.ratePct}
              accentColor={data.gaugeCard.accentColor}
            />

            <p className="dash-gauge-caption">{data.gaugeCard.caption}</p>

            <div className="dash-gauge-footer">
              <div>
                <span>{data.gaugeCard.leftLabel}</span>
                <strong>{data.gaugeCard.leftValue}</strong>
              </div>
              <div>
                <span>{data.gaugeCard.rightLabel}</span>
                <strong>{data.gaugeCard.rightValue}</strong>
              </div>
            </div>
          </article>
        </div>
      </div>

      {/* Row 3: 3-Column Bento — Category Mix + Area Sparkline | Focus Queue Cards | Interactive Calendar */}
      <div className="dash-bento-mid">
        {/* Category Mix + Shadcn 7-Day Area Trend (Image 3 Categories + Shadcn AreaChart) */}
        <article className="dash-card dash-mix-card">
          <div className="dash-card-head">
            <div>
              <h3>{data.categoryMixCard.title}</h3>
              <p className="dash-card-sub">{data.categoryMixCard.subtitle}</p>
            </div>
          </div>

          <div className="dash-mix-strip" role="img" aria-label="Workflow category shares">
            {data.categoryMixCard.segments.map((seg) => (
              <div
                key={seg.key}
                className="dash-mix-seg"
                style={{
                  width: `${Math.max(seg.count > 0 ? 10 : 0, seg.pct)}%`,
                  backgroundColor: seg.color,
                }}
                title={`${seg.label}: ${seg.count} (${seg.pct}%)`}
              />
            ))}
          </div>

          <div className="dash-mix-legend">
            {data.categoryMixCard.segments.map((seg) => (
              <div key={seg.key} className="dash-mix-legend-item">
                <span className="dash-mix-dot" style={{ backgroundColor: seg.color }} />
                <span className="dash-mix-name">{seg.label}</span>
                <strong>
                  {seg.count} <small>({seg.pct}%)</small>
                </strong>
              </div>
            ))}
          </div>

          <div className="dash-spark-head">
            <span>{data.categoryMixCard.trendLabel}</span>
          </div>

          <ChartContainer
            id={`spark-${data.profileKey}`}
            config={{
              activity: { label: 'QC Events', color: '#4f46e5' },
            }}
            height={118}
            className="dash-spark-box"
          >
            <AreaChart
              data={data.categoryMixCard.trendSeries}
              margin={{ top: 6, right: 4, left: -26, bottom: 0 }}
            >
              <defs>
                <linearGradient id="qmsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-activity)" stopOpacity={0.34} />
                  <stop offset="95%" stopColor="var(--color-activity)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#f1f5f9" />
              <XAxis
                dataKey="day"
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#94a3b8', fontSize: 11 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                allowDecimals={false}
                tick={{ fill: '#94a3b8', fontSize: 10 }}
              />
              <ChartTooltip content={<ChartTooltipContent tone="dark" indicator="line" />} />
              <Area
                type="monotone"
                dataKey="activity"
                stroke="var(--color-activity)"
                strokeWidth={2.2}
                fill="url(#qmsAreaGrad)"
              />
            </AreaChart>
          </ChartContainer>
        </article>

        {/* Focus Queue Preview (Image 1 Taskly 2-card queue) */}
        <article className="dash-card dash-queue-card">
          <div className="dash-card-head">
            <h3>{data.focusQueueCard.title}</h3>
            <button
              type="button"
              className="dash-text-link"
              onClick={() => handleOpenEntity(data.profileKey === 'engineer' ? 'ncrs' : 'tasks')}
            >
              View all
            </button>
          </div>

          <div className="dash-status-pills">
            {data.focusQueueCard.statusTabs.map((tab) => (
              <span key={tab.id} className={`dash-status-pill is-${tab.tone}`}>
                <span>{tab.label}</span>
                <strong>{tab.count}</strong>
              </span>
            ))}
          </div>

          {data.focusQueueCard.items.length === 0 ? (
            <div className="dash-empty-inline">
              No active items queued for your role right now.
            </div>
          ) : (
            <div className="dash-mini-cards">
              {data.focusQueueCard.items.slice(0, 2).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="dash-mini-card"
                  onClick={() => handleOpenEntity(item.openSection, item.entityId)}
                >
                  <div className="dash-mini-top">
                    <span className={`dash-prio-pill ${getPriorityTone(item.priority)}`}>
                      {item.priority}
                    </span>
                    <span className="dash-due-pill">{item.dueDateLabel}</span>
                  </div>
                  <div className="dash-mini-title" title={item.title}>
                    {item.title}
                  </div>
                  <div className="dash-mini-sub">
                    {item.badgeRef || item.taskCode} · {item.subCategory}
                  </div>
                  <div className="dash-mini-foot">
                    <span className="dash-mini-user">
                      <span className="dash-mini-avatar">{getInitials(item.assigneeName)}</span>
                      <span>{item.assigneeName}</span>
                    </span>
                    <span className="dash-mini-meta">{item.progressLabel}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </article>

        {/* Interactive QC Calendar (Image 1 Calendar) */}
        <InteractiveCalendarWidget
          eventsMap={data.calendarEvents}
          onOpenTarget={handleOpenEntity}
          isInspector={data.profileKey === 'inspector'}
        />
      </div>

      {/* Row 4: Recent QMS Activity (8 cols) + Dark Role Spotlight (4 cols) */}
      <div className="dash-bento-bottom">
        <article className="dash-card dash-recent-card">
          <div className="dash-card-head">
            <div>
              <h3>Recent QMS Activity</h3>
              <p className="dash-card-sub">
                Latest tasks, inspection reports, and NCR updates visible to your role
              </p>
            </div>
          </div>

          {data.recentActivity.length === 0 ? (
            <div className="dash-empty-inline">
              No recent QMS events recorded yet.
            </div>
          ) : (
            <div className="dash-activity-list">
              {data.recentActivity.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className="dash-activity-row"
                  onClick={() => handleOpenEntity(row.openSection, row.entityId)}
                >
                  <span className="dash-act-avatar">{getInitials(row.person)}</span>
                  <div className="dash-act-main">
                    <div className="dash-act-title">{row.title}</div>
                    <div className="dash-act-sub">
                      <span className="dash-act-code">{row.code}</span>
                      <span>·</span>
                      <span>{row.person}</span>
                      <span>·</span>
                      <span>{row.sub}</span>
                    </div>
                  </div>
                  <span className={`dash-act-stage is-${row.stageTone}`}>{row.stageLabel}</span>
                  <span className="dash-act-time">
                    {row.dateLabel}
                    {row.timeLabel ? ` · ${row.timeLabel}` : ''}
                  </span>
                </button>
              ))}
            </div>
          )}
        </article>

        {data.darkHero && (
          <article className="dash-dark-card">
            <div className="dash-dark-eyebrow">{data.darkHero.eyebrow}</div>
            <h3 className="dash-dark-title">{data.darkHero.title}</h3>
            <div className="dash-dark-metric">{data.darkHero.metric}</div>
            <p className="dash-dark-sub">{data.darkHero.sub}</p>

            <div className="dash-dark-stats">
              <div>
                <span>{data.darkHero.statA.label}</span>
                <strong>{data.darkHero.statA.value}</strong>
              </div>
              <div>
                <span>{data.darkHero.statB.label}</span>
                <strong>{data.darkHero.statB.value}</strong>
              </div>
            </div>

            <div className="dash-dark-actions">
              <button
                type="button"
                className="dash-dark-btn is-primary"
                onClick={() => handleOpenEntity(data.darkHero.primaryBtn.section)}
              >
                {data.darkHero.primaryBtn.label}
              </button>
              <button
                type="button"
                className="dash-dark-btn"
                onClick={() => handleOpenEntity(data.darkHero.secondaryBtn.section)}
              >
                {data.darkHero.secondaryBtn.label}
              </button>
            </div>
          </article>
        )}
      </div>
    </section>
  );
}
