import * as React from 'react';
import * as RechartsPrimitive from 'recharts';

const ChartContext = React.createContext(null);

export function useChart() {
  const context = React.useContext(ChartContext);
  if (!context) {
    throw new Error('useChart must be used within a <ChartContainer />');
  }
  return context;
}

function ChartStyle({ id, config }) {
  const colorEntries = Object.entries(config || {}).filter(
    ([, itemConfig]) => Boolean(itemConfig?.color)
  );
  if (colorEntries.length === 0) return null;

  const declarations = colorEntries
    .map(([key, itemConfig]) => `  --color-${key}: ${itemConfig.color};`)
    .join('\n');

  return (
    <style>{`[data-chart="${id}"] {\n${declarations}\n}`}</style>
  );
}

/**
 * Shadcn-compatible ChartContainer wrapping Recharts ResponsiveContainer
 * and exposing CSS variables (`--color-<key>`) from `config`.
 */
export function ChartContainer({
  id,
  config = {},
  className = '',
  height = 240,
  children,
  ...props
}) {
  const reactId = React.useId();
  const chartId = `chart-${(id || reactId).replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-slot="chart"
        data-chart={chartId}
        className={`shadcn-chart-container ${className}`.trim()}
        style={{ width: '100%', height: typeof height === 'number' ? `${height}px` : height }}
        {...props}
      >
        <ChartStyle id={chartId} config={config} />
        <RechartsPrimitive.ResponsiveContainer width="100%" height="100%">
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  );
}

export const ChartTooltip = RechartsPrimitive.Tooltip;
export const ChartLegend = RechartsPrimitive.Legend;

/**
 * Shadcn-styled tooltip popover reading labels and colors from ChartConfig.
 */
export function ChartTooltipContent({
  active,
  payload,
  label,
  labelFormatter,
  valueFormatter,
  hideLabel = false,
  hideIndicator = false,
  indicator = 'dot',
  tone = 'light',
}) {
  const { config } = useChart();

  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const formattedLabel = labelFormatter ? labelFormatter(label, payload) : label;

  return (
    <div className={`shadcn-tooltip ${tone === 'dark' ? 'is-dark' : ''}`}>
      {!hideLabel && formattedLabel !== undefined && formattedLabel !== '' && (
        <div className="shadcn-tooltip-label">{formattedLabel}</div>
      )}
      <div className="shadcn-tooltip-list">
        {payload.map((entry, idx) => {
          const dataKey = String(entry.dataKey || entry.name || idx);
          const itemConfig = config?.[dataKey] || config?.[entry.name] || {};
          const itemColor =
            entry.color ||
            entry.payload?.fill ||
            itemConfig.color ||
            '#4f46e5';
          const displayName = itemConfig.label || entry.name || dataKey;
          const rawValue = entry.value;
          const displayValue = valueFormatter
            ? valueFormatter(rawValue, dataKey, entry)
            : typeof rawValue === 'number'
              ? rawValue.toLocaleString()
              : rawValue;

          return (
            <div key={`${dataKey}-${idx}`} className="shadcn-tooltip-row">
              <div className="shadcn-tooltip-key">
                {!hideIndicator && (
                  <span
                    className={`shadcn-tooltip-ind is-${indicator}`}
                    style={{ backgroundColor: itemColor }}
                    aria-hidden="true"
                  />
                )}
                <span>{displayName}</span>
              </div>
              <span className="shadcn-tooltip-val">{displayValue}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Shadcn-styled chart legend mapped to ChartConfig keys.
 */
export function ChartLegendContent({ payload = [], className = '' }) {
  const { config } = useChart();
  if (!payload || payload.length === 0) return null;

  return (
    <div className={`shadcn-legend ${className}`.trim()}>
      {payload.map((entry, idx) => {
        const key = String(entry.dataKey || entry.value || idx);
        const itemConfig = config?.[key] || {};
        const color = entry.color || itemConfig.color || '#4f46e5';
        return (
          <div key={`${key}-${idx}`} className="shadcn-legend-item">
            <span
              className="shadcn-legend-dot"
              style={{ backgroundColor: color }}
              aria-hidden="true"
            />
            <span>{itemConfig.label || entry.value}</span>
          </div>
        );
      })}
    </div>
  );
}
