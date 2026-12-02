import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  FileDown,
  FileWarning,
  MoreHorizontal,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';

const CATEGORY_DISPLAY_LABELS = {
  'Inward Inspection': 'Inward Inspection',
  'Device Inspection': 'Device Inspection',
  'Vendor-line Inspection': 'Vendor - line QC',
};

const CATEGORY_PILL_CLASS = {
  'Inward Inspection': 'tm-cat-inward',
  'Device Inspection': 'tm-cat-device',
  'Vendor-line Inspection': 'tm-cat-vendor',
};

const CATEGORY_TONE = {
  'Inward Inspection': 'cyan',
  'Device Inspection': 'indigo',
  'Vendor-line Inspection': 'amber',
};

function getInitials(name = 'Q') {
  return String(name || 'Q')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function getStatusMeta(record, mode) {
  if (mode === 'drn' || record.status === 'DRN Issued') {
    return {
      label: 'DRN Issued',
      countClass: 'kb-count-todo',
      dotClass: 'kb-dot-todo',
      stageClass: 'stage-complete',
      progress: 4,
    };
  }
  if (record.grnClosed || ['Accepted with Deviation', 'Approved', 'Closed'].includes(record.status)) {
    return {
      label: record.status || 'Closed',
      countClass: 'kb-count-complete',
      dotClass: 'kb-dot-complete',
      stageClass: 'stage-complete',
      progress: 4,
    };
  }
  const hasCapa = Boolean(
    record.capa?.rootCause || record.capa?.correctiveAction || record.capa?.preventiveAction
  );
  return {
    label: record.status === 'Review' ? 'QC Review' : record.status || 'Open',
    countClass: 'kb-count-review',
    dotClass: 'kb-dot-review',
    stageClass: hasCapa ? 'stage-review' : 'stage-in-progress',
    progress: hasCapa ? 3 : 2,
  };
}

export function QualityRecordCard({
  mode = 'ncr',
  record,
  menuOpen = false,
  isManagerOrAdmin = false,
  onToggleMenu,
  onCloseMenu,
  onOpenDetail,
  onDownloadPrimaryPdf,
  onDownloadDrnPdf,
  onOpenLinkedIir,
  onSwitchRegister,
}) {
  const isDrnMode = mode === 'drn';
  const catClass = CATEGORY_PILL_CLASS[record.category] || 'tm-cat-inward';
  const catLabel = CATEGORY_DISPLAY_LABELS[record.category] || record.category || (isDrnMode ? 'DRN Note' : 'Quality NCR');
  const tone = CATEGORY_TONE[record.category] || 'cyan';
  const statusMeta = getStatusMeta(record, mode);
  const hasCapa = Boolean(
    record.capa?.rootCause || record.capa?.correctiveAction || record.capa?.preventiveAction
  );

  const cardTitle = isDrnMode
    ? (record.title || '').replace(/^NCR\s*[—-]\s*/i, 'DRN — ') || record.drnNumber
    : record.title || record.ncrNumber;

  const rejectionSummary =
    Array.isArray(record.rejections) && record.rejections.length > 0
      ? record.rejections.map((r) => `${r.qty ?? 0} pcs: ${r.reason}`).join(' | ')
      : record.remarks || (isDrnMode ? 'Material rejection note issued and GRN closed.' : 'Awaiting inspection summary.');

  const ownerName = record.reviewedByName || record.createdByName || 'QC Inspector';
  const partOrGrn =
    [record.partNumber, record.grnNumber].filter(Boolean).join(' · ') || record.partName || '-';
  const canReviewNcr = !isDrnMode && isManagerOrAdmin && !record.grnClosed;

  return (
    <article className="kb-card">
      <div className="kb-card-top">
        <div className="kb-card-tags">
          <span className={`tm-cat-pill ${catClass}`}>{catLabel}</span>
          <span
            className={`kb-priority-pill ${record.grnClosed ? 'kb-tag-low' : 'kb-tag-medium'}`}
          >
            {record.grnClosed ? 'GRN Closed' : 'Pending GRN'}
          </span>
          <span className={`kb-status-pill ${statusMeta.countClass}`}>
            <span className={`kb-col-dot ${statusMeta.dotClass}`} />
            <span>{statusMeta.label}</span>
          </span>
        </div>

        <div className="kb-menu-wrap">
          <button
            type="button"
            className="kb-dots-btn"
            aria-label={`Options for ${isDrnMode ? record.drnNumber : record.ncrNumber}`}
            onClick={() => onToggleMenu?.(record._id)}
          >
            <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>

          {menuOpen && (
            <div className="kb-card-menu" role="menu">
              <button
                type="button"
                className="kb-menu-action-item"
                onClick={() => {
                  onCloseMenu?.();
                  onOpenDetail?.(record);
                }}
              >
                <ShieldCheck size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>{canReviewNcr ? 'Review & Add CAPA' : `View ${isDrnMode ? 'DRN' : 'NCR'} Details`}</span>
              </button>

              <button
                type="button"
                className="kb-menu-action-item"
                onClick={() => {
                  onCloseMenu?.();
                  onDownloadPrimaryPdf?.(record);
                }}
              >
                <FileDown size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>{isDrnMode ? 'Download DRN (PDF)' : 'Download NCR (PDF)'}</span>
              </button>

              {!isDrnMode && record.drnNumber && onDownloadDrnPdf && (
                <button
                  type="button"
                  className="kb-menu-action-item"
                  onClick={() => {
                    onCloseMenu?.();
                    onDownloadDrnPdf(record);
                  }}
                >
                  <FileDown size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Download DRN (PDF)</span>
                </button>
              )}

              {onSwitchRegister && (isDrnMode || record.drnNumber) && (
                <button
                  type="button"
                  className="kb-menu-action-item"
                  onClick={() => {
                    onCloseMenu?.();
                    onSwitchRegister();
                  }}
                >
                  <FileWarning size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>{isDrnMode ? 'View in NCR Register' : 'View in DRN Register'}</span>
                </button>
              )}

              {record.taskId && onOpenLinkedIir && (
                <button
                  type="button"
                  className="kb-menu-action-item"
                  onClick={() => {
                    onCloseMenu?.();
                    onOpenLinkedIir(record.taskId);
                  }}
                >
                  <ClipboardCheck size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Open Linked IIR</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className={`kb-card-subcat-row tone-${tone}`}>
        <span className="kb-subcat-label" title={record.subCategory || record.partName || ''}>
          <span className="kb-subcat-dot" aria-hidden="true" />
          <span className="kb-subcat-text">
            {record.subCategory || record.partName || 'Quality Inspection'}
          </span>
        </span>
        {record.taskCode && <span className="kb-code-pill">{record.taskCode}</span>}
      </div>

      <h3 className="kb-card-title" title={cardTitle}>
        {cardTitle}
      </h3>

      <div className="kb-card-refs-row">
        {isDrnMode ? (
          <>
            <span className="tm-drn-badge" title="Issued DRN Number">
              {record.drnNumber || 'DRN Issued'}
            </span>
            {record.ncrNumber && (
              <span className="tm-ncr-badge" title="Linked NCR Number">
                {record.ncrNumber}
              </span>
            )}
          </>
        ) : (
          <>
            <span className="tm-ncr-badge" title="NCR Reference Number">
              {record.ncrNumber}
            </span>
            {record.drnNumber && (
              <span className="tm-drn-badge" title="Issued DRN Number">
                {record.drnNumber}
              </span>
            )}
          </>
        )}

        {record.iirNumber && (
          <span className="tm-iir-badge" title="Linked IIR Number">
            {record.iirNumber}
          </span>
        )}
      </div>

      {rejectionSummary && (
        <p className="kb-card-desc" title={rejectionSummary}>
          {rejectionSummary}
        </p>
      )}

      <div className="kb-details-box">
        <div className="kb-details-grid">
          <div className="kb-detail-item">
            <span className="kb-detail-label">Vendor</span>
            <span className="kb-detail-value" title={record.vendorName || '-'}>
              {record.vendorName || '-'}
            </span>
          </div>
          <div className="kb-detail-item">
            <span className="kb-detail-label">Part / GRN</span>
            <span className="kb-detail-value" title={partOrGrn}>
              {partOrGrn}
            </span>
          </div>
          <div className="kb-detail-item">
            <span className="kb-detail-label">Accepted</span>
            <span className="kb-detail-value">
              {record.acceptedQty ?? 0} / {record.receivedQty ?? 0} pcs
            </span>
          </div>
          <div className="kb-detail-item">
            <span className="kb-detail-label">{isDrnMode ? 'Rejected (DRN)' : 'Rejected'}</span>
            <span className="kb-detail-value">
              {record.rejectedQty ?? 0} pcs
            </span>
          </div>
        </div>
      </div>

      <div className="kb-card-bottom">
        <div className="kb-progress-block">
          <div className="kb-progress-header">
            <span>
              Closure <strong>{statusMeta.progress}/4</strong>
            </span>
            <span>
              {record.deviationRef
                ? `Dev: ${record.deviationRef}`
                : hasCapa
                  ? 'CAPA Saved'
                  : 'CAPA Pending'}
            </span>
          </div>
          <div className="kb-progress-segments">
            {[1, 2, 3, 4].map((step) => (
              <span
                key={step}
                className={`kb-progress-bar ${
                  step <= statusMeta.progress ? `is-filled ${statusMeta.stageClass}` : ''
                }`}
              />
            ))}
          </div>
        </div>

        <div className="kb-card-footer">
          <div
            className="kb-assignee"
            title={
              record.reviewedByName
                ? `Reviewed by ${record.reviewedByName}`
                : `Raised by ${record.createdByName || 'QC Inspector'}`
            }
          >
            <span className="kb-assignee-avatar">{getInitials(ownerName)}</span>
            <span className="kb-assignee-name">{ownerName}</span>
          </div>

          <div className="kb-footer-right">
            <button
              type="button"
              className="kb-advance-btn"
              onClick={() => onDownloadPrimaryPdf?.(record)}
              title={isDrnMode ? 'Download DRN PDF Report' : 'Download NCR PDF Report'}
            >
              <FileDown size={12} strokeWidth={1.85} aria-hidden="true" />
              <span>PDF</span>
            </button>

            {canReviewNcr ? (
              <button
                type="button"
                className="kb-advance-btn is-accept"
                onClick={() => onOpenDetail?.(record)}
                title="Review NCR, add CAPA, and close GRN"
              >
                <ShieldCheck size={12} strokeWidth={2} aria-hidden="true" />
                <span>Review &amp; CAPA</span>
              </button>
            ) : (
              <button
                type="button"
                className="kb-advance-btn is-view-iir"
                onClick={() => onOpenDetail?.(record)}
                title={isDrnMode ? 'Open DRN details & CAPA' : 'Open NCR details & CAPA'}
              >
                <FileCheck2 size={12} strokeWidth={1.85} aria-hidden="true" />
                <span>{isDrnMode ? 'View DRN' : 'View NCR'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

export function QualityRecordDetailModal({
  mode = 'ncr',
  record,
  isManagerOrAdmin = false,
  capa = { rootCause: '', correctiveAction: '', preventiveAction: '' },
  deviationRef = '',
  managerNotes = '',
  error = '',
  busy = false,
  onClose,
  onChangeCapa,
  onChangeDeviationRef,
  onChangeManagerNotes,
  onNcrAction,
  onDownloadPrimaryPdf,
  onDownloadDrnPdf,
  onOpenLinkedIir,
  onSwitchRegister,
}) {
  useEffect(() => {
    if (!record) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [record, busy, onClose]);

  if (!record) return null;

  const isDrnMode = mode === 'drn';
  const canEditCapa = !isDrnMode && isManagerOrAdmin && !record.grnClosed;
  const hasSavedCapa = Boolean(
    record.capa?.rootCause || record.capa?.correctiveAction || record.capa?.preventiveAction
  );

  const modalTitle = isDrnMode
    ? (record.title || '').replace(/^NCR\s*[—-]\s*/i, 'DRN — ') || record.drnNumber
    : record.title || record.ncrNumber;

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isDrnMode ? 'DRN Record Details' : 'NCR CAPA & Review'}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose?.();
      }}
    >
      <div className="modal-card tm-modal-card">
        <div className="modal-header">
          <div>
            <div className="ncr-card-refs" style={{ marginBottom: 8 }}>
              {isDrnMode ? (
                <>
                  <span className="tm-drn-badge">{record.drnNumber || 'DRN Issued'}</span>
                  <span className="tm-ncr-badge">{record.ncrNumber}</span>
                </>
              ) : (
                <>
                  <span className="tm-ncr-badge">{record.ncrNumber}</span>
                  {record.drnNumber && <span className="tm-drn-badge">{record.drnNumber}</span>}
                </>
              )}
              {record.iirNumber && <span className="tm-iir-badge">{record.iirNumber}</span>}
              {record.taskCode && <span className="kb-code-pill">{record.taskCode}</span>}
              {record.grnClosed && <span className="iir-balance-pill is-valid">GRN Closed</span>}
            </div>
            <h3>{modalTitle}</h3>
            <div className="ncr-card-meta-sub">
              {record.vendorName && <span>Vendor: {record.vendorName}</span>}
              {record.partName && <span>Part: {record.partName}</span>}
              {record.partNumber && <span>Part #: {record.partNumber}</span>}
              {record.grnNumber && <span>GRN: {record.grnNumber}</span>}
              {record.deviationRef && <span>Deviation Ref: {record.deviationRef}</span>}
              {record.createdByName && <span>Raised by: {record.createdByName}</span>}
            </div>
          </div>

          <button
            type="button"
            className="modal-close-icon-btn"
            onClick={onClose}
            disabled={busy}
            aria-label="Close modal"
          >
            <X size={16} strokeWidth={2} />
          </button>
        </div>

        <div className="ncr-modal-body">
          <div className="ncr-qty-row">
            <div className="ncr-qty-chip">
              <span>Received</span>
              <strong>{record.receivedQty ?? 0}</strong>
            </div>
            <div className="ncr-qty-chip">
              <span>Sampled</span>
              <strong>{record.sampledQty ?? 0}</strong>
            </div>
            <div className="ncr-qty-chip is-pass">
              <span>Accepted (IIR)</span>
              <strong>{record.acceptedQty ?? 0}</strong>
            </div>
            <div className="ncr-qty-chip is-fail">
              <span>{isDrnMode ? 'Rejected (DRN)' : 'Rejected (NCR)'}</span>
              <strong>{record.rejectedQty ?? 0}</strong>
            </div>
          </div>

          {Array.isArray(record.rejections) && record.rejections.length > 0 && (
            <div className="ncr-reasons-box">
              <div className="ncr-reasons-title">
                <AlertTriangle size={13} strokeWidth={2} aria-hidden="true" />
                <span>{isDrnMode ? 'Rejected Material Reasons' : 'Rejection Reasons'}</span>
              </div>
              <ul className="ncr-reasons-list">
                {record.rejections.map((r, idx) => (
                  <li key={idx}>
                    <span className="ncr-reason-qty">{r.qty} pcs</span>
                    <span className="ncr-reason-text">{r.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {record.remarks && (
            <p className="ncr-remarks-line">
              <strong>Inspector Remarks:</strong> {record.remarks}
            </p>
          )}

          {canEditCapa ? (
            <div className="ncr-capa-panel">
              <div className="ncr-capa-head">
                <div className="iir-manager-review-head">
                  <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
                  <h3>CAPA &amp; QC Manager Disposition</h3>
                </div>
                {hasSavedCapa && <span className="iir-balance-pill is-valid">CAPA Saved</span>}
              </div>

              {error && (
                <div className="auth-error" role="alert">
                  {error}
                </div>
              )}

              <div className="ncr-capa-grid">
                <div className="iir-cell-field">
                  <label htmlFor={`ncr-modal-root-${record._id}`}>Root Cause</label>
                  <input
                    id={`ncr-modal-root-${record._id}`}
                    type="text"
                    autoComplete="off"
                    placeholder="e.g. Tool wear during machining"
                    value={capa.rootCause}
                    onChange={(e) => onChangeCapa?.('rootCause', e.target.value)}
                  />
                </div>

                <div className="iir-cell-field">
                  <label htmlFor={`ncr-modal-ca-${record._id}`}>Corrective Action *</label>
                  <input
                    id={`ncr-modal-ca-${record._id}`}
                    type="text"
                    autoComplete="off"
                    placeholder="e.g. 100% sorting & re-machining / supplier containment"
                    value={capa.correctiveAction}
                    onChange={(e) => onChangeCapa?.('correctiveAction', e.target.value)}
                  />
                </div>

                <div className="iir-cell-field">
                  <label htmlFor={`ncr-modal-pa-${record._id}`}>Preventive Action</label>
                  <input
                    id={`ncr-modal-pa-${record._id}`}
                    type="text"
                    autoComplete="off"
                    placeholder="e.g. Tool life check at 500 cycles & vendor SCAR"
                    value={capa.preventiveAction}
                    onChange={(e) => onChangeCapa?.('preventiveAction', e.target.value)}
                  />
                </div>

                <div className="iir-cell-field">
                  <label htmlFor={`ncr-modal-dev-${record._id}`}>Deviation Ref (if accepting)</label>
                  <input
                    id={`ncr-modal-dev-${record._id}`}
                    type="text"
                    autoComplete="off"
                    placeholder="e.g. DEV-26-004 (optional)"
                    value={deviationRef}
                    onChange={(e) => onChangeDeviationRef?.(e.target.value)}
                  />
                </div>
              </div>

              <div className="ncr-review-bar">
                <input
                  type="text"
                  autoComplete="off"
                  aria-label={`QC Manager notes for ${record.ncrNumber}`}
                  placeholder="QC Manager disposition notes / GRN closure comments..."
                  value={managerNotes}
                  onChange={(e) => onChangeManagerNotes?.(e.target.value)}
                />
                <div className="ncr-review-actions">
                  <button
                    type="button"
                    className="btn btn-ghost tm-btn-icon"
                    disabled={busy}
                    onClick={() => onNcrAction?.('save_capa')}
                  >
                    <Save size={14} strokeWidth={1.8} aria-hidden="true" />
                    <span>Save CAPA</span>
                  </button>

                  <button
                    type="button"
                    className="btn ncr-btn-drn tm-btn-icon"
                    disabled={busy}
                    onClick={() => onNcrAction?.('move_to_drn')}
                  >
                    <FileWarning size={14} strokeWidth={1.85} aria-hidden="true" />
                    <span>{busy ? 'Processing...' : 'Move to DRN & Close GRN'}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-primary tm-btn-icon"
                    disabled={busy}
                    onClick={() => onNcrAction?.('approve_to_iir')}
                  >
                    <ClipboardCheck size={14} strokeWidth={1.85} aria-hidden="true" />
                    <span>{busy ? 'Processing...' : 'Move NCR to IIR & Close GRN'}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-ghost tm-btn-icon"
                    disabled={busy}
                    onClick={() => onNcrAction?.('accept_with_deviation')}
                  >
                    <CheckCircle2 size={14} strokeWidth={1.85} aria-hidden="true" />
                    <span>{busy ? 'Closing...' : 'Accept with Deviation'}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            hasSavedCapa && (
              <div className="ncr-capa-readonly">
                <div className="ncr-capa-head">
                  <div className="iir-manager-review-head">
                    <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
                    <h3>{isDrnMode ? 'CAPA Record' : 'CAPA Details'}</h3>
                  </div>
                  {record.capa?.addedByName && (
                    <span className="iir-reviewed-meta">Added by {record.capa.addedByName}</span>
                  )}
                </div>
                <div className="ncr-capa-ro-grid">
                  {record.capa?.rootCause && (
                    <div>
                      <span>Root Cause</span>
                      <strong>{record.capa.rootCause}</strong>
                    </div>
                  )}
                  {record.capa?.correctiveAction && (
                    <div>
                      <span>Corrective Action</span>
                      <strong>{record.capa.correctiveAction}</strong>
                    </div>
                  )}
                  {record.capa?.preventiveAction && (
                    <div>
                      <span>Preventive Action</span>
                      <strong>{record.capa.preventiveAction}</strong>
                    </div>
                  )}
                </div>
              </div>
            )
          )}

          {record.reviewedByName && (
            <p className="ncr-reviewed-line">
              <ShieldCheck size={14} strokeWidth={1.85} aria-hidden="true" />
              <span>
                {record.managerDecision || record.status} by{' '}
                <strong>{record.reviewedByName}</strong>
                {record.managerNotes ? ` — ${record.managerNotes}` : ''}
              </span>
            </p>
          )}
        </div>

        <div className="ncr-modal-footer">
          <div className="iir-banner-actions">
            <button
              type="button"
              className="btn btn-primary tm-btn-icon"
              onClick={() => onDownloadPrimaryPdf?.(record)}
            >
              <FileDown size={14} strokeWidth={1.85} aria-hidden="true" />
              <span>{isDrnMode ? 'Download DRN (PDF)' : 'Download NCR (PDF)'}</span>
            </button>

            {!isDrnMode && record.drnNumber && onDownloadDrnPdf && (
              <button
                type="button"
                className="btn btn-ghost tm-btn-icon"
                onClick={() => onDownloadDrnPdf(record)}
              >
                <FileDown size={14} strokeWidth={1.85} aria-hidden="true" />
                <span>Download DRN (PDF)</span>
              </button>
            )}

            {onSwitchRegister && (isDrnMode || record.drnNumber) && (
              <button
                type="button"
                className="btn btn-ghost tm-btn-icon"
                onClick={() => {
                  onClose?.();
                  onSwitchRegister();
                }}
              >
                <FileWarning size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>{isDrnMode ? 'View in NCR Register' : 'View in DRN Register'}</span>
              </button>
            )}

            {record.taskId && onOpenLinkedIir && (
              <button
                type="button"
                className="btn btn-ghost tm-btn-icon"
                onClick={() => {
                  onClose?.();
                  onOpenLinkedIir(record.taskId);
                }}
              >
                <ClipboardCheck size={14} strokeWidth={1.85} aria-hidden="true" />
                <span>Open Linked IIR</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
