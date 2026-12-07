import { CheckCircle2, FileWarning, ClipboardCheck } from 'lucide-react';
import { getConditionalApprovalSummary } from '../utils/conditionalApprovalHelpers.js';

export default function ConditionalApprovalSection({
  iirReport,
  ncr,
  context = 'iir', // 'iir' | 'ncr'
  onOpenLinkedDoc,
  compact = false,
}) {
  const summary = getConditionalApprovalSummary({ iirReport, ncr });
  if (!summary.hasConditionalApproval) return null;

  return (
    <div
      className={`iir-conditional-panel ${compact ? 'is-compact' : ''}`.trim()}
      aria-label="QC Manager Conditional Approval"
    >
      <div className="iir-cond-head">
        <div className="iir-manager-review-head">
          <CheckCircle2 size={16} strokeWidth={2} aria-hidden="true" />
          <h3>QC Manager Conditional Approval</h3>
          <span className="iir-balance-pill is-valid">
            +{summary.conditionallyApprovedQty} pcs Conditionally Approved
          </span>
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
        <div className="iir-cond-stat is-cond">
          <span>Conditionally Approved</span>
          <strong>+{summary.conditionallyApprovedQty}</strong>
        </div>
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

      {summary.approvals.length > 0 && (
        <div className="iir-cond-log">
          {summary.approvals.map((entry, idx) => (
            <div key={idx} className="iir-cond-log-row">
              <span className="iir-cond-qty-chip">+{entry.qty} pcs</span>
              <div className="iir-cond-log-body">
                <div className="iir-cond-log-meta">
                  <strong>{entry.approvedByName || 'QC Manager'}</strong>
                  {entry.ncrNumber && context === 'iir' && (
                    <span className="iir-cond-ncr-ref">via {entry.ncrNumber}</span>
                  )}
                  {entry.approvedAt && (
                    <span className="iir-cond-time">
                      {new Date(entry.approvedAt).toLocaleString()}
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
