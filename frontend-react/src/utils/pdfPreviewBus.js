const listeners = new Set();

export function subscribePdfPreview(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Route generated jsPDF reports into the interactive PDF preview modal when mounted,
 * or fall back to direct browser download when headless/unsubscribed.
 */
export function deliverPdfReport(doc, filename, title = 'PDF Report Preview', options = {}) {
  if (!doc || !filename) return;
  if (
    options?.directDownload ||
    listeners.size === 0 ||
    typeof window === 'undefined' ||
    typeof URL?.createObjectURL !== 'function'
  ) {
    doc.save(filename);
    return;
  }

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  const pageCount =
    typeof doc.getNumberOfPages === 'function' ? doc.getNumberOfPages() : 1;

  const payload = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: title || filename,
    filename,
    blobUrl,
    pageCount,
    sizeBytes: blob?.size || 0,
    download: () => doc.save(filename),
    cleanup: () => {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // Ignore URL cleanup errors
      }
    },
  };

  listeners.forEach((listener) => {
    try {
      listener(payload);
    } catch {
      // Ignore subscriber errors
    }
  });
}
