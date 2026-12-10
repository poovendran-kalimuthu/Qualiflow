let activeHandler = null;

export function registerConfirmHandler(handler) {
  activeHandler = handler;
  return () => {
    if (activeHandler === handler) {
      activeHandler = null;
    }
  };
}

/**
 * Opens the global styled confirmation dialog and resolves to true (confirmed) or false (cancelled).
 */
export function confirmAction({
  title = 'Confirm Action',
  message = 'Are you sure you want to continue?',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary', // 'primary' | 'danger' | 'warn'
} = {}) {
  if (typeof activeHandler === 'function') {
    return activeHandler({ title, message, confirmLabel, cancelLabel, tone });
  }
  if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
    return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  }
  return Promise.resolve(true);
}
