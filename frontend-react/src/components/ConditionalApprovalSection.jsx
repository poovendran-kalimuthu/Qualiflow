import { CheckCircle2, FileWarning, ClipboardCheck, XCircle } from 'lucide-react';
import { getConditionalApprovalSummary } from '../utils/conditionalApprovalHelpers.js';

export default function ConditionalApprovalSection({
  iirReport,
  ncr,
  context = 'iir', // 'iir' | 'ncr'
  onOpenLinkedDoc,
  compact = false,
}) {
  const summary = getConditionalApprovalSummary({ iirReport, ncr });
  if (!summary.hasPostNcrDecision) return null;

  const headingTitle =
    summary.hasConditionalApproval && summary.hasDrnIssued
      ? 'QC Manager Conditional Approval & DRN Rejection'
      : summary.hasConditionalApproval
        ? 'QC Manager Conditional Approval'
        : summary.hasDrnIssued
          ? 'QC Manager Rejection — Moved to DRN'
          : summary.isDeviationClosed
            ? 'QC Manager Deviation Approval'
            : 'QC Manager Post-NCR Disposition';

  const onlyDrnNoCond = summary.hasDrnIssued && !summary.hasConditionalApproval;

  return (
    <div
      className={`iir-conditional-panel ${onlyDrnNoCond ? 'is-drn-only' : ''} ${
        compact ? 'is-compact' : ''
      }`.trim()}
      aria-label={headingTitle}
    >
      <div className="iir-cond-head">
        <div className="iir-manager-review-head">
          {onlyDrnNoCond ? (
            <XCircle size={16} strokeWidth={2} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={16} strokeWidth={2} aria-hidden="true" />
          )}
          <h3>{headingTitle}</h3>
          {summary.conditionallyApprovedQty > 0 && (
            <span className="iir-balance-pill is-valid">
              +{summary.conditionallyApprovedQty} pcs Conditionally Approved
            </span>
          )}
          {summary.hasDrnIssued && (
            <span className="iir-balance-pill is-fail">
              {summary.rejectedToDrnQty > 0
                ? `${summary.rejectedToDrnQty} pcs Rejected → ${summary.drnNumber || 'DRN'}`
                : summary.drnNumber || 'Moved to DRN'}
            </span>
          )}
          {summary.isDeviationClosed && (
            <span className="iir-balance-pill is-valid">
              Accepted with Deviation{summary.deviationRef ? ` (${summary.deviationRef})` : ''}
            </span>
          )}
          {summary.isMovedToIir && !summary.hasDrnIssued && (
            <span className="iir-balance-pill is-valid">Moved to IIR (Accepted)</span>
          )}
          {context === 'iir' && summary.ncrNumber && (
            <span className="tm-ncr-badge">{summary.ncrNumber}</span>
          )}
          {context === 'ncr' && iirReport?.iirNumber && (
            <span className="tm-iir-badge">{iirReport.iirNumber}</span>
          )}
        </div>

        {onOpenLinkedDoc && (
          <button
            type="button"
            className="btn btn-ghost tm-btn-icon"
            style={{ height: '32px' }}
            onClick={onOpenLinkedDoc}
          >
            {context === 'iir' ? (
              <>
                <FileWarning size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>Open Linked NCR</span>
              </>
            ) : (
              <>
                <ClipboardCheck size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>Open Linked IIR</span>
              </>
            )}
          </button>
        )}
      </div>

      <div className="iir-cond-metrics">
        <div className="iir-cond-stat">
          <span>Inspector Accepted</span>
          <strong>{summary.inspectorAcceptedQty}</strong>
        </div>
        <div className="iir-cond-stat">
          <span>Inspector Rejected</span>
          <strong>{summary.inspectorRejectedQty}</strong>
        </div>
        {summary.conditionallyApprovedQty > 0 && (
          <div className="iir-cond-stat is-cond">
            <span>Conditionally Approved</span>
            <strong>+{summary.conditionallyApprovedQty}</strong>
          </div>
        )}
        {summary.hasDrnIssued && (
          <div className="iir-cond-stat is-fail">
            <span>Rejected ({summary.drnNumber || 'DRN'})</span>
            <strong>{summary.rejectedToDrnQty}</strong>
          </div>
        )}
        {summary.isDeviationClosed && summary.deviationAcceptedQty > 0 && (
          <div className="iir-cond-stat is-cond">
            <span>Accepted w/ Deviation</span>
            <strong>+{summary.deviationAcceptedQty}</strong>
          </div>
        )}
        {summary.isMovedToIir && summary.movedToIirQty > 0 && (
          <div className="iir-cond-stat is-cond">
            <span>Moved to IIR</span>
            <strong>+{summary.movedToIirQty}</strong>
          </div>
        )}
        <div className="iir-cond-stat is-final-pass">
          <span>Updated Accepted ({context === 'iir' ? 'IIR' : 'IIR & NCR'})</span>
          <strong>{summary.finalAcceptedQty}</strong>
        </div>
        <div
          className={`iir-cond-stat ${
            summary.remainingRejectedQty > 0 ? 'is-fail' : ''
          }`.trim()}
        >
          <span>Remaining Rejected</span>
          <strong>{summary.remainingRejectedQty}</strong>
        </div>
      </div>

      {summary.events.length > 0 && (
        <div className="iir-cond-log">
          {summary.events.map((entry, idx) => (
            <div key={idx} className="iir-cond-log-row">
              <span
                className={`iir-cond-qty-chip ${
                  entry.tone === 'fail' ? 'is-fail' : entry.tone === 'info' ? 'is-info' : ''
                }`.trim()}
              >
                {entry.type === 'move_to_drn'
                  ? `${entry.qty} pcs → DRN`
                  : entry.type === 'accept_with_deviation'
                    ? `+${entry.qty} pcs Deviation`
                    : entry.type === 'approve_to_iir'
                      ? `+${entry.qty} pcs IIR`
                      : `+${entry.qty} pcs`}
              </span>
              <div className="iir-cond-log-body">
                <div className="iir-cond-log-meta">
                  <strong>{entry.actorName || 'QC Manager'}</strong>
                  {entry.label && entry.type !== 'conditional_approve' && (
                    <span className="iir-cond-ncr-ref">· {entry.label}</span>
                  )}
                  {entry.docNumber && entry.type === 'move_to_drn' && (
                    <span className="tm-drn-badge" style={{ fontSize: 11, padding: '1px 7px' }}>
                      {entry.docNumber}
                    </span>
                  )}
                  {entry.ncrNumber && context === 'iir' && (
                    <span className="iir-cond-ncr-ref">via {entry.ncrNumber}</span>
                  )}
                  {entry.actedAt && (
                    <span className="iir-cond-time">
                      {new Date(entry.actedAt).toLocaleString()}
                    </span>
                  )}
                </div>
                {entry.notes && <p className="iir-cond-note">{entry.notes}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
