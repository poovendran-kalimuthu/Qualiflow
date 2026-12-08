import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Lock,
  Megaphone,
  ShieldAlert,
} from 'lucide-react';
import { useScrollLock } from '../hooks/useScrollLock.js';

function fmtDateTime(val) {
  if (!val) return '';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val).slice(0, 16);
  return dt.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getPriorityMeta(priority = 'Important') {
  if (priority === 'Critical') {
    return { cls: 'is-critical', Icon: ShieldAlert };
  }
  if (priority === 'Important') {
    return { cls: 'is-important', Icon: AlertTriangle };
  }
  return { cls: 'is-info', Icon: Info };
}

/**
 * Mandatory blocking Announcement overlay modal.
 * Locks all underlying QMS screens until every targeted active announcement is acknowledged.
 */
export default function AnnouncementBlockingModal({
  announcements = [],
  onAcknowledge,
}) {
  const [busyId, setBusyId] = useState('');
  const [ackError, setAckError] = useState('');

  const hasPending = announcements.length > 0;
  useScrollLock(hasPending);

  useEffect(() => {
    if (!hasPending) return undefined;
    function preventDismissShortcuts(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    window.addEventListener('keydown', preventDismissShortcuts, { capture: true });
    return () => window.removeEventListener('keydown', preventDismissShortcuts, { capture: true });
  }, [hasPending]);

  if (!hasPending) return null;

  const activeItem = announcements[0];
  const { cls, Icon } = getPriorityMeta(activeItem.priority);
  const totalPending = announcements.length;
  const targets =
    Array.isArray(activeItem.targetRoles) && activeItem.targetRoles.length > 0
      ? activeItem.targetRoles.join(', ')
      : 'All';

  async function handleConfirmAck() {
    if (!activeItem?._id || busyId) return;
    setAckError('');
    setBusyId(activeItem._id);
    try {
      await onAcknowledge(activeItem._id);
    } catch (err) {
      setAckError(err?.message || 'Unable to save acknowledgement. Please retry.');
    } finally {
      setBusyId('');
    }
  }

  return (
    <div
      className="ann-lock-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="ann-lock-title"
      aria-describedby="ann-lock-body"
    >
      <div className="ann-lock-card">
        <div className="ann-lock-top-strip">
          <span className="ann-lock-shield">
            <Lock size={13} strokeWidth={2.2} aria-hidden="true" />
            <span>Mandatory QMS Announcement · Action Required</span>
          </span>
          <span className="ann-lock-queue-pill">
            1 of {totalPending} pending
          </span>
        </div>

        <div className="ann-lock-header">
          <div className="ann-lock-badges">
            <span className="tm-iir-badge">{activeItem.announcementNumber}</span>
            <span className={`ann-prio-pill ${cls}`}>
              <Icon size={12} strokeWidth={2.2} aria-hidden="true" />
              <span>{activeItem.priority || 'Important'}</span>
            </span>
            <span className="ann-cat-pill">{activeItem.category || 'General Notice'}</span>
          </div>

          <h2 id="ann-lock-title" className="ann-lock-title">
            <Megaphone size={20} strokeWidth={2} className="ann-lock-hero-icon" aria-hidden="true" />
            <span>{activeItem.title}</span>
          </h2>

          <div className="ann-lock-meta">
            Broadcast by <strong>{activeItem.createdByName || activeItem.createdByEmail}</strong>{' '}
            ({activeItem.createdByRole || 'QC Management'}) · {fmtDateTime(activeItem.createdAt)} ·
            Audience: <strong>{targets === 'All' ? 'All QMS Team' : targets}</strong>
          </div>
        </div>

        <div id="ann-lock-body" className="ann-lock-message-box">
          {activeItem.message}
        </div>

        {ackError && (
          <div className="alert" role="alert" style={{ margin: '0 24px 12px' }}>
            {ackError}
          </div>
        )}

        <div className="ann-lock-footer">
          <div className="ann-lock-note">
            Acknowledge this notice to unlock workspace navigation. Once acknowledged, this banner
            will only remain visible inside the Announcements module.
          </div>
          <button
            type="button"
            className="btn btn-primary ann-ack-cta"
            disabled={Boolean(busyId)}
            onClick={handleConfirmAck}
          >
            <CheckCircle2 size={16} strokeWidth={2.1} aria-hidden="true" />
            <span>
              {busyId === activeItem._id
                ? 'Acknowledging...'
                : totalPending > 1
                  ? 'Acknowledge & Next'
                  : 'Acknowledge & Continue'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
