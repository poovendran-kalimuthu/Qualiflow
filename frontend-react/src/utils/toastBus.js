const listeners = new Set();
let lastEmittedKey = '';
let lastEmittedAt = 0;

export function subscribeToast(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyToast({ type = 'error', title = 'Notice', message = '', duration } = {}) {
  const dedupeKey = `${type}|${String(message || title || '').trim()}`;
  const now = Date.now();
  if (dedupeKey && dedupeKey === lastEmittedKey && now - lastEmittedAt < 450) {
    return;
  }
  lastEmittedKey = dedupeKey;
  lastEmittedAt = now;
  const resolvedDuration = duration ?? (type === 'error' ? 5000 : 4000);
  listeners.forEach((listener) => {
    try {
      listener({ type, title, message, duration: resolvedDuration });
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function notifyError(message, title = 'Check required fields') {
  if (!message) return;
  notifyToast({ type: 'error', title, message, duration: 5000 });
}

export function reportAlert(setter, message, title = 'Check required fields') {
  if (typeof setter === 'function') {
    setter(message);
  }
  if (message) {
    notifyError(message, title);
  }
}
