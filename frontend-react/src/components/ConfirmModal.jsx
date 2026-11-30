import { AlertTriangle, X } from 'lucide-react';
import Modal from './Modal.jsx';

export default function ConfirmModal({
  title,
  message,
  confirmLabel = 'Confirm',
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
}) {
  return (
    <Modal
      label={title}
      cardStyle={{ maxWidth: '420px' }}
      onClose={busy ? undefined : onCancel}
    >
      <div className="modal-header">
        <div className="modal-title-with-icon">
          <span className="tm-mono-icon-box is-sm" aria-hidden="true">
            <AlertTriangle size={16} strokeWidth={1.75} />
          </span>
          <h3>{title}</h3>
        </div>
        <button
          type="button"
          className="modal-close-icon-btn"
          onClick={onCancel}
          disabled={busy}
          aria-label="Close confirmation"
        >
          <X size={16} strokeWidth={1.75} />
        </button>
      </div>
      <p style={{ margin: '0 0 20px', fontSize: '0.9rem', color: 'var(--text-muted)' }}>
        {message}
      </p>
      <div className="modal-actions-full" style={{ marginTop: 0 }}>
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className={danger ? 'btn btn-danger-solid' : 'btn btn-primary'}
          onClick={onConfirm}
          disabled={busy}
        >
          {busy ? 'Processing...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
