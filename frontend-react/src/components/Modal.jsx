import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useScrollLock } from '../hooks/useScrollLock.js';

export default function Modal({
  open = true,
  label,
  cardClassName = '',
  cardStyle,
  onClose,
  children,
}) {
  useScrollLock(open);

  useEffect(() => {
    if (!open || !onClose) return undefined;
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && onClose) {
          onClose();
        }
      }}
    >
      <div className={`modal-card ${cardClassName}`.trim()} style={cardStyle}>
        {children}
      </div>
    </div>,
    document.body
  );
}
