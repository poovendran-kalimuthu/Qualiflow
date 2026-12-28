import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  FileDown,
  RotateCcw,
  X,
} from 'lucide-react';
import { getTaskAssigneesLabel } from '../utils/taskAccess.js';
import {
  formatTimelineDate,
  getTaskOverview,
  getTaskTimeline,
} from '../utils/taskTimeline.js';
import { getTaskReleaseMeta, normalizeGrnNumber } from '../utils/releaseLabelHelpers.js';

const TONE_PILL_CLASS = {
  todo: 'kb-count-todo',
  progress: 'kb-count-progress',
  review: 'kb-count-review',
  warn: 'kb-count-review',
  complete: 'kb-count-complete',
};

const TONE_DOT_CLASS = {
  todo: 'kb-dot-todo',
  progress: 'kb-dot-progress',
  review: 'kb-dot-review',
  warn: 'kb-dot-review',
  complete: 'kb-dot-complete',
};

export function TaskOverviewTimelineSection({ task, linkedNcr = null }) {
  if (!task) return null;

  const overview = getTaskOverview(task, linkedNcr);
  const timeline = getTaskTimeline(task, linkedNcr);
  const d = task.details || {};
  const releaseMeta = getTaskReleaseMeta(task);
  const grnRef = releaseMeta.refNumber || linkedNcr?.grnNumber || '—';
  const vendorRef = linkedNcr?.vendorName || d.vendorName || d.supplierName || '—';
  const assigneesLabel = getTaskAssigneesLabel(task);
  const dueLabel = task.dueDate ? String(task.dueDate).slice(0, 10) : '—';

  return (
    <div className="task-ot-wrap">
      <section className={`task-overview-card is-${overview.tone}`} aria-label="Task Overview">
        <div className="task-overview-head">
          <div>
            <span className="task-overview-kicker">Current Status Overview</span>
            <div className="task-overview-status-row">
              <span className={`kb-status-pill ${TONE_PILL_CLASS[overview.tone] || 'kb-count-todo'}`}>
                <span className={`kb-col-dot ${TONE_DOT_CLASS[overview.tone] || 'kb-dot-todo'}`} />
                <span>{overview.label}</span>
              </span>
              <span className="task-overview-owner">
                Next / Owner: <strong>{overview.nextOwner}</strong>
              </span>
            </div>
          </div>
          <span className={`kb-priority-pill ${overview.grnClosed ? 'kb-tag-low' : 'kb-tag-medium'}`}>
            {task.iirNumber || task.iirReport
              ? overview.grnClosed
                ? releaseMeta.closedLabel
                : releaseMeta.openLabel
              : task.priority}
          </span>
        </div>

        <p className="task-overview-summary">{overview.summary}</p>

        <div className="task-overview-grid">
          <div className="task-overview-cell">
            <span>Category</span>
            <strong>{task.subCategory ? `${task.category} · ${task.subCategory}` : task.category}</strong>
          </div>
          <div className="task-overview-cell">
            <span>Assigned To</span>
            <strong>{assigneesLabel}</strong>
          </div>
          <div className="task-overview-cell">
            <span>Created By</span>
            <strong>
              {task.assignedByName || task.createdBy || '—'}
              {task.createdByRole ? ` (${task.createdByRole})` : ''}
            </strong>
          </div>
          <div className="task-overview-cell">
            <span>Vendor / {releaseMeta.docType}</span>
            <strong>
              {vendorRef} · {grnRef}
            </strong>
          </div>
          <div className="task-overview-cell">
            <span>Quantities</span>
            <strong>
              {overview.receivedQty > 0
                ? `${overview.acceptedQty} acc · ${overview.rejectedQty} rej / ${overview.receivedQty} pcs`
                : 'No lot qty'}
            </strong>
          </div>
          <div className="task-overview-cell">
            <span>Due / Updated</span>
            <strong>
              {dueLabel !== '—' ? `Due ${dueLabel}` : formatTimelineDate(task.updatedAt || task.createdAt) || '—'}
            </strong>
          </div>
        </div>
      </section>

      <section className="task-timeline-card" aria-label="Task Timeline">
        <div className="task-timeline-head">
          <Clock size={15} strokeWidth={1.9} aria-hidden="true" />
          <h3>Task Activity Timeline</h3>
          <span className="iir-count-tag">{timeline.length}</span>
        </div>

        <ol className="task-timeline-list">
          {timeline.map((step, index) => (
            <li key={step.id || index} className={`task-timeline-item is-${step.state}`}>
              <span className="task-timeline-marker" aria-hidden="true">
                {step.state === 'done' ? (
                  <CheckCircle2 size={14} strokeWidth={2.2} />
                ) : step.state === 'warn' ? (
                  <AlertTriangle size={14} strokeWidth={2.2} />
                ) : (
                  <Clock size={14} strokeWidth={2} />
                )}
              </span>

              <div className="task-timeline-content">
                <div className="task-timeline-row">
                  <strong>{step.title}</strong>
                  <span className="task-timeline-time">
                    {step.timestamp
                      ? formatTimelineDate(step.timestamp)
                      : step.state === 'current'
                        ? 'Current Stage'
                        : 'Pending'}
                  </span>
                </div>
                <p className="task-timeline-detail">{step.detail}</p>
                {step.actor && <span className="task-timeline-actor">{step.actor}</span>}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

export function TaskTimelineModal({
  task,
  linkedNcr = null,
  verifyMode = '',
  approvalNotes = '',
  orderNumber = '',
  busy = false,
  canReturn = false,
  approveLabel = 'Approve',
  returnLabel = 'Return',
  onChangeApprovalNotes,
  onChangeOrderNumber,
  onApprove,
  onReturn,
  onDownloadPdf,
  onClose,
  onOpenIir,
}) {
  useEffect(() => {
    if (!task) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [task, busy, onClose]);

  if (!task) return null;

  const isVerifyModal = verifyMode === 'task' || verifyMode === 'grn';
  const releaseMeta = getTaskReleaseMeta(task);

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${isVerifyModal ? 'Verify and approve' : 'Overview and timeline for'} ${task.taskCode}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose?.();
      }}
    >
      <div className="modal-card tm-modal-card">
        <div className="modal-header">
          <div>
            <div className="ncr-card-refs" style={{ marginBottom: 8 }}>
              <span className="kb-code-pill">{task.taskCode}</span>
              {task.iirNumber && <span className="tm-iir-badge">{task.iirNumber}</span>}
              {(linkedNcr?.ncrNumber || task.iirReport?.ncrNumber) && (
                <span className="tm-ncr-badge">
                  {linkedNcr?.ncrNumber || task.iirReport?.ncrNumber}
                </span>
              )}
              {(linkedNcr?.drnNumber || task.iirReport?.drnNumber) && (
                <span className="tm-drn-badge">
                  {linkedNcr?.drnNumber || task.iirReport?.drnNumber}
                </span>
              )}
            </div>
            <h3>
              {verifyMode === 'grn'
                ? `${releaseMeta.modalTitlePrefix} · ${task.title}`
                : verifyMode === 'task'
                  ? `Verify & Approve Task · ${task.title}`
                  : task.title}
            </h3>
          </div>
          <button
            type="button"
            className="modal-close-icon-btn"
            aria-label="Close modal"
            disabled={busy}
            onClick={onClose}
          >
            <X size={16} strokeWidth={2} />
          </button>
        </div>

        <div className="ncr-modal-body">
          <TaskOverviewTimelineSection task={task} linkedNcr={linkedNcr} />

          {verifyMode === 'grn' && !releaseMeta.refNumber && (
            <div className="auth-field" style={{ marginTop: 14 }}>
              <label htmlFor="verify-modal-order-ref">
                {releaseMeta.isOrderBased
                  ? `${releaseMeta.refLabel} / Work Order No * (Mandatory to Close)`
                  : `${releaseMeta.refLabel} Number * (Mandatory to Close)`}
              </label>
              <input
                id="verify-modal-order-ref"
                type="text"
                autoComplete="off"
                placeholder={
                  releaseMeta.isOrderBased
                    ? 'Enter Production Order / Work Order No (e.g. PO-2026-308)'
                    : 'Enter GRN Number (e.g. GRN-000472)'
                }
                value={orderNumber}
                disabled={busy}
                onChange={(e) =>
                  onChangeOrderNumber?.(
                    releaseMeta.isOrderBased ? e.target.value : normalizeGrnNumber(e.target.value)
                  )
                }
              />
            </div>
          )}

          {isVerifyModal && (
            <div className="auth-field" style={{ marginTop: 14 }}>
              <label htmlFor="verify-modal-approval-notes">
                {verifyMode === 'grn' ? releaseMeta.notesLabel : 'Approval Comment (Optional)'}
              </label>
              <input
                id="verify-modal-approval-notes"
                type="text"
                autoComplete="off"
                placeholder={
                  verifyMode === 'grn'
                    ? releaseMeta.notesPlaceholder
                    : 'Optional verification / approval comment...'
                }
                value={approvalNotes}
                disabled={busy}
                onChange={(e) => onChangeApprovalNotes?.(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="ncr-modal-footer">
          <div className="iir-banner-actions">
            {onDownloadPdf && (task.iirNumber || task.iirReport) && (
              <button
                type="button"
                className="btn btn-ghost tm-btn-icon"
                disabled={busy}
                onClick={() => onDownloadPdf(task)}
              >
                <FileDown size={14} strokeWidth={1.85} aria-hidden="true" />
                <span>Download PDF</span>
              </button>
            )}
            {onOpenIir && (
              <button
                type="button"
                className={`btn ${isVerifyModal ? 'btn-ghost' : 'btn-primary'} tm-btn-icon`}
                disabled={busy}
                onClick={() => {
                  onClose?.();
                  onOpenIir(task);
                }}
              >
                {task.status === 'Complete' ? (
                  <FileCheck2 size={14} strokeWidth={1.85} aria-hidden="true" />
                ) : (
                  <ClipboardCheck size={14} strokeWidth={1.85} aria-hidden="true" />
                )}
                <span>
                  {task.iirNumber
                    ? `Open Task / ${
                        task.category === 'Device Inspection'
                          ? 'FIR'
                          : task.category === 'Vendor-line Inspection'
                            ? 'VIR'
                            : 'IIR'
                      }`
                    : 'Open Task Workspace'}
                </span>
              </button>
            )}
          </div>
          <div className="iir-banner-actions">
            {isVerifyModal && canReturn && onReturn && (
              <button
                type="button"
                className="btn btn-ghost tm-btn-icon"
                disabled={busy}
                onClick={() => onReturn(task)}
              >
                <RotateCcw size={14} strokeWidth={1.85} aria-hidden="true" />
                <span>{busy ? 'Returning...' : returnLabel}</span>
              </button>
            )}
            {isVerifyModal && onApprove && (
              <button
                type="button"
                className="btn btn-primary tm-btn-icon"
                disabled={busy}
                onClick={() => onApprove(task)}
              >
                <CheckCircle2 size={14} strokeWidth={1.9} aria-hidden="true" />
                <span>{busy ? 'Approving...' : approveLabel}</span>
              </button>
            )}
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
