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
import { confirmAction } from '../utils/confirmBus.js';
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
  const [editingCapaOnly, setEditingCapaOnly] = useState(false);
  const [editingDrn, setEditingDrn] = useState(false);
  const [drnEditDraft, setDrnEditDraft] = useState({
    partName: '',
    partNumber: '',
    vendorName: '',
    grnNumber: '',
    invoiceNumber: '',
    poNumber: '',
    rejectionReason: '',
    managerNotes: '',
  });
  const [drnEditError, setDrnEditError] = useState('');
  const [savingDrn, setSavingDrn] = useState(false);
  const [drnConfirmDraft, setDrnConfirmDraft] = useState({
    partName: '',
    partNumber: '',
    vendorName: '',
    invoiceNumber: '',
    poNumber: '',
    rejectionReason: '',
    detailsConfirmed: false,
  });

  useEffect(() => {
    setEditingDetails(false);
    setDetailError('');
    setEditingDrn(false);
    setDrnEditError('');
    setError('');
    setDetailDraft({
      partName: record?.partName || '',
      partNumber: record?.partNumber || '',
      vendorName: record?.vendorName || '',
    });
    const joinedRejectionReasons = Array.isArray(record?.rejections)
      ? record.rejections
          .map((r) => String(r?.reason || '').trim())
          .filter(Boolean)
          .join('; ')
      : '';
    const resolvedRejectionReason =
      record?.drnApprovalConfirmation?.rejectionReason ||
      joinedRejectionReasons ||
      record?.remarks ||
      '';
    const resolvedInvoiceNumber =
      record?.drnApprovalConfirmation?.invoiceNumber || record?.invoiceNumber || '';
    const resolvedPoNumber =
      record?.drnApprovalConfirmation?.poNumber || record?.poNumber || '';
    setDrnEditDraft({
      partName: record?.drnApprovalConfirmation?.partName || record?.partName || '',
      partNumber: record?.drnApprovalConfirmation?.partNumber || record?.partNumber || '',
      vendorName: record?.drnApprovalConfirmation?.vendorName || record?.vendorName || '',
      grnNumber: record?.grnNumber || '',
      invoiceNumber: resolvedInvoiceNumber,
      poNumber: resolvedPoNumber,
      rejectionReason: resolvedRejectionReason,
      managerNotes: record?.managerNotes || '',
    });
    setDrnConfirmDraft({
      partName: record?.drnApprovalConfirmation?.partName || record?.partName || '',
      partNumber: record?.drnApprovalConfirmation?.partNumber || record?.partNumber || '',
      vendorName: record?.drnApprovalConfirmation?.vendorName || record?.vendorName || '',
      invoiceNumber: resolvedInvoiceNumber,
      poNumber: resolvedPoNumber,
      rejectionReason: resolvedRejectionReason,
      detailsConfirmed: Boolean(record?.drnApprovalConfirmation?.confirmedAt),
    });
    if (record?._id) {
      setConditionalQtyById((prev) => {
        if (prev[record._id] === undefined) return prev;
        const next = { ...prev };
        delete next[record._id];
        return next;
      });
    }
  }, [
    record?._id,
    record?.partName,
    record?.partNumber,
    record?.vendorName,
    record?.rejectedQty,
    record?.drnStatus,
    record?.updatedAt,
  ]);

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

  const isQcManager = currentUser?.role === 'QC Manager';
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
  const isDrnApproved = record.drnStatus === 'Approved' || Boolean(record.grnClosed);
  const awaitingDrnApproval = (isDrnMode || hasIssuedDrn) && !isDrnApproved;
  const isNcrEligibleCategory = !record.category || record.category === 'Inward Inspection';
  const hasRemainingRejected = Number(record.rejectedQty || 0) > 0;
  const canEditCapa =
    !isDrnMode && canWorkNcr && !record.grnClosed && !hasIssuedDrn && hasRemainingRejected;
  const canEditPartVendor = !isDrnMode && canWorkNcr && Boolean(onReviewNcr);
  const canEditDrn =
    isDrnMode &&
    isManagerOrAdmin &&
    hasIssuedDrn &&
    isNcrEligibleCategory &&
    Boolean(onReviewNcr);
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

  async function handleSaveDrnSubmit(e) {
    e.preventDefault();
    setDrnEditError('');
    const partName = String(drnEditDraft.partName || '').trim();
    const partNumber = String(drnEditDraft.partNumber || '').trim();
    const vendorName = String(drnEditDraft.vendorName || '').trim();
    const grnNumber = String(drnEditDraft.grnNumber || '').trim();
    const invoiceNumber = String(drnEditDraft.invoiceNumber || '').trim();
    const poNumber = String(drnEditDraft.poNumber || '').trim();
    const rejectionReason = String(drnEditDraft.rejectionReason || '').trim();
    const nextManagerNotes = String(drnEditDraft.managerNotes || '').trim();

    if (!partName) {
      reportAlert(setDrnEditError, 'Part Name is required.', 'Edit DRN');
      document.getElementById(`drn-edit-part-name-${record._id}`)?.focus();
      return;
    }
    if (!partNumber) {
      reportAlert(setDrnEditError, 'Part No is required.', 'Edit DRN');
      document.getElementById(`drn-edit-part-no-${record._id}`)?.focus();
      return;
    }
    if (!vendorName) {
      reportAlert(setDrnEditError, 'Vendor Name is required.', 'Edit DRN');
      document.getElementById(`drn-edit-vendor-${record._id}`)?.focus();
      return;
    }
    if (!rejectionReason) {
      reportAlert(setDrnEditError, 'Rejection Reason is required.', 'Edit DRN');
      document.getElementById(`drn-edit-reason-${record._id}`)?.focus();
      return;
    }

    setSavingDrn(true);
    try {
      await onReviewNcr?.(record._id, {
        action: 'update_drn',
        partName,
        partNumber,
        vendorName,
        grnNumber,
        invoiceNumber,
        poNumber,
        rejectionReason,
        managerNotes: nextManagerNotes,
      });
      setEditingDrn(false);
    } catch (err) {
      reportAlert(setDrnEditError, err.message || 'Failed to save DRN updates.', 'Edit DRN');
    } finally {
      setSavingDrn(false);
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

    if (action !== 'save_capa') {
      const actionLabels = {
        move_to_drn: {
          title: 'Reject & Move to DRN',
          message: 'Reject remaining quantity and move this NCR to DRN Approvals?',
          confirmLabel: 'Move to DRN',
          tone: 'danger',
        },
        approve_to_iir: {
          title: 'Approve & Move to IIR',
          message: 'Approve and move this NCR back to IIR (pending GRN closure)?',
          confirmLabel: 'Move to IIR',
          tone: 'primary',
        },
        conditionally_approved: {
          title: 'Conditionally Approve Quantity',
          message: `Conditionally approve ${conditionalQtyPayload} pcs on this NCR?`,
          confirmLabel: 'Conditionally Approve',
          tone: 'primary',
        },
        accept_with_deviation: {
          title: 'Accept with Deviation',
          message: 'Accept this NCR lot with deviation?',
          confirmLabel: 'Accept with Deviation',
          tone: 'warn',
        },
        return_to_engineer: {
          title: 'Return NCR to Engineer',
          message: 'Return this NCR to the QC Engineer for CAPA revision?',
          confirmLabel: 'Return to Engineer',
          tone: 'warn',
        },
        close_grn: {
          title: 'Approve & Close GRN',
          message: 'Approve this disposition and close the linked GRN / Work Order?',
          confirmLabel: 'Approve & Close',
          tone: 'primary',
        },
        approve_ncr: {
          title: 'Approve NCR',
          message: 'Approve this Engineer-submitted NCR disposition?',
          confirmLabel: 'Approve NCR',
          tone: 'primary',
        },
      };
      const cfg = actionLabels[action] || {
        title: 'Confirm NCR Action',
        message: 'Proceed with this NCR action?',
        confirmLabel: 'Confirm',
        tone: 'primary',
      };
      const confirmed = await confirmAction(cfg);
      if (!confirmed) return;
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
      if (action === 'save_capa') {
        setEditingCapaOnly(false);
      }
    } catch (err) {
      reportAlert(setError, err.message, 'NCR Review');
    } finally {
      setBusy(false);
    }
  }

  async function handleDrnApproveSubmit(e) {
    e?.preventDefault?.();
    if (!onReviewNcr || busy) return;
    const partName = String(drnConfirmDraft.partName || '').trim();
    const partNumber = String(drnConfirmDraft.partNumber || '').trim();
    const vendorName = String(drnConfirmDraft.vendorName || '').trim();
    const invoiceNumber = String(drnConfirmDraft.invoiceNumber || '').trim();
    const poNumber = String(drnConfirmDraft.poNumber || '').trim();
    const rejectionReason = String(drnConfirmDraft.rejectionReason || '').trim();

    if (!partName) {
      reportAlert(setError, 'Confirm / enter the correct Part Name before approving DRN.', 'DRN Verification');
      document.getElementById(`drn-confirm-part-name-${record._id}`)?.focus();
      return;
    }
    if (!partNumber) {
      reportAlert(setError, 'Confirm / enter the correct Part No before approving DRN.', 'DRN Verification');
      document.getElementById(`drn-confirm-part-no-${record._id}`)?.focus();
      return;
    }
    if (!vendorName) {
      reportAlert(setError, 'Confirm / enter the correct Vendor Name before approving DRN.', 'DRN Verification');
      document.getElementById(`drn-confirm-vendor-${record._id}`)?.focus();
      return;
    }
    if (!invoiceNumber) {
      reportAlert(setError, 'Enter the Invoice Number before approving DRN.', 'DRN Verification');
      document.getElementById(`drn-confirm-invoice-${record._id}`)?.focus();
      return;
    }
    if (!poNumber) {
      reportAlert(setError, 'Enter the PO Number before approving DRN.', 'DRN Verification');
      document.getElementById(`drn-confirm-po-${record._id}`)?.focus();
      return;
    }
    if (!rejectionReason) {
      reportAlert(setError, 'Confirm / enter the Rejection Reason before approving DRN.', 'DRN Verification');
      document.getElementById(`drn-confirm-reason-${record._id}`)?.focus();
      return;
    }
    if (!drnConfirmDraft.detailsConfirmed) {
      reportAlert(
        setError,
        'Tick the confirmation checkbox verifying Part Name, Part No, Vendor Name, Invoice No, PO No, and Rejection Reason.',
        'DRN Verification'
      );
      document.getElementById(`drn-confirm-checkbox-${record._id}`)?.focus();
      return;
    }

    const confirmed = await confirmAction({
      title: 'Approve DRN',
      message: `Confirm and approve DRN (${record.drnNumber || 'DRN'}) for ${partName} (${partNumber})?`,
      confirmLabel: 'Approve DRN',
      tone: 'primary',
    });
    if (!confirmed) return;

    setError('');
    setBusy(true);
    try {
      await onReviewNcr(record._id, {
        action: 'approve_drn',
        partName,
        partNumber,
        vendorName,
        invoiceNumber,
        poNumber,
        rejectionReason,
        detailsConfirmed: true,
        managerNotes,
      });
    } catch (err) {
      reportAlert(setError, err.message, 'DRN Approval');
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
            {canEditDrn && !editingDrn && (
              <button
                id={`drn-edit-btn-${record._id}`}
                type="button"
                className="btn btn-ghost tm-btn-icon"
                style={{ height: '36px', alignSelf: 'center' }}
                onClick={() => {
                  setDrnEditError('');
                  setEditingDrn(true);
                }}
              >
                <Pencil size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>Edit DRN</span>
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
            <span className="iir-ledger-label">
              {record.subCategory === 'Sub - Assembly QC'
                ? 'Prod / Work Order #'
                : 'GRN / Lot #'}
            </span>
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

        {editingDrn && (
          <section className="iir-band" aria-label="Edit DRN Details">
            <form
              className="ncr-edit-details-card"
              noValidate
              style={{ padding: '16px 18px' }}
              data-enter-skip-optional="false"
              onSubmit={handleSaveDrnSubmit}
              onKeyDown={(e) => handleFormEnterAdvance(e, { skipOptional: false })}
            >
              <div className="ncr-capa-head">
                <div className="iir-manager-review-head">
                  <Pencil size={15} strokeWidth={1.85} aria-hidden="true" />
                  <h3>Edit DRN Details ({record.drnNumber || 'DRN'})</h3>
                </div>
              </div>

              {drnEditError && (
                <div className="auth-error" role="alert" style={{ marginBottom: 10 }}>
                  {drnEditError}
                </div>
              )}

              <div
                className="ncr-edit-details-grid"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 12,
                  marginBottom: 12,
                }}
              >
                <div className="iir-cell-field">
                  <label htmlFor={`drn-edit-part-name-${record._id}`}>Part Name *</label>
                  <input
                    id={`drn-edit-part-name-${record._id}`}
                    type="text"
                    autoComplete="off"
                    disabled={savingDrn}
                    value={drnEditDraft.partName}
                    onChange={(e) =>
                      setDrnEditDraft((prev) => ({ ...prev, partName: e.target.value }))
                    }
                    placeholder="Part Name"
                    required
                  />
                </div>
                <div className="iir-cell-field">
                  <label htmlFor={`drn-edit-part-no-${record._id}`}>Part No *</label>
                  <input
                    id={`drn-edit-part-no-${record._id}`}
                    type="text"
                    autoComplete="off"
                    disabled={savingDrn}
                    value={drnEditDraft.partNumber}
                    onChange={(e) =>
                      setDrnEditDraft((prev) => ({ ...prev, partNumber: e.target.value }))
                    }
                    placeholder="Part No"
                    required
                  />
                </div>
                <div className="iir-cell-field">
                  <label htmlFor={`drn-edit-vendor-${record._id}`}>Vendor Name *</label>
                  <input
                    id={`drn-edit-vendor-${record._id}`}
                    type="text"
                    autoComplete="off"
                    disabled={savingDrn}
                    value={drnEditDraft.vendorName}
                    onChange={(e) =>
                      setDrnEditDraft((prev) => ({ ...prev, vendorName: e.target.value }))
                    }
                    placeholder="Vendor Name"
                    required
                  />
                </div>
              </div>

              <div
                className="ncr-edit-details-grid"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 12,
                  marginBottom: 14,
                }}
              >
                <div className="iir-cell-field">
                  <label htmlFor={`drn-edit-grn-${record._id}`}>
                    {record.subCategory === 'Sub - Assembly QC' ? 'Prod / Work Order #' : 'GRN / Lot #'}
                  </label>
                  <input
                    id={`drn-edit-grn-${record._id}`}
                    type="text"
                    autoComplete="off"
                    disabled={savingDrn}
                    value={drnEditDraft.grnNumber}
                    onChange={(e) =>
                      setDrnEditDraft((prev) => ({ ...prev, grnNumber: e.target.value }))
                    }
                    placeholder="GRN / Lot #"
                  />
                </div>
                <div className="iir-cell-field">
                  <label htmlFor={`drn-edit-reason-${record._id}`}>Rejection Reason *</label>
                  <input
                    id={`drn-edit-reason-${record._id}`}
                    type="text"
                    autoComplete="off"
                    disabled={savingDrn}
                    value={drnEditDraft.rejectionReason}
                    onChange={(e) =>
                      setDrnEditDraft((prev) => ({ ...prev, rejectionReason: e.target.value }))
                    }
                    placeholder="Rejection Reason"
                    required
                  />
                </div>
                <div className="iir-cell-field">
                  <label htmlFor={`drn-edit-notes-${record._id}`}>QC Manager Notes</label>
                  <input
                    id={`drn-edit-notes-${record._id}`}
                    type="text"
                    autoComplete="off"
                    disabled={savingDrn}
                    value={drnEditDraft.managerNotes}
                    onChange={(e) =>
                      setDrnEditDraft((prev) => ({ ...prev, managerNotes: e.target.value }))
                    }
                    placeholder="Optional manager notes"
                  />
                </div>
              </div>

              <div
                className="ncr-edit-details-grid"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 12,
                  marginBottom: 14,
                }}
              >
                <div className="iir-cell-field">
                  <label htmlFor={`drn-edit-invoice-${record._id}`}>Invoice Number</label>
                  <input
                    id={`drn-edit-invoice-${record._id}`}
                    type="text"
                    autoComplete="off"
                    disabled={savingDrn}
                    value={drnEditDraft.invoiceNumber}
                    onChange={(e) =>
                      setDrnEditDraft((prev) => ({ ...prev, invoiceNumber: e.target.value }))
                    }
                    placeholder="Invoice Number"
                  />
                </div>
                <div className="iir-cell-field">
                  <label htmlFor={`drn-edit-po-${record._id}`}>PO Number</label>
                  <input
                    id={`drn-edit-po-${record._id}`}
                    type="text"
                    autoComplete="off"
                    disabled={savingDrn}
                    value={drnEditDraft.poNumber}
                    onChange={(e) =>
                      setDrnEditDraft((prev) => ({ ...prev, poNumber: e.target.value }))
                    }
                    placeholder="PO Number"
                  />
                </div>
              </div>

              <div className="ncr-review-bar" style={{ justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={savingDrn}
                  onClick={() => {
                    setEditingDrn(false);
                    setDrnEditError('');
                  }}
                >
                  Cancel
                </button>
                <button
                  id={`drn-save-edit-btn-${record._id}`}
                  type="submit"
                  className="btn btn-primary tm-btn-icon"
                  disabled={savingDrn}
                >
                  <Save size={14} strokeWidth={1.85} aria-hidden="true" />
                  <span>{savingDrn ? 'Saving DRN...' : 'Save DRN'}</span>
                </button>
              </div>
            </form>
          </section>
        )}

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

        {getConditionalApprovalSummary({ ncr: record }).hasPostNcrDecision && (
          <section className="iir-band iir-conditional-band" aria-label="QC Manager Post-NCR Decision">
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

                    {awaitingGrnApproval && isQcManager && (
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
          (hasSavedCapa || (isQcManager && !isDrnMode && Boolean(onReviewNcr))) && (
            <section className="iir-band" aria-label="CAPA Details">
              <div className="ncr-capa-readonly" style={{ padding: '16px 18px' }}>
              <div className="ncr-capa-head">
                <div className="iir-manager-review-head">
                  <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
                  <h3>{isDrnMode ? 'CAPA Records' : 'CAPA Details'}</h3>
                  <span className="iir-count-tag">{savedCapaList.length}</span>
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  {record.capa?.addedByName && (
                    <span className="iir-reviewed-meta">Added by {record.capa.addedByName}</span>
                  )}
                  {isQcManager && !isDrnMode && Boolean(onReviewNcr) && !editingCapaOnly && (
                    <button
                      type="button"
                      className="btn btn-ghost tm-btn-icon"
                      style={{ height: 30, padding: '0 10px', fontSize: '0.78rem' }}
                      onClick={() => {
                        setError('');
                        setEditingCapaOnly(true);
                      }}
                    >
                      <Pencil size={13} strokeWidth={1.85} aria-hidden="true" />
                      <span>Edit CAPA</span>
                    </button>
                  )}
                </div>
              </div>

              {editingCapaOnly && isQcManager && !isDrnMode ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 10 }}>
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
                                id={`ncr-qc-edit-link-${record._id}-${idx}`}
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
                            <label htmlFor={`ncr-qc-root-${record._id}-${idx}`}>Root Cause</label>
                            <input
                              id={`ncr-qc-root-${record._id}-${idx}`}
                              type="text"
                              autoComplete="off"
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
                            <label htmlFor={`ncr-qc-ca-${record._id}-${idx}`}>Corrective Action</label>
                            <input
                              id={`ncr-qc-ca-${record._id}-${idx}`}
                              type="text"
                              autoComplete="off"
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
                            <label htmlFor={`ncr-qc-pa-${record._id}-${idx}`}>Preventive Action</label>
                            <input
                              id={`ncr-qc-pa-${record._id}-${idx}`}
                              type="text"
                              autoComplete="off"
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

                  <div className="ncr-review-bar" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-ghost tm-btn-icon"
                      disabled={busy}
                      onClick={() => {
                        setError('');
                        setCapaDrafts((prev) => addCapaDraftRow(prev, record));
                      }}
                    >
                      <Plus size={14} strokeWidth={2} aria-hidden="true" />
                      <span>Add CAPA Activity</span>
                    </button>

                    <div style={{ display: 'inline-flex', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={busy}
                        onClick={() => {
                          setError('');
                          setEditingCapaOnly(false);
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary tm-btn-icon"
                        disabled={busy}
                        onClick={() => handleNcrAction('save_capa')}
                      >
                        <Save size={14} strokeWidth={1.85} aria-hidden="true" />
                        <span>{busy ? 'Saving...' : 'Save CAPA'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : savedCapaList.length === 0 ? (
                <div className="empty-state" style={{ padding: '12px 0' }}>
                  <span>No CAPA activities recorded yet. Click Edit CAPA to add.</span>
                </div>
              ) : (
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
              )}
              </div>
            </section>
          )
        )}

        {record.drnApprovalConfirmation?.confirmedAt && (
          <section className="iir-band" aria-label="DRN Approval Confirmation">
            <div className="iir-manager-review-panel" style={{ borderColor: '#bbf7d0', background: '#f0fdf4' }}>
              <div className="iir-manager-review-head" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={16} strokeWidth={1.9} aria-hidden="true" style={{ color: '#15803d' }} />
                  <h3>DRN Confirmed &amp; Approved by QC Manager</h3>
                  <span className="iir-balance-pill is-valid">
                    Confirmed by {record.drnApprovalConfirmation.confirmedByName || record.drnApprovedByName || 'QC Manager'}
                  </span>
                </div>
                {canEditDrn && !editingDrn && (
                  <button
                    type="button"
                    className="btn btn-ghost tm-btn-icon"
                    style={{ height: '32px' }}
                    onClick={() => {
                      setDrnEditError('');
                      setEditingDrn(true);
                    }}
                  >
                    <Pencil size={13} strokeWidth={1.85} aria-hidden="true" />
                    <span>Edit DRN</span>
                  </button>
                )}
              </div>
              <div className="iir-ledger" style={{ marginTop: 8 }}>
                <div className="iir-ledger-cell is-ref">
                  <span className="iir-ledger-label">Confirmed Part Name</span>
                  <strong className="iir-ledger-value">{record.drnApprovalConfirmation.partName}</strong>
                </div>
                <div className="iir-ledger-cell is-ref">
                  <span className="iir-ledger-label">Confirmed Part No</span>
                  <strong className="iir-ledger-value">{record.drnApprovalConfirmation.partNumber}</strong>
                </div>
                <div className="iir-ledger-cell is-ref">
                  <span className="iir-ledger-label">Confirmed Vendor Name</span>
                  <strong className="iir-ledger-value">{record.drnApprovalConfirmation.vendorName}</strong>
                </div>
                <div className="iir-ledger-cell is-ref">
                  <span className="iir-ledger-label">Confirmed Rejection Reason</span>
                  <strong className="iir-ledger-value">{record.drnApprovalConfirmation.rejectionReason}</strong>
                </div>
                {(record.drnApprovalConfirmation.invoiceNumber || record.invoiceNumber) && (
                  <div className="iir-ledger-cell is-ref">
                    <span className="iir-ledger-label">Confirmed Invoice No</span>
                    <strong className="iir-ledger-value">
                      {record.drnApprovalConfirmation.invoiceNumber || record.invoiceNumber}
                    </strong>
                  </div>
                )}
                {(record.drnApprovalConfirmation.poNumber || record.poNumber) && (
                  <div className="iir-ledger-cell is-ref">
                    <span className="iir-ledger-label">Confirmed PO No</span>
                    <strong className="iir-ledger-value">
                      {record.drnApprovalConfirmation.poNumber || record.poNumber}
                    </strong>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {!isDrnMode && awaitingDrnApproval && (
          <section className="iir-band" aria-label="Moved to DRN Approvals">
            <div className="notice-info" role="status" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <span>
                <strong>Moved to DRN ({record.drnNumber || 'Issued'}):</strong> This rejected
                quantity is routed to <strong>Approvals → 5. DRN Approvals</strong> for QC Manager
                verification &amp; approval (Correct Part Name, Part No, Vendor Name, Rejection
                Reason).
              </span>
              {typeof onSwitchRegister === 'function' && (
                <button
                  type="button"
                  className="btn btn-ghost tm-btn-icon"
                  onClick={onSwitchRegister}
                >
                  <span>Open DRN Register</span>
                </button>
              )}
            </div>
          </section>
        )}

        {isDrnMode && !isManagerOrAdmin && awaitingDrnApproval && (
          <section className="iir-band" aria-label="DRN Pending QC Manager Approval">
            <div className="notice-info" role="status">
              <span>
                <strong>QC Manager DRN Approval Required:</strong> DRN ({record.drnNumber || 'Issued'})
                is awaiting QC Manager verification &amp; confirmation of Correct Part Name, Part
                No, Vendor Name, and Rejection Reason.
              </span>
            </div>
          </section>
        )}

        {!canEditCapa &&
          isManagerOrAdmin &&
          isDrnApproved &&
          !record.grnClosed && (
            <section className="iir-band" aria-label="Ready in GRN Approvals">
              <div className="notice-info" role="status">
                <span>
                  <strong>DRN Approved ({record.drnNumber || 'DRN'}):</strong> Reflected in{' '}
                  <strong>Approvals → 2. GRN / Order Approvals</strong> for QC Manager GRN
                  verification &amp; closure.
                </span>
              </div>
            </section>
          )}

        {!canEditCapa &&
          isManagerOrAdmin &&
          ((isDrnMode && awaitingDrnApproval) ||
            (!isDrnApproved && !awaitingDrnApproval && awaitingGrnApproval)) && (
          <section className="iir-band" aria-label="DRN Approval & GRN Closure">
            <div className="iir-manager-review-panel">
              <div className="iir-manager-review-head">
                <ShieldCheck size={16} strokeWidth={1.85} aria-hidden="true" />
                <h3>
                  {awaitingDrnApproval
                    ? 'QC Manager DRN Verification & Approval'
                    : isDrnMode || hasIssuedDrn
                      ? 'QC Manager DRN Verification & GRN Closure'
                      : 'QC Manager Verification & GRN Closure'}
                </h3>
              </div>

              {error && (
                <div className="auth-error" role="alert">
                  {error}
                </div>
              )}

              {isDrnMode && awaitingDrnApproval && isNcrEligibleCategory ? (
                <form onSubmit={handleDrnApproveSubmit} noValidate>
                  <div
                    className="ncr-edit-details-grid"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 12,
                      marginBottom: 12,
                    }}
                  >
                    <div className="iir-cell-field">
                      <label htmlFor={`drn-confirm-part-name-${record._id}`}>
                        Correct Part Name *
                      </label>
                      <input
                        id={`drn-confirm-part-name-${record._id}`}
                        type="text"
                        autoComplete="off"
                        disabled={busy}
                        value={drnConfirmDraft.partName}
                        onChange={(e) =>
                          setDrnConfirmDraft((prev) => ({ ...prev, partName: e.target.value }))
                        }
                        placeholder="Confirm Part Name"
                        required
                      />
                    </div>
                    <div className="iir-cell-field">
                      <label htmlFor={`drn-confirm-part-no-${record._id}`}>
                        Correct Part No *
                      </label>
                      <input
                        id={`drn-confirm-part-no-${record._id}`}
                        type="text"
                        autoComplete="off"
                        disabled={busy}
                        value={drnConfirmDraft.partNumber}
                        onChange={(e) =>
                          setDrnConfirmDraft((prev) => ({ ...prev, partNumber: e.target.value }))
                        }
                        placeholder="Confirm Part No"
                        required
                      />
                    </div>
                    <div className="iir-cell-field">
                      <label htmlFor={`drn-confirm-vendor-${record._id}`}>
                        Correct Vendor Name *
                      </label>
                      <input
                        id={`drn-confirm-vendor-${record._id}`}
                        type="text"
                        autoComplete="off"
                        disabled={busy}
                        value={drnConfirmDraft.vendorName}
                        onChange={(e) =>
                          setDrnConfirmDraft((prev) => ({ ...prev, vendorName: e.target.value }))
                        }
                        placeholder="Confirm Vendor Name"
                        required
                      />
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: 12,
                      marginBottom: 12,
                    }}
                  >
                    <div className="iir-cell-field">
                      <label htmlFor={`drn-confirm-invoice-${record._id}`}>
                        Invoice Number *
                      </label>
                      <input
                        id={`drn-confirm-invoice-${record._id}`}
                        type="text"
                        autoComplete="off"
                        disabled={busy}
                        value={drnConfirmDraft.invoiceNumber}
                        onChange={(e) =>
                          setDrnConfirmDraft((prev) => ({
                            ...prev,
                            invoiceNumber: e.target.value,
                          }))
                        }
                        placeholder="Enter Invoice Number"
                        required
                      />
                    </div>
                    <div className="iir-cell-field">
                      <label htmlFor={`drn-confirm-po-${record._id}`}>
                        PO Number *
                      </label>
                      <input
                        id={`drn-confirm-po-${record._id}`}
                        type="text"
                        autoComplete="off"
                        disabled={busy}
                        value={drnConfirmDraft.poNumber}
                        onChange={(e) =>
                          setDrnConfirmDraft((prev) => ({
                            ...prev,
                            poNumber: e.target.value,
                          }))
                        }
                        placeholder="Enter PO Number"
                        required
                      />
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: 12,
                      marginBottom: 14,
                    }}
                  >
                    <div className="iir-cell-field">
                      <label htmlFor={`drn-confirm-reason-${record._id}`}>
                        Confirmed Rejection Reason *
                      </label>
                      <input
                        id={`drn-confirm-reason-${record._id}`}
                        type="text"
                        autoComplete="off"
                        disabled={busy}
                        value={drnConfirmDraft.rejectionReason}
                        onChange={(e) =>
                          setDrnConfirmDraft((prev) => ({
                            ...prev,
                            rejectionReason: e.target.value,
                          }))
                        }
                        placeholder="Confirm Rejection Reason"
                        required
                      />
                    </div>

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
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 12,
                      paddingTop: 4,
                    }}
                  >
                    <label
                      htmlFor={`drn-confirm-checkbox-${record._id}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '10px 14px',
                        borderRadius: 10,
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        fontSize: '0.84rem',
                        fontWeight: 500,
                        color: '#1e293b',
                        cursor: 'pointer',
                        flex: '1 1 360px',
                      }}
                    >
                      <input
                        id={`drn-confirm-checkbox-${record._id}`}
                        type="checkbox"
                        disabled={busy}
                        checked={drnConfirmDraft.detailsConfirmed}
                        style={{
                          width: 17,
                          height: 17,
                          minWidth: 17,
                          maxWidth: 17,
                          padding: 0,
                          margin: 0,
                          flexShrink: 0,
                          accentColor: '#0f172a',
                          cursor: 'pointer',
                        }}
                        onChange={(e) =>
                          setDrnConfirmDraft((prev) => ({
                            ...prev,
                            detailsConfirmed: e.target.checked,
                          }))
                        }
                      />
                      <span>
                        Confirmed by QC Manager: Correct Part Name, Part No, Vendor Name, Invoice
                        Number, PO Number, and Rejection Reason are verified.
                      </span>
                    </label>

                    <button
                      id={`drn-approve-btn-${record._id}`}
                      type="submit"
                      className="btn btn-primary tm-btn-icon"
                      disabled={busy}
                      title="Confirm details and approve DRN (moves to GRN Approvals for GRN verification)"
                    >
                      <CheckCircle2 size={14} strokeWidth={1.85} aria-hidden="true" />
                      <span>{busy ? 'Approving DRN...' : 'Approve DRN'}</span>
                    </button>
                  </div>
                </form>
              ) : (
                <>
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

                  {isQcManager ? (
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
                  ) : (
                    <div className="notice-info" style={{ marginTop: 10 }}>
                      Only a <strong>QC Manager</strong> can approve and close the GRN.
                    </div>
                  )}
                </>
              )}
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
