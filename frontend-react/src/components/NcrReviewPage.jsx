import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  FileWarning,
  Pencil,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import CustomSelect, { handleFormEnterAdvance } from './CustomSelect.jsx';
import { IirSkeletonSheet } from './SkeletonLoaders.jsx';
import {
  addCapaDraftRow,
  getCapaDraftRows,
  getConditionalQtyInput,
  getSavedCapaActivities,
  removeCapaDraftRow,
  serializeCapaPayload,
  updateCapaDraftRow,
  validateConditionalQty,
} from '../utils/capaHelpers.js';
import { downloadDrnPdfReport, downloadNcrPdfReport } from '../utils/iirPdfReport.js';
import { reportAlert } from '../utils/toastBus.js';
import ConditionalApprovalSection from './ConditionalApprovalSection.jsx';
import { getConditionalApprovalSummary } from '../utils/conditionalApprovalHelpers.js';

export default function NcrReviewPage({
  record,
  mode = 'ncr',
  currentUser,
  loading = false,
  onBack,
  onReviewNcr,
  onOpenLinkedIir,
  onSwitchRegister,
}) {
  const [capaDrafts, setCapaDrafts] = useState({});
  const [deviationRefsById, setDeviationRefsById] = useState({});
  const [conditionalQtyById, setConditionalQtyById] = useState({});
  const [notesById, setNotesById] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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
    setError('');
    setDetailDraft({
      partName: record?.partName || '',
      partNumber: record?.partNumber || '',
      vendorName: record?.vendorName || '',
    });
    if (record?._id) {
      setConditionalQtyById((prev) => {
        if (prev[record._id] === undefined) return prev;
        const next = { ...prev };
        delete next[record._id];
        return next;
      });
    }
  }, [record?._id, record?.partName, record?.partNumber, record?.vendorName, record?.rejectedQty, record?.updatedAt]);

  if (loading && !record) {
    return <IirSkeletonSheet />;
  }

  if (!record) {
    return (
      <section className="panel" aria-label="NCR Record Not Found">
        <div className="panel-header">
          <div>
            <h2>Record Not Found</h2>
            <p className="panel-subtitle">
              The requested NCR / DRN record could not be located.
            </p>
          </div>
          <button type="button" className="btn btn-primary tm-btn-icon" onClick={onBack}>
            <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
            <span>Back</span>
          </button>
        </div>
      </section>
    );
  }

  const isManagerOrAdmin = Boolean(
    currentUser?.permissions?.approvals?.approve ??
      ['QC Manager', 'Administration'].includes(currentUser?.role)
  );
  const canWorkNcr = Boolean(
    (currentUser?.permissions?.ncrs?.work ??
      ['QC Engineer', 'QC Engineer Vendor Line', 'QC Manager', 'Administration'].includes(
        currentUser?.role
      )) ||
      isManagerOrAdmin
  );

  const isDrnMode = mode === 'drn';
  const hasIssuedDrn = Boolean(record.drnNumber) || record.status === 'DRN Issued';
  const hasRemainingRejected = Number(record.rejectedQty || 0) > 0;
  const canEditCapa =
    !isDrnMode && canWorkNcr && !record.grnClosed && !hasIssuedDrn && hasRemainingRejected;
  const canEditPartVendor = !isDrnMode && canWorkNcr && Boolean(onReviewNcr);
  const awaitingNcrApproval = !record.grnClosed && record.status === 'Pending Approval';
  const awaitingGrnApproval =
    !record.grnClosed &&
    record.status &&
    !['Review', 'Pending Approval'].includes(record.status);

  const savedCapaList = getSavedCapaActivities(record);
  const hasSavedCapa = savedCapaList.length > 0;
  const capaRows = getCapaDraftRows(record, capaDrafts);
  const deviationRef = deviationRefsById[record._id] ?? record.deviationRef ?? '';
  const conditionalQty = getConditionalQtyInput(record, conditionalQtyById);
  const managerNotes = notesById[record._id] ?? record.managerNotes ?? '';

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

  const pageTitle = isDrnMode
    ? (record.title || '').replace(/^NCR\s*[—-]\s*/i, 'DRN — ') || record.drnNumber
    : record.title || record.ncrNumber;

  async function handleSaveDetailSubmit(e) {
    e.preventDefault();
    setDetailError('');
    const partName = String(detailDraft.partName || '').trim();
    const partNumber = String(detailDraft.partNumber || '').trim();
    const vendorName = String(detailDraft.vendorName || '').trim();
    if (!partName || !vendorName) {
      reportAlert(setDetailError, 'Part Name and Vendor Name are required.', 'NCR Details');
      return;
    }
    setSavingDetails(true);
    try {
      await onReviewNcr?.(record._id, {
        action: 'update_details',
        partName,
        partNumber,
        vendorName,
      });
      setEditingDetails(false);
    } catch (err) {
      reportAlert(
        setDetailError,
        err.message || 'Failed to update Part / Vendor details.',
        'NCR Details'
      );
    } finally {
      setSavingDetails(false);
    }
  }

  async function handleNcrAction(action) {
    if (!onReviewNcr || busy) return;
    const capaActivities = serializeCapaPayload(capaRows);

    if (
      !['close_grn', 'return_to_engineer', 'approve_ncr'].includes(action) &&
      capaActivities.length === 0
    ) {
      reportAlert(
        setError,
        'Add CAPA details before rejecting to DRN or approving conditional quantity.',
        'CAPA Required'
      );
      return;
    }

    let conditionalQtyPayload;
    if (action === 'conditionally_approved') {
      const check = validateConditionalQty(record, conditionalQtyById);
      if (check.error) {
        reportAlert(setError, check.error, 'Conditional Quantity');
        return;
      }
      conditionalQtyPayload = check.qty;
    }

    setError('');
    setBusy(true);
    try {
      await onReviewNcr(record._id, {
        action,
        capaActivities,
        capa: capaActivities[0],
        ...(conditionalQtyPayload !== undefined
          ? { conditionalQty: conditionalQtyPayload }
          : {}),
        managerNotes,
      });
      setConditionalQtyById((prev) => {
        const next = { ...prev };
        delete next[record._id];
        return next;
      });
    } catch (err) {
      reportAlert(setError, err.message, 'NCR Review');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="iir-page" aria-label={isDrnMode ? 'DRN Details' : 'NCR CAPA & Review'}>
      <div className="iir-topbar">
        <button type="button" className="btn btn-ghost tm-btn-icon" onClick={onBack}>
          <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
          <span>{isDrnMode ? 'Back to DRN Register' : 'Back to NCR Register'}</span>
        </button>

        <div className="iir-topbar-right">
          <button
            type="button"
            className="btn btn-ghost tm-btn-icon"
            onClick={() =>
              isDrnMode ? downloadDrnPdfReport(record) : downloadNcrPdfReport(record)
            }
          >
            <FileDown size={15} strokeWidth={1.85} aria-hidden="true" />
            <span>{isDrnMode ? 'Download DRN (PDF)' : 'Download NCR (PDF)'}</span>
          </button>

          {!isDrnMode && record.drnNumber && (
            <button
              type="button"
              className="btn btn-ghost tm-btn-icon"
              onClick={() => downloadDrnPdfReport(record)}
            >
              <FileDown size={15} strokeWidth={1.85} aria-hidden="true" />
              <span>Download DRN (PDF)</span>
            </button>
          )}

          {onSwitchRegister && (isDrnMode || record.drnNumber) && (
            <button
              type="button"
              className="btn btn-ghost tm-btn-icon"
              onClick={onSwitchRegister}
            >
              <FileWarning size={15} strokeWidth={1.85} aria-hidden="true" />
              <span>{isDrnMode ? 'View in NCR Register' : 'View in DRN Register'}</span>
            </button>
          )}

          {record.taskId && onOpenLinkedIir && (
            <button
              type="button"
              className="btn btn-primary tm-btn-icon"
              onClick={() => onOpenLinkedIir(record.taskId)}
            >
              <ClipboardCheck size={15} strokeWidth={1.85} aria-hidden="true" />
              <span>Open Linked IIR</span>
            </button>
          )}
        </div>
      </div>

      <article className="iir-sheet">
        <header className="iir-sheet-header">
          <div className="iir-sheet-title-col">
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
              <span
                className={`kb-status-pill ${
                  record.grnClosed
                    ? 'kb-count-complete'
                    : awaitingNcrApproval || record.status === 'Review'
                      ? 'kb-count-review'
                      : 'kb-count-progress'
                }`}
              >
                <span>{record.status || 'Review'}</span>
              </span>
            </div>
            <h1>{pageTitle}</h1>
          </div>

          <div className="iir-sheet-owners">
            <div className="iir-owner-pair">
              <span className="iir-owner-label">Raised By</span>
              <strong>{record.createdByName || record.createdBy || 'QC Inspector'}</strong>
            </div>
            {record.reviewedByName && (
              <div className="iir-owner-pair">
                <span className="iir-owner-label">Reviewed By</span>
                <strong>{record.reviewedByName}</strong>
              </div>
            )}
            {canEditPartVendor && !editingDetails && (
              <button
                type="button"
                className="btn btn-ghost tm-btn-icon"
                style={{ height: '36px', alignSelf: 'center' }}
                onClick={() => {
                  setDetailError('');
                  setEditingDetails(true);
                }}
              >
                <Pencil size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>Edit Part / Vendor</span>
              </button>
            )}
          </div>
        </header>

        <div className="iir-ledger" aria-label="NCR Specification Ledger">
          <div className="iir-ledger-cell">
            <span className="iir-ledger-label">Part Name</span>
            <strong className="iir-ledger-value">{record.partName || '—'}</strong>
          </div>
          <div className="iir-ledger-cell">
            <span className="iir-ledger-label">Part Number</span>
            <strong className="iir-ledger-value">{record.partNumber || '—'}</strong>
          </div>
          <div className="iir-ledger-cell">
            <span className="iir-ledger-label">Vendor</span>
            <strong className="iir-ledger-value">{record.vendorName || '—'}</strong>
          </div>
          <div className="iir-ledger-cell">
            <span className="iir-ledger-label">GRN / Lot #</span>
            <strong className="iir-ledger-value">{record.grnNumber || '—'}</strong>
          </div>
          {record.deviationRef && (
            <div className="iir-ledger-cell is-ref">
              <span className="iir-ledger-label">Deviation Ref</span>
              <strong className="iir-ledger-value">{record.deviationRef}</strong>
            </div>
          )}
          <div className={`iir-ledger-cell ${record.grnClosed ? 'is-ref' : ''}`}>
            <span className="iir-ledger-label">GRN Status</span>
            <strong className="iir-ledger-value">
              {record.grnClosed ? 'Closed' : 'Open'}
            </strong>
          </div>
        </div>

        {editingDetails && (
          <section className="iir-band" aria-label="Edit Part and Vendor Details">
            <form
              className="ncr-edit-details-card"
              noValidate
              style={{ padding: '16px 18px' }}
              data-enter-skip-optional="false"
              onSubmit={handleSaveDetailSubmit}
              onKeyDown={(e) => handleFormEnterAdvance(e, { skipOptional: false })}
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
              <div className="ncr-edit-details-actions" style={{ marginTop: 4 }}>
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
          </section>
        )}

        <section className="iir-band" aria-label="Lot Quantity & Rejection Summary">
          {(() => {
            const condSummary = getConditionalApprovalSummary({ ncr: record });
            const inspAcc = condSummary.hasConditionalApproval
              ? condSummary.inspectorAcceptedQty
              : record.acceptedQty ?? 0;
            const inspRej = condSummary.hasConditionalApproval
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
                    {condSummary.hasConditionalApproval ? 'Inspector Accepted' : 'Accepted (IIR)'}
                  </span>
                  <strong>{inspAcc}</strong>
                </div>
                <div className="ncr-qty-chip is-fail">
                  <span>
                    {isDrnMode
                      ? 'Rejected (DRN)'
                      : condSummary.hasConditionalApproval
                        ? 'Inspector Rejected (NCR)'
                        : 'Rejected (NCR)'}
                  </span>
                  <strong>{inspRej}</strong>
                </div>
              </div>
            );
          })()}

          {Array.isArray(record.rejections) && record.rejections.length > 0 && (
            <div className="ncr-reasons-box" style={{ marginTop: 12 }}>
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
            <p className="ncr-remarks-line" style={{ marginTop: 10 }}>
              <strong>Inspector Remarks:</strong> {record.remarks}
            </p>
          )}
        </section>

        {getConditionalApprovalSummary({ ncr: record }).hasConditionalApproval && (
          <section className="iir-band iir-conditional-band" aria-label="QC Manager Conditional Approval">
            <ConditionalApprovalSection
              ncr={record}
              iirReport={{ iirNumber: record.iirNumber }}
              context="ncr"
              onOpenLinkedDoc={
                record.taskId && onOpenLinkedIir ? () => onOpenLinkedIir(record.taskId) : undefined
              }
            />
          </section>
        )}

        {canEditCapa ? (
          <section
            className="iir-band"
            aria-label="CAPA & Disposition"
            onKeyDown={(e) => handleFormEnterAdvance(e, { skipOptional: false })}
          >
            <div className="ncr-capa-panel" style={{ padding: '16px 18px', gap: 14 }}>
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
                onClick={() => {
                  setError('');
                  setCapaDrafts((prev) => addCapaDraftRow(prev, record));
                }}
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
                  {record.proposedDisposition ? ` · Proposed: ${record.proposedDisposition}` : ''}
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
                          onChange={(val) => {
                            setError('');
                            setCapaDrafts((prev) =>
                              updateCapaDraftRow(prev, record, idx, 'rejectionReason', val)
                            );
                          }}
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
                      onClick={() => {
                        setError('');
                        setCapaDrafts((prev) => removeCapaDraftRow(prev, record, idx));
                      }}
                    >
                      <Trash2 size={14} strokeWidth={1.75} />
                    </button>
                  </div>

                  <div className="ncr-capa-grid">
                    <div className="iir-cell-field">
                      <label htmlFor={`ncr-page-root-${record._id}-${idx}`}>Root Cause</label>
                      <input
                        id={`ncr-page-root-${record._id}-${idx}`}
                        type="text"
                        autoComplete="off"
                        placeholder="e.g. Tool wear during machining"
                        value={entry.rootCause || ''}
                        onChange={(e) => {
                          setError('');
                          setCapaDrafts((prev) =>
                            updateCapaDraftRow(prev, record, idx, 'rootCause', e.target.value)
                          );
                        }}
                      />
                    </div>

                    <div className="iir-cell-field">
                      <label htmlFor={`ncr-page-ca-${record._id}-${idx}`}>
                        Corrective Action *
                      </label>
                      <input
                        id={`ncr-page-ca-${record._id}-${idx}`}
                        type="text"
                        autoComplete="off"
                        placeholder="e.g. 100% sorting & re-machining / containment"
                        value={entry.correctiveAction || ''}
                        onChange={(e) => {
                          setError('');
                          setCapaDrafts((prev) =>
                            updateCapaDraftRow(prev, record, idx, 'correctiveAction', e.target.value)
                          );
                        }}
                      />
                    </div>

                    <div className="iir-cell-field">
                      <label htmlFor={`ncr-page-pa-${record._id}-${idx}`}>
                        Preventive Action
                      </label>
                      <input
                        id={`ncr-page-pa-${record._id}-${idx}`}
                        type="text"
                        autoComplete="off"
                        placeholder="e.g. Tool life check at 500 cycles & vendor SCAR"
                        value={entry.preventiveAction || ''}
                        onChange={(e) => {
                          setError('');
                          setCapaDrafts((prev) =>
                            updateCapaDraftRow(prev, record, idx, 'preventiveAction', e.target.value)
                          );
                        }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="ncr-capa-meta-row">
              <div className="iir-cell-field">
                <label htmlFor={`ncr-page-cond-qty-${record._id}`}>
                  Conditional Approval Qty (Adds to {record.iirNumber || 'Same IIR'} · Max{' '}
                  {record.rejectedQty ?? 0})
                </label>
                <input
                  id={`ncr-page-cond-qty-${record._id}`}
                  type="number"
                  min="1"
                  max={record.rejectedQty > 0 ? record.rejectedQty : undefined}
                  autoComplete="off"
                  placeholder={record.rejectedQty > 0 ? String(record.rejectedQty) : '0'}
                  value={conditionalQty}
                  onChange={(e) => {
                    setError('');
                    setConditionalQtyById((prev) => ({ ...prev, [record._id]: e.target.value }));
                  }}
                />
              </div>

              <div className="iir-cell-field">
                <label htmlFor={`ncr-page-notes-${record._id}`}>
                  {isManagerOrAdmin ? 'QC Manager Disposition Notes' : 'QC Engineer Notes'}
                </label>
                <input
                  id={`ncr-page-notes-${record._id}`}
                  type="text"
                  autoComplete="off"
                  aria-label={`Disposition notes for ${record.ncrNumber}`}
                  placeholder={
                    isManagerOrAdmin
                      ? 'QC Manager disposition notes / GRN closure comments...'
                      : 'Engineer investigation notes for QC Manager approval...'
                  }
                  value={managerNotes}
                  onChange={(e) =>
                    setNotesById((prev) => ({ ...prev, [record._id]: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="ncr-review-bar" style={{ paddingTop: 14, justifyContent: 'flex-end' }}>
              <div className="ncr-review-actions" style={{ justifyContent: 'flex-end' }}>
                {isManagerOrAdmin ? (
                  <>
                    {awaitingNcrApproval && (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary tm-btn-icon"
                          disabled={busy}
                          title={`Approve NCR (${record.proposedDisposition === 'DRN' ? 'Reject & Move to DRN' : record.proposedDisposition || 'Proceed'})`}
                          onClick={() => handleNcrAction('approve_ncr')}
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
                          onClick={() => handleNcrAction('return_to_engineer')}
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
                      onClick={() => handleNcrAction('move_to_drn')}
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
                        onClick={() => handleNcrAction('close_grn')}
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
                      onClick={() => handleNcrAction('conditionally_approved')}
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
                      onClick={() => handleNcrAction('move_to_drn')}
                    >
                      <FileWarning size={14} strokeWidth={1.85} aria-hidden="true" />
                      <span>{busy ? 'Submitting...' : 'Submit: Reject & Move to DRN'}</span>
                    </button>

                    <button
                      type="button"
                      className="btn ncr-btn-conditional tm-btn-icon"
                      disabled={busy || Number(record.rejectedQty || 0) <= 0}
                      title="Complete NCR and submit for QC Manager approval (Conditionally Approved)"
                      onClick={() => handleNcrAction('conditionally_approved')}
                    >
                      <CheckCircle2 size={14} strokeWidth={1.9} aria-hidden="true" />
                      <span>{busy ? 'Submitting...' : 'Submit: Conditionally Approved'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
            </div>
          </section>
        ) : (
          hasSavedCapa && (
            <section className="iir-band" aria-label="CAPA Details">
              <div className="ncr-capa-readonly" style={{ padding: '16px 18px' }}>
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
            </section>
          )
        )}

        {!canEditCapa && isManagerOrAdmin && awaitingGrnApproval && (
          <section className="iir-band" aria-label="DRN Approval & GRN Closure">
            <div className="iir-manager-review-panel">
              <div className="iir-manager-review-head">
                <ShieldCheck size={16} strokeWidth={1.85} aria-hidden="true" />
                <h3>
                  {isDrnMode || hasIssuedDrn
                    ? 'QC Manager DRN Verification & GRN Closure'
                    : 'QC Manager Verification & GRN Closure'}
                </h3>
              </div>

              {error && (
                <div className="auth-error" role="alert">
                  {error}
                </div>
              )}

              <div className="iir-cell-field">
                <label htmlFor={`drn-page-notes-${record._id}`}>
                  QC Manager Approval Notes
                </label>
                <input
                  id={`drn-page-notes-${record._id}`}
                  type="text"
                  autoComplete="off"
                  placeholder="Optional approval / GRN closure notes..."
                  disabled={busy}
                  value={managerNotes}
                  onChange={(e) =>
                    setNotesById((prev) => ({ ...prev, [record._id]: e.target.value }))
                  }
                />
              </div>

              <div className="ncr-review-bar" style={{ paddingTop: 10, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-primary tm-btn-icon"
                  disabled={busy}
                  title="Approve disposition and close linked GRN"
                  onClick={() => handleNcrAction('close_grn')}
                >
                  <CheckCircle2 size={14} strokeWidth={1.85} aria-hidden="true" />
                  <span>{busy ? 'Approving...' : 'Approve & Close GRN'}</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {record.reviewedByName && (
          <section className="iir-band" aria-label="Review Summary">
            <p className="ncr-reviewed-line" style={{ margin: 0 }}>
              <ShieldCheck size={14} strokeWidth={1.85} aria-hidden="true" />
              <span>
                {record.managerDecision || record.status} by{' '}
                <strong>{record.reviewedByName}</strong>
                {record.managerNotes ? ` — ${record.managerNotes}` : ''}
              </span>
            </p>
          </section>
        )}
      </article>
    </section>
  );
}
