const cacheStore = new Map();

const cacheStats = {
  hits: 0,
  misses: 0,
};

export function getCachedValue(key) {
  const entry = cacheStore.get(key);
  if (!entry) {
    cacheStats.misses += 1;
    return undefined;
  }
  if (entry.expiresAt > 0 && Date.now() > entry.expiresAt) {
    cacheStore.delete(key);
    cacheStats.misses += 1;
    return undefined;
  }
  cacheStats.hits += 1;
  return entry.value;
}

export function setCachedValue(key, value, ttlMs = 30000) {
  cacheStore.set(key, {
    value,
    expiresAt: ttlMs > 0 ? Date.now() + ttlMs : 0,
  });
  return value;
}

export function invalidateCachePrefix(prefix = '') {
  if (!prefix) {
    cacheStore.clear();
    return;
  }
  for (const key of cacheStore.keys()) {
    if (key.startsWith(prefix)) {
      cacheStore.delete(key);
    }
  }
}

export function getCacheStats() {
  const total = cacheStats.hits + cacheStats.misses;
  return {
    hits: cacheStats.hits,
    misses: cacheStats.misses,
    hitRate: total > 0 ? Number(((cacheStats.hits / total) * 100).toFixed(1)) : 0,
    keys: cacheStore.size,
  };
}
