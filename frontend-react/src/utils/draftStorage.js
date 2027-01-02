const DRAFT_PREFIX = 'qms_autosave_v1:';

export function buildDraftKey(scope, id = '') {
  const cleanScope = String(scope || '').trim();
  const cleanId = String(id || '').trim();
  return `${DRAFT_PREFIX}${cleanScope}${cleanId ? `:${cleanId}` : ''}`;
}

export function readDraft(key) {
  if (!key || typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !('data' in parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeDraft(key, data) {
  if (!key || typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({
        savedAt: Date.now(),
        data,
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(key) {
  if (!key || typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage access errors
  }
}

export function clearAllDrafts() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const keysToDelete = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(DRAFT_PREFIX)) {
        keysToDelete.push(k);
      }
    }
    keysToDelete.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore storage access errors
  }
}
