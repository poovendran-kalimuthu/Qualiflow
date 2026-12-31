import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  FileDown,
  FileWarning,
  MoreHorizontal,
  Pencil,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import CustomSelect, { handleFormEnterAdvance } from './CustomSelect.jsx';
import { getSavedCapaActivities } from '../utils/capaHelpers.js';
import { reportAlert } from '../utils/toastBus.js';
import ConditionalApprovalSection from './ConditionalApprovalSection.jsx';
import { getConditionalApprovalSummary } from '../utils/conditionalApprovalHelpers.js';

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
    const isDrnApproved = record.drnStatus === 'Approved' || Boolean(record.grnClosed);
    if (isDrnApproved) {
      return {
        label: record.grnClosed ? 'DRN Approved & Closed' : 'DRN Approved',
        countClass: 'kb-count-complete',
        dotClass: 'kb-dot-complete',
        stageClass: 'stage-complete',
        progress: 4,
      };
    }
    return {
      label: 'DRN · Pending Approval',
      countClass: 'kb-count-review',
      dotClass: 'kb-dot-review',
      stageClass: 'stage-review',
      progress: 3,
    };
  }
  if (
    record.grnClosed ||
    ['Accepted with Deviation', 'Conditionally Approved', 'Approved', 'Closed'].includes(
      record.status
    )
  ) {
    return {
      label: record.status || 'Closed',
      countClass: 'kb-count-complete',
      dotClass: 'kb-dot-complete',
      stageClass: 'stage-complete',
      progress: 4,
    };
  }
  if (record.status === 'Pending Approval') {
    return {
      label: 'Pending Approval',
      countClass: 'kb-count-review',
      dotClass: 'kb-dot-review',
      stageClass: 'stage-review',
      progress: 3,
    };
  }
  const capaList = getSavedCapaActivities(record);
  const hasCapa = capaList.length > 0;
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
  canWorkNcr = isManagerOrAdmin,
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
  const hasCapa = getSavedCapaActivities(record).length > 0;

  const cardTitle = isDrnMode
    ? (record.title || '').replace(/^NCR\s*[—-]\s*/i, 'DRN — ') || record.drnNumber
    : record.title || record.ncrNumber;

  const rejectionSummary =
    Array.isArray(record.rejections) && record.rejections.length > 0
      ? record.rejections
          .map((r) =>
            r.observedMeasurement
              ? `${r.qty ?? 0} pcs: ${r.reason} (Obs: ${r.observedMeasurement})`
              : `${r.qty ?? 0} pcs: ${r.reason}`
          )
          .join(' | ')
      : record.remarks || (isDrnMode ? 'Material rejection note issued and GRN closed.' : 'Awaiting inspection summary.');

  const ownerName =
    record.reviewedByName ||
    record.submittedForApprovalByName ||
    record.createdByName ||
    'QC Inspector';
  const partOrGrn =
    [record.partNumber, record.grnNumber].filter(Boolean).join(' · ') || record.partName || '-';
  const canReviewNcr = !isDrnMode && canWorkNcr && !record.grnClosed;

  if (isDrnMode) {
    const isDrnApproved = record.drnStatus === 'Approved' || Boolean(record.grnClosed);
    const metaPairs = [
      { label: 'Vendor', value: record.vendorName || '—' },
      {
        label: 'Part / Lot',
        value: [record.partName, record.partNumber].filter(Boolean).join(' · ') || '—',
      },
      { label: 'GRN / PO', value: record.grnNumber || '—' },
      { label: 'Rejected Qty', value: `${record.rejectedQty ?? 0} pcs` },
    ];

    return (
      <article className="kb-card tm-clean-card">
        {/* Row 1: Identifiers + Status & Menu */}
        <div className="tm-card-top">
          <div className="tm-card-id-group">
            {record.drnNumber ? (
              <span className="tm-drn-badge" title="Issued DRN Number">
                {record.drnNumber}
              </span>
            ) : (
              <span className="tm-iir-pending-badge">DRN Pending</span>
            )}
            {record.iirNumber && (
              <span className="tm-iir-badge" title="Linked IIR Number">
                {record.iirNumber}
              </span>
            )}
          </div>

          <div className="tm-card-status-group">
            <span className={`kb-status-pill ${statusMeta.countClass}`}>
              <span className={`kb-col-dot ${statusMeta.dotClass}`} />
              <span>{statusMeta.label}</span>
            </span>

            <div className="kb-menu-wrap">
              <button
                type="button"
                className="kb-dots-btn"
                aria-label={`Options for ${record.drnNumber || record.ncrNumber}`}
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
                    <span>View DRN Details</span>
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
                    <span>Download DRN (PDF)</span>
                  </button>

                  {onSwitchRegister && (
                    <button
                      type="button"
                      className="kb-menu-action-item"
                      onClick={() => {
                        onCloseMenu?.();
                        onSwitchRegister();
                      }}
                    >
                      <FileWarning size={13} strokeWidth={1.75} aria-hidden="true" />
                      <span>View in NCR Register</span>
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
        </div>

        {/* Row 2: Title + Subline */}
        <div className="tm-card-head">
          <h3 className="tm-card-title" title={cardTitle}>
            {record.partName || cardTitle}
          </h3>
          <div className="tm-card-subline">
            <span>{catLabel}</span>
            {record.ncrNumber && (
              <>
                <span className="tm-card-dot-sep" aria-hidden="true">·</span>
                <span className="tm-ncr-badge" title="Linked NCR Number">
                  {record.ncrNumber}
                </span>
              </>
            )}
            <span className="tm-card-dot-sep" aria-hidden="true">·</span>
            <span>{record.grnClosed ? 'GRN Closed' : 'Pending GRN'}</span>
          </div>
        </div>

        {/* Row 3: Essential Meta Grid */}
        <div className="tm-card-meta-grid">
          {metaPairs.map((pair) => (
            <div key={pair.label} className="tm-card-meta-item">
              <span className="tm-card-meta-label">{pair.label}</span>
              <span className="tm-card-meta-value" title={pair.value}>
                {pair.value}
              </span>
            </div>
          ))}
        </div>

        {/* Row 4: Progress + Actionable Status Note */}
        <div className="tm-card-progress-wrap">
          <div className="tm-card-progress-meta">
            <span
              className={`tm-card-next-note is-${isDrnApproved ? 'success' : 'warn'}`}
              title={rejectionSummary}
            >
              {isDrnApproved ? 'DRN Approved & GRN Closed' : 'Pending Manager DRN Approval'}
            </span>
            <span className="tm-card-progress-frac">
              <strong>{statusMeta.progress}/4</strong>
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

        {/* Row 5: Owner + Actions */}
        <div className="kb-card-footer tm-card-footer">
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
              className="tm-card-icon-btn"
              onClick={() => onDownloadPrimaryPdf?.(record)}
              aria-label={`Download DRN PDF for ${record.drnNumber || record.ncrNumber}`}
              title="Download DRN (PDF)"
            >
              <FileDown size={14} strokeWidth={1.85} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="kb-advance-btn is-view-iir"
              onClick={() => onOpenDetail?.(record)}
              title="Open DRN details & CAPA"
            >
              <FileCheck2 size={12} strokeWidth={1.85} aria-hidden="true" />
              <span>View DRN</span>
            </button>
          </div>
        </div>
      </article>
    );
  }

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
              {Number(record.conditionallyApprovedQty || 0) > 0
                ? ` (+${record.conditionallyApprovedQty} cond.)`
                : ''}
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
  canWorkNcr = isManagerOrAdmin,
  capaActivities = [],
  deviationRef = '',
  conditionalQty = '',
  managerNotes = '',
  error = '',
  busy = false,
  onClose,
  onChangeCapaRow,
  onAddCapaRow,
  onRemoveCapaRow,
  onChangeDeviationRef,
  onChangeConditionalQty,
  onChangeManagerNotes,
  onSaveDetails,
  onNcrAction,
  onDownloadPrimaryPdf,
  onDownloadDrnPdf,
  onOpenLinkedIir,
  onSwitchRegister,
}) {
  const [editingDetails, setEditingDetails] = useState(false);
  const [detailDraft, setDetailDraft] = useState({
    partName: '',
    partNumber: '',
    vendorName: '',
  });
  const [detailError, setDetailError] = useState('');
  const [savingDetails, setSavingDetails] = useState(false);

  useEffect(() => {
    setEditingDetails(false);
    setDetailError('');
    setDetailDraft({
      partName: record?.partName || '',
      partNumber: record?.partNumber || '',
      vendorName: record?.vendorName || '',
    });
  }, [record?._id, record?.partName, record?.partNumber, record?.vendorName]);

  useEffect(() => {
    if (!record) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape' && !busy && !savingDetails) onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [record, busy, savingDetails, onClose]);

  if (!record) return null;

  const isDrnMode = mode === 'drn';
  const hasIssuedDrn = Boolean(record.drnNumber) || record.status === 'DRN Issued';
  const hasRemainingRejected = Number(record.rejectedQty || 0) > 0;
  const canEditCapa =
    !isDrnMode && canWorkNcr && !record.grnClosed && !hasIssuedDrn && hasRemainingRejected;
  const canEditPartVendor = !isDrnMode && canWorkNcr && Boolean(onSaveDetails);
  const awaitingNcrApproval = !record.grnClosed && record.status === 'Pending Approval';
  const awaitingGrnApproval =
    !record.grnClosed &&
    record.status &&
    !['Review', 'Pending Approval'].includes(record.status);
  const savedCapaList = getSavedCapaActivities(record);

  async function handleSaveDetailSubmit(e) {
    e.preventDefault();
    setDetailError('');
    const partName = String(detailDraft.partName || '').trim();
    const partNumber = String(detailDraft.partNumber || '').trim();
    const vendorName = String(detailDraft.vendorName || '').trim();
    if (!partName || !vendorName) {
      reportAlert(setDetailError, 'Part Name and Vendor Name are required.', 'Record Details');
      return;
    }
    setSavingDetails(true);
    try {
      await onSaveDetails?.({ partName, partNumber, vendorName });
      setEditingDetails(false);
    } catch (err) {
      reportAlert(
        setDetailError,
        err.message || 'Failed to update Part / Vendor details.',
        'Record Details'
      );
    } finally {
      setSavingDetails(false);
    }
  }
  const hasSavedCapa = savedCapaList.length > 0;
  const capaRows =
    Array.isArray(capaActivities) && capaActivities.length > 0
      ? capaActivities
      : [{ rejectionReason: '', rootCause: '', correctiveAction: '', preventiveAction: '' }];

  const rejectionTagOptions = [
    { value: '', label: 'General / All Rejections' },
    ...(Array.isArray(record.rejections)
      ? record.rejections
          .filter((r) => r?.reason)
          .map((r, idx) => ({
            value: r.reason,
            label: `#${String(idx + 1).padStart(2, '0')} · ${r.qty ?? 0} pcs — ${r.reason}`,
          }))
      : []),
  ];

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
              {Number(record.conditionallyApprovedQty || 0) > 0 && (
                <span className="iir-balance-pill is-valid">
                  +{record.conditionallyApprovedQty} Conditionally Approved
                </span>
              )}
              {record.grnClosed ? (
                <span className="iir-balance-pill is-valid">GRN Closed</span>
              ) : awaitingNcrApproval ? (
                <span className="iir-balance-pill is-warn">
                  Pending NCR Approval
                  {record.proposedDisposition ? ` · ${record.proposedDisposition}` : ''}
                </span>
              ) : awaitingGrnApproval ? (
                <span className="iir-balance-pill is-warn">
                  {record.status} · Pending GRN Approval
                </span>
              ) : null}
            </div>
            <h3>{modalTitle}</h3>
            <div className="ncr-card-meta-sub">
              {record.vendorName && <span>Vendor: {record.vendorName}</span>}
              {record.partName && <span>Part: {record.partName}</span>}
              {record.partNumber && <span>Part #: {record.partNumber}</span>}
              {record.grnNumber && (
                <span>
                  {record.subCategory === 'Sub - Assembly QC' ? 'Work Order' : 'GRN'}:{' '}
                  {record.grnNumber}
                </span>
              )}
              {record.deviationRef && <span>Deviation Ref: {record.deviationRef}</span>}
              {record.createdByName && <span>Raised by: {record.createdByName}</span>}
              {canEditPartVendor && !editingDetails && (
                <button
                  type="button"
                  className="btn-link-inline ncr-edit-meta-btn"
                  disabled={busy}
                  onClick={() => {
                    setDetailError('');
                    setDetailDraft({
                      partName: record.partName || '',
                      partNumber: record.partNumber || '',
                      vendorName: record.vendorName || '',
                    });
                    setEditingDetails(true);
                  }}
                >
                  <Pencil size={12} strokeWidth={1.9} aria-hidden="true" />
                  <span>Edit Part / Vendor</span>
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            className="modal-close-icon-btn"
            onClick={onClose}
            disabled={busy || savingDetails}
            aria-label="Close modal"
          >
            <X size={16} strokeWidth={2} />
          </button>
        </div>

        <div className="ncr-modal-body">
          {canEditPartVendor && editingDetails && (
            <form
              className="ncr-edit-details-card"
              noValidate
              data-enter-skip-optional="true"
              onSubmit={handleSaveDetailSubmit}
              onKeyDown={handleFormEnterAdvance}
            >
              <div className="ncr-capa-head">
                <div className="iir-manager-review-head">
                  <Pencil size={14} strokeWidth={1.9} aria-hidden="true" />
                  <h3>Edit Part &amp; Vendor Details</h3>
                </div>
              </div>
              {detailError && (
                <div className="auth-error" role="alert">
                  {detailError}
                </div>
              )}
              <div className="ncr-edit-details-grid">
                <div className="iir-cell-field">
                  <label htmlFor={`ncr-edit-part-name-${record._id}`}>Part Name *</label>
                  <input
                    id={`ncr-edit-part-name-${record._id}`}
                    type="text"
                    autoComplete="off"
                    disabled={savingDetails}
                    value={detailDraft.partName}
                    onChange={(e) =>
                      setDetailDraft((prev) => ({ ...prev, partName: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="iir-cell-field">
                  <label htmlFor={`ncr-edit-part-num-${record._id}`}>Part Number</label>
                  <input
                    id={`ncr-edit-part-num-${record._id}`}
                    type="text"
                    autoComplete="off"
                    disabled={savingDetails}
                    value={detailDraft.partNumber}
                    onChange={(e) =>
                      setDetailDraft((prev) => ({ ...prev, partNumber: e.target.value }))
                    }
                  />
                </div>
                <div className="iir-cell-field">
                  <label htmlFor={`ncr-edit-vendor-${record._id}`}>Vendor Name *</label>
                  <input
                    id={`ncr-edit-vendor-${record._id}`}
                    type="text"
                    autoComplete="off"
                    disabled={savingDetails}
                    value={detailDraft.vendorName}
                    onChange={(e) =>
                      setDetailDraft((prev) => ({ ...prev, vendorName: e.target.value }))
                    }
                    required
                  />
                </div>
              </div>
              <div className="ncr-edit-details-actions">
                <button
                  type="button"
                  className="btn btn-ghost tm-btn-icon"
                  disabled={savingDetails}
                  onClick={() => {
                    setDetailError('');
                    setEditingDetails(false);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary tm-btn-icon"
                  disabled={savingDetails}
                >
                  <Save size={14} strokeWidth={1.85} aria-hidden="true" />
                  <span>{savingDetails ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>
            </form>
          )}
          {(() => {
            const condSummary = getConditionalApprovalSummary({ ncr: record });
            const inspAcc = condSummary.hasPostNcrDecision
              ? condSummary.inspectorAcceptedQty
              : record.acceptedQty ?? 0;
            const inspRej = condSummary.hasPostNcrDecision
              ? condSummary.inspectorRejectedQty
              : record.rejectedQty ?? 0;
            return (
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
                  <span>
                    {condSummary.hasPostNcrDecision ? 'Inspector Accepted' : 'Accepted (IIR)'}
                  </span>
                  <strong>{inspAcc}</strong>
                </div>
                <div className="ncr-qty-chip is-fail">
                  <span>
                    {isDrnMode
                      ? 'Rejected (DRN)'
                      : condSummary.hasPostNcrDecision
                        ? 'Inspector Rejected (NCR)'
                        : 'Rejected (NCR)'}
                  </span>
                  <strong>{inspRej}</strong>
                </div>
              </div>
            );
          })()}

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
                    {r.observedMeasurement && (
                      <span className="ncr-reason-observed">
                        Observed: {r.observedMeasurement}
                      </span>
                    )}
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

          {getConditionalApprovalSummary({ ncr: record }).hasPostNcrDecision && (
            <ConditionalApprovalSection
              ncr={record}
              iirReport={{ iirNumber: record.iirNumber }}
              context="ncr"
              compact
            />
          )}

          {canEditCapa ? (
            <div
              className="ncr-capa-panel"
              onKeyDown={(e) => handleFormEnterAdvance(e, { skipOptional: false })}
            >
              <div className="ncr-capa-head">
                <div className="iir-manager-review-head">
                  <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
                  <h3>
                    {isManagerOrAdmin
                      ? 'CAPA & QC Manager Disposition'
                      : 'CAPA & QC Engineer Submission'}
                  </h3>
                  <span className="iir-count-tag">{capaRows.length}</span>
                  {hasSavedCapa && (
                    <span className="iir-balance-pill is-valid">
                      {savedCapaList.length} CAPA Saved
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btn-ghost tm-btn-icon ncr-add-capa-btn"
                  disabled={busy}
                  onClick={() => onAddCapaRow?.()}
                >
                  <Plus size={14} strokeWidth={2} aria-hidden="true" />
                  <span>Add CAPA Activity</span>
                </button>
              </div>

              {awaitingNcrApproval && (
                <div className="ncr-reviewed-line" style={{ marginBottom: 10 }}>
                  <ShieldCheck size={14} strokeWidth={1.9} aria-hidden="true" />
                  <span>
                    Submitted for QC Manager approval by{' '}
                    <strong>{record.submittedForApprovalByName || 'QC Engineer'}</strong>
                    {record.proposedDisposition
                      ? ` · Proposed: ${record.proposedDisposition}`
                      : ''}
                    {record.proposedDisposition === 'Conditionally Approved' &&
                    Number(record.proposedConditionalQty || 0) > 0
                      ? ` (+${record.proposedConditionalQty} pcs)`
                      : ''}
                  </span>
                </div>
              )}

              {error && (
                <div className="auth-error" role="alert">
                  {error}
                </div>
              )}

              <div className="ncr-capa-entries">
                {capaRows.map((entry, idx) => (
                  <div key={idx} className="ncr-capa-entry">
                    <div className="ncr-capa-entry-head">
                      <span className="ncr-capa-entry-num">
                        CAPA #{String(idx + 1).padStart(2, '0')}
                      </span>

                      {rejectionTagOptions.length > 1 && (
                        <div className="ncr-capa-link-wrap">
                          <CustomSelect
                            id={`ncr-capa-link-${record._id}-${idx}`}
                            ariaLabel={`Linked rejection reason for CAPA ${idx + 1}`}
                            value={entry.rejectionReason || ''}
                            options={rejectionTagOptions}
                            searchable={false}
                            triggerClassName="ncr-capa-link-select"
                            onChange={(val) =>
                              onChangeCapaRow?.(idx, 'rejectionReason', val)
                            }
                          />
                        </div>
                      )}

                      <button
                        type="button"
                        className="iir-row-remove"
                        disabled={busy || capaRows.length <= 1}
                        aria-label={`Remove CAPA activity ${idx + 1}`}
                        title={
                          capaRows.length <= 1
                            ? 'At least one CAPA activity row is kept'
                            : 'Remove CAPA activity'
                        }
                        onClick={() => onRemoveCapaRow?.(idx)}
                      >
                        <Trash2 size={14} strokeWidth={1.75} />
                      </button>
                    </div>

                    <div className="ncr-capa-grid">
                      <div className="iir-cell-field">
                        <label htmlFor={`ncr-modal-root-${record._id}-${idx}`}>Root Cause</label>
                        <input
                          id={`ncr-modal-root-${record._id}-${idx}`}
                          type="text"
                          autoComplete="off"
                          placeholder="e.g. Tool wear during machining"
                          value={entry.rootCause || ''}
                          onChange={(e) =>
                            onChangeCapaRow?.(idx, 'rootCause', e.target.value)
                          }
                        />
                      </div>

                      <div className="iir-cell-field">
                        <label htmlFor={`ncr-modal-ca-${record._id}-${idx}`}>
                          Corrective Action *
                        </label>
                        <input
                          id={`ncr-modal-ca-${record._id}-${idx}`}
                          type="text"
                          autoComplete="off"
                          placeholder="e.g. 100% sorting & re-machining / containment"
                          value={entry.correctiveAction || ''}
                          onChange={(e) =>
                            onChangeCapaRow?.(idx, 'correctiveAction', e.target.value)
                          }
                        />
                      </div>

                      <div className="iir-cell-field">
                        <label htmlFor={`ncr-modal-pa-${record._id}-${idx}`}>
                          Preventive Action
                        </label>
                        <input
                          id={`ncr-modal-pa-${record._id}-${idx}`}
                          type="text"
                          autoComplete="off"
                          placeholder="e.g. Tool life check at 500 cycles & vendor SCAR"
                          value={entry.preventiveAction || ''}
                          onChange={(e) =>
                            onChangeCapaRow?.(idx, 'preventiveAction', e.target.value)
                          }
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="ncr-capa-meta-row">
                <div className="iir-cell-field">
                  <label htmlFor={`ncr-modal-cond-qty-${record._id}`}>
                    Conditional Approval Qty (Adds to {record.iirNumber || 'Same IIR'} · Max{' '}
                    {record.rejectedQty ?? 0})
                  </label>
                  <input
                    id={`ncr-modal-cond-qty-${record._id}`}
                    type="number"
                    min="1"
                    max={record.rejectedQty > 0 ? record.rejectedQty : undefined}
                    autoComplete="off"
                    placeholder={record.rejectedQty > 0 ? String(record.rejectedQty) : '0'}
                    value={conditionalQty}
                    onChange={(e) => onChangeConditionalQty?.(e.target.value)}
                  />
                </div>

                <div className="iir-cell-field">
                  <label htmlFor={`ncr-modal-notes-${record._id}`}>
                    {isManagerOrAdmin ? 'QC Manager Disposition Notes' : 'QC Engineer Notes'}
                  </label>
                  <input
                    id={`ncr-modal-notes-${record._id}`}
                    type="text"
                    autoComplete="off"
                    aria-label={`Disposition notes for ${record.ncrNumber}`}
                    placeholder={
                      isManagerOrAdmin
                        ? 'QC Manager disposition notes / GRN closure comments...'
                        : 'Engineer investigation notes for QC Manager approval...'
                    }
                    value={managerNotes}
                    onChange={(e) => onChangeManagerNotes?.(e.target.value)}
                  />
                </div>
              </div>

              <div className="ncr-review-bar">
                <div className="ncr-review-actions" style={{ justifyContent: 'flex-end', width: '100%' }}>
                  {isManagerOrAdmin ? (
                    <>
                      {awaitingNcrApproval && (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary tm-btn-icon"
                            disabled={busy}
                            title={`Approve NCR (${record.proposedDisposition === 'DRN' ? 'Reject & Move to DRN' : record.proposedDisposition || 'Proceed'})`}
                            onClick={() => onNcrAction?.('approve_ncr')}
                          >
                            <CheckCircle2 size={14} strokeWidth={1.9} aria-hidden="true" />
                            <span>
                              {busy
                                ? 'Approving...'
                                : `Approve NCR${
                                    record.proposedDisposition
                                      ? ` (${
                                          record.proposedDisposition === 'DRN'
                                            ? 'Reject & Move to DRN'
                                            : record.proposedDisposition
                                        })`
                                      : ''
                                  }`}
                            </span>
                          </button>

                          <button
                            type="button"
                            className="btn btn-ghost tm-btn-icon"
                            disabled={busy}
                            title="Return NCR back to QC Engineer for revision"
                            onClick={() => onNcrAction?.('return_to_engineer')}
                          >
                            <AlertTriangle size={14} strokeWidth={1.85} aria-hidden="true" />
                            <span>Return to Engineer</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        className="btn ncr-btn-drn tm-btn-icon"
                        disabled={busy || Number(record.rejectedQty || 0) <= 0}
                        title="Reject remaining units, issue DRN, and send to Approvals for GRN closure"
                        onClick={() => onNcrAction?.('move_to_drn')}
                      >
                        <FileWarning size={14} strokeWidth={1.85} aria-hidden="true" />
                        <span>{busy ? 'Processing...' : 'Reject & Move to DRN'}</span>
                      </button>

                      {awaitingGrnApproval && (
                        <button
                          type="button"
                          className="btn btn-primary tm-btn-icon"
                          disabled={busy}
                          title="Approve disposition and close linked GRN"
                          onClick={() => onNcrAction?.('close_grn')}
                        >
                          <CheckCircle2 size={14} strokeWidth={1.85} aria-hidden="true" />
                          <span>{busy ? 'Closing...' : 'Approve & Close GRN'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className="btn ncr-btn-conditional tm-btn-icon"
                        disabled={busy || Number(record.rejectedQty || 0) <= 0}
                        title={`Add conditionally approved quantity directly back to ${record.iirNumber || 'the same IIR'}`}
                        onClick={() => onNcrAction?.('conditionally_approved')}
                      >
                        <CheckCircle2 size={14} strokeWidth={1.9} aria-hidden="true" />
                        <span>{busy ? 'Approving...' : 'Conditionally Approved'}</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn ncr-btn-drn tm-btn-icon"
                        disabled={busy || Number(record.rejectedQty || 0) <= 0}
                        title="Complete NCR and submit for QC Manager approval (Reject & Move to DRN)"
                        onClick={() => onNcrAction?.('move_to_drn')}
                      >
                        <FileWarning size={14} strokeWidth={1.85} aria-hidden="true" />
                        <span>{busy ? 'Submitting...' : 'Submit: Reject & Move to DRN'}</span>
                      </button>

                      <button
                        type="button"
                        className="btn ncr-btn-conditional tm-btn-icon"
                        disabled={busy || Number(record.rejectedQty || 0) <= 0}
                        title="Complete NCR and submit for QC Manager approval (Conditionally Approved)"
                        onClick={() => onNcrAction?.('conditionally_approved')}
                      >
                        <CheckCircle2 size={14} strokeWidth={1.9} aria-hidden="true" />
                        <span>{busy ? 'Submitting...' : 'Submit: Conditionally Approved'}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : (
            hasSavedCapa && (
              <div className="ncr-capa-readonly">
                <div className="ncr-capa-head">
                  <div className="iir-manager-review-head">
                    <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
                    <h3>{isDrnMode ? 'CAPA Records' : 'CAPA Details'}</h3>
                    <span className="iir-count-tag">{savedCapaList.length}</span>
                  </div>
                  {record.capa?.addedByName && (
                    <span className="iir-reviewed-meta">Added by {record.capa.addedByName}</span>
                  )}
                </div>
                <div className="ncr-capa-ro-list">
                  {savedCapaList.map((item, idx) => (
                    <div key={idx} className="ncr-capa-ro-item">
                      <div className="ncr-capa-ro-item-head">
                        <span className="ncr-capa-entry-num">
                          CAPA #{String(idx + 1).padStart(2, '0')}
                        </span>
                        {item.rejectionReason && (
                          <span className="ncr-capa-ro-link">{item.rejectionReason}</span>
                        )}
                      </div>
                      <div className="ncr-capa-ro-grid">
                        {item.rootCause && (
                          <div>
                            <span>Root Cause</span>
                            <strong>{item.rootCause}</strong>
                          </div>
                        )}
                        {item.correctiveAction && (
                          <div>
                            <span>Corrective Action</span>
                            <strong>{item.correctiveAction}</strong>
                          </div>
                        )}
                        {item.preventiveAction && (
                          <div>
                            <span>Preventive Action</span>
                            <strong>{item.preventiveAction}</strong>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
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
