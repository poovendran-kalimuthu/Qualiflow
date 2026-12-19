const metrics = {
  vitals: {
    ttfbMs: null,
    fcpMs: null,
    lcpMs: null,
    cls: 0,
    inpMs: null,
  },
  api: {
    totalRequests: 0,
    totalErrors: 0,
    durationsMs: [],
    byRoute: {},
    recent: [],
  },
  cache: {
    hits: 0,
    misses: 0,
  },
  currentRoute: 'dashboard',
};

let observerStarted = false;

export function setPerfCurrentRoute(routeName = 'dashboard') {
  metrics.currentRoute = String(routeName || 'dashboard');
}

export function recordApiMetric({
  path = '',
  method = 'GET',
  durationMs = 0,
  serverDurationMs = null,
  status = 200,
  ok = true,
} = {}) {
  metrics.api.totalRequests += 1;
  if (!ok) metrics.api.totalErrors += 1;

  const rounded = Number(durationMs.toFixed(1));
  metrics.api.durationsMs.push(rounded);
  if (metrics.api.durationsMs.length > 200) {
    metrics.api.durationsMs.shift();
  }

  const routeKey = metrics.currentRoute || 'unknown';
  metrics.api.byRoute[routeKey] = (metrics.api.byRoute[routeKey] || 0) + 1;

  metrics.api.recent.push({
    path,
    method,
    durationMs: rounded,
    serverDurationMs,
    status,
    route: routeKey,
    ts: Date.now(),
  });
  if (metrics.api.recent.length > 30) {
    metrics.api.recent.shift();
  }
}

export function recordCacheEvent(hit = true) {
  if (hit) metrics.cache.hits += 1;
  else metrics.cache.misses += 1;
}

function percentile(values, p) {
  if (!values || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function getPerfSnapshot() {
  const durs = metrics.api.durationsMs;
  const avgApiMs =
    durs.length > 0 ? Number((durs.reduce((a, b) => a + b, 0) / durs.length).toFixed(1)) : null;
  const totalCache = metrics.cache.hits + metrics.cache.misses;
  return {
    vitals: { ...metrics.vitals },
    api: {
      totalRequests: metrics.api.totalRequests,
      totalErrors: metrics.api.totalErrors,
      avgMs: avgApiMs,
      p95Ms: percentile(durs, 95),
      byRoute: { ...metrics.api.byRoute },
      recent: [...metrics.api.recent],
    },
    cache: {
      hits: metrics.cache.hits,
      misses: metrics.cache.misses,
      hitRatePct: totalCache > 0 ? Number(((metrics.cache.hits / totalCache) * 100).toFixed(1)) : 0,
    },
  };
}

export function initPerfObserver() {
  if (observerStarted || typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') {
    return;
  }
  observerStarted = true;

  try {
    const navEntries = performance.getEntriesByType?.('navigation');
    if (navEntries && navEntries[0]) {
      const nav = navEntries[0];
      if (nav.responseStart > 0 && nav.requestStart >= 0) {
        metrics.vitals.ttfbMs = Number((nav.responseStart - nav.requestStart).toFixed(1));
      }
    }
  } catch {
    // Ignore unsupported navigation timing
  }

  try {
    const paintObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === 'first-contentful-paint') {
          metrics.vitals.fcpMs = Number(entry.startTime.toFixed(1));
        }
      }
    });
    paintObs.observe({ type: 'paint', buffered: true });
  } catch {
    // Ignore unsupported paint observer
  }

  try {
    const lcpObs = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) {
        metrics.vitals.lcpMs = Number(last.startTime.toFixed(1));
      }
    });
    lcpObs.observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {
    // Ignore unsupported LCP observer
  }

  try {
    const clsObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) {
          metrics.vitals.cls = Number((metrics.vitals.cls + (entry.value || 0)).toFixed(4));
        }
      }
    });
    clsObs.observe({ type: 'layout-shift', buffered: true });
  } catch {
    // Ignore unsupported CLS observer
  }

  try {
    const inpObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.interactionId) {
          const d = Number(entry.duration || 0);
          if (metrics.vitals.inpMs === null || d > metrics.vitals.inpMs) {
            metrics.vitals.inpMs = Number(d.toFixed(1));
          }
        }
      }
    });
    inpObs.observe({ type: 'event', buffered: true, durationThreshold: 16 });
  } catch {
    // Ignore unsupported event timing observer
  }

  window.__QMS_PERF__ = getPerfSnapshot;
}
