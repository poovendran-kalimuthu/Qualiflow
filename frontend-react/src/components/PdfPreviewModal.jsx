import { useCallback, useEffect, useState } from 'react';
import { Download, ExternalLink, FileText, X } from 'lucide-react';
import { subscribePdfPreview } from '../utils/pdfPreviewBus.js';
import Modal from './Modal.jsx';

function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (n <= 0) return '';
  if (n < 1024) return `${n} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export default function PdfPreviewModal() {
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    return subscribePdfPreview((nextPreview) => {
      setPreview((prev) => {
        prev?.cleanup?.();
        return nextPreview;
      });
    });
  }, []);

  useEffect(() => {
    return () => {
      preview?.cleanup?.();
    };
  }, [preview]);

  const handleClose = useCallback(() => {
    setPreview((prev) => {
      prev?.cleanup?.();
      return null;
    });
  }, []);

  const handleDownload = useCallback(() => {
    if (!preview) return;
    preview.download?.();
  }, [preview]);

  const sizeLabel = formatFileSize(preview?.sizeBytes);

  return (
    <Modal
      open={Boolean(preview)}
      label={preview?.title || 'PDF Report Preview'}
      cardClassName="pdf-preview-modal-card"
      onClose={handleClose}
    >
      {preview && (
        <div className="pdf-preview-shell">
          <div className="pdf-preview-header">
            <div className="pdf-preview-title-wrap">
              <span className="pdf-preview-icon">
                <FileText size={18} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <div className="pdf-preview-headings">
                <h3>{preview.title}</h3>
                <div className="pdf-preview-meta">
                  <span className="pdf-preview-pill">{preview.filename}</span>
                  <span className="pdf-preview-pill is-subtle">
                    {preview.pageCount} {preview.pageCount === 1 ? 'Page' : 'Pages'}
                  </span>
                  {sizeLabel && (
                    <span className="pdf-preview-pill is-subtle">{sizeLabel}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="pdf-preview-toolbar">
              <button
                type="button"
                className="btn btn-ghost pdf-preview-btn"
                onClick={() =>
                  window.open(preview.blobUrl, '_blank', 'noopener,noreferrer')
                }
              >
                <ExternalLink size={14} aria-hidden="true" />
                <span>Open Tab</span>
              </button>
              <button
                type="button"
                className="btn btn-primary pdf-preview-btn"
                onClick={handleDownload}
              >
                <Download size={14} aria-hidden="true" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                className="modal-close-icon-btn"
                onClick={handleClose}
                aria-label="Close PDF preview"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="pdf-preview-body">
            <iframe
              key={preview.id}
              src={`${preview.blobUrl}#view=FitH`}
              title={preview.title}
              className="pdf-preview-iframe"
            />
          </div>

          <div className="pdf-preview-footer">
            <span>
              Review all report pages above before saving to disk.
            </span>
            <div className="pdf-preview-footer-actions">
              <button
                type="button"
                className="btn btn-ghost pdf-preview-btn"
                onClick={handleClose}
              >
                Close
              </button>
              <button
                type="button"
                className="btn btn-primary pdf-preview-btn"
                onClick={handleDownload}
              >
                <Download size={14} aria-hidden="true" />
                <span>Download PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
