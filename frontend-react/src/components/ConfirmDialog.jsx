import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import { registerConfirmHandler } from '../utils/confirmBus.js';

export default function ConfirmDialog() {
  const [request, setRequest] = useState(null);
  const resolverRef = useRef(null);
  const acceptBtnRef = useRef(null);

  useEffect(() => {
    return registerConfirmHandler((opts) => {
      return new Promise((resolve) => {
        if (resolverRef.current) {
          resolverRef.current(false);
        }
        resolverRef.current = resolve;
        setRequest(opts);
      });
    });
  }, []);

  useEffect(() => {
    if (!request) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeWith(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const t = window.setTimeout(() => {
      acceptBtnRef.current?.focus?.();
    }, 30);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(t);
    };
  }, [request]);

  function closeWith(result) {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setRequest(null);
    if (typeof resolve === 'function') {
      resolve(Boolean(result));
    }
  }

  if (!request || typeof document === 'undefined') return null;

  const isDanger = request.tone === 'danger';
  const isWarn = request.tone === 'warn';
  const Icon = isDanger ? ShieldAlert : isWarn ? AlertTriangle : CheckCircle2;

  return createPortal(
    <div
      id="qms-confirm-backdrop"
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qms-confirm-title"
      style={{ zIndex: 1300 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeWith(false);
      }}
    >
      <div className="modal-card" style={{ maxWidth: 440, padding: '22px 24px' }}>
        <div className="modal-header" style={{ marginBottom: 10 }}>
          <div className="modal-title-with-icon">
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 34,
                height: 34,
                borderRadius: 10,
                background: isDanger ? '#fee2e2' : isWarn ? '#fef3c7' : '#e0e7ff',
                color: isDanger ? '#b91c1c' : isWarn ? '#b45309' : '#3730a3',
                flexShrink: 0,
              }}
            >
              <Icon size={17} strokeWidth={2} aria-hidden="true" />
            </span>
            <h3 id="qms-confirm-title">{request.title}</h3>
          </div>
          <button
            type="button"
            className="modal-close-icon-btn"
            aria-label="Close confirmation"
            onClick={() => closeWith(false)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <p
          style={{
            margin: '0 0 18px 0',
            fontSize: '0.9rem',
            lineHeight: 1.5,
            color: 'var(--text-secondary)',
          }}
        >
          {request.message}
        </p>

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            paddingTop: 12,
            borderTop: '1px solid var(--border-soft)',
          }}
        >
          <button
            id="qms-confirm-cancel-btn"
            type="button"
            className="btn btn-ghost"
            onClick={() => closeWith(false)}
          >
            {request.cancelLabel || 'Cancel'}
          </button>
          <button
            id="qms-confirm-accept-btn"
            ref={acceptBtnRef}
            type="button"
            className={`btn ${isDanger ? 'btn-danger-solid' : 'btn-primary'}`}
            onClick={() => closeWith(true)}
          >
            {request.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
