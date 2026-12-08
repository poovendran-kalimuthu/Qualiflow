export function getConditionalApprovalSummary({ iirReport, ncr } = {}) {
  const report = iirReport || {};
  const sourceNcr = ncr || {};

  const condQty = Math.max(
    0,
    Number(report.conditionallyApprovedQty ?? sourceNcr.conditionallyApprovedQty ?? 0)
  );
  const rawList =
    Array.isArray(report.conditionalApprovals) && report.conditionalApprovals.length > 0
      ? report.conditionalApprovals
      : Array.isArray(sourceNcr.conditionalApprovals) && sourceNcr.conditionalApprovals.length > 0
        ? sourceNcr.conditionalApprovals
        : [];

  const drnNumber = String(report.drnNumber || sourceNcr.drnNumber || '').trim();
  const deviationRef = String(report.deviationRef || sourceNcr.deviationRef || '').trim();
  const dispositionPath = String(sourceNcr.dispositionPath || '').trim();
  const ncrStatus = String(sourceNcr.status || '').trim();
  const hasDrnIssued =
    Boolean(drnNumber) ||
    Number(report.rejectedToDrnQty ?? sourceNcr.rejectedToDrnQty ?? 0) > 0 ||
    dispositionPath === 'DRN' ||
    ncrStatus === 'DRN Issued';

  const rejectedToDrnQty = Math.max(
    0,
    Number(
      report.rejectedToDrnQty ??
        sourceNcr.rejectedToDrnQty ??
        (hasDrnIssued ? report.rejectedQty ?? sourceNcr.rejectedQty ?? 0 : 0)
    )
  );

  const finalAccepted = Number(report.acceptedQty ?? sourceNcr.acceptedQty ?? 0);
  const rawCurrentRejected = Number(report.rejectedQty ?? sourceNcr.rejectedQty ?? 0);
  const isDeviationClosed =
    dispositionPath === 'Accepted with Deviation' ||
    ncrStatus === 'Accepted with Deviation' ||
    report.postNcrDisposition === 'Accepted with Deviation';
  const isMovedToIir =
    dispositionPath === 'Approved' ||
    ncrStatus === 'Approved' ||
    report.postNcrDisposition === 'Moved to IIR (Accepted)';

  const remainingRejected =
    hasDrnIssued || isDeviationClosed || isMovedToIir ? 0 : Math.max(0, rawCurrentRejected);

  const hasSavedInspectorBaseline =
    (report.inspectorAcceptedQty !== null && report.inspectorAcceptedQty !== undefined) ||
    (sourceNcr.inspectorAcceptedQty !== null && sourceNcr.inspectorAcceptedQty !== undefined);

  const rawActions =
    Array.isArray(report.postNcrActions) && report.postNcrActions.length > 0
      ? report.postNcrActions
      : Array.isArray(sourceNcr.postNcrActions) && sourceNcr.postNcrActions.length > 0
        ? sourceNcr.postNcrActions
        : [];

  const devQtyFromActions = rawActions
    .filter((a) => a?.type === 'accept_with_deviation')
    .reduce((sum, a) => sum + Math.max(0, Number(a?.qty || 0)), 0);
  const moveIirQtyFromActions = rawActions
    .filter((a) => a?.type === 'approve_to_iir')
    .reduce((sum, a) => sum + Math.max(0, Number(a?.qty || 0)), 0);

  const inspectorRejected =
    report.inspectorRejectedQty !== null && report.inspectorRejectedQty !== undefined
      ? Number(report.inspectorRejectedQty)
      : sourceNcr.inspectorRejectedQty !== null && sourceNcr.inspectorRejectedQty !== undefined
        ? Number(sourceNcr.inspectorRejectedQty)
        : condQty > 0 || hasDrnIssued
          ? remainingRejected + condQty + rejectedToDrnQty
          : rawCurrentRejected;

  const inspectorAccepted = hasSavedInspectorBaseline
    ? Number(report.inspectorAcceptedQty ?? sourceNcr.inspectorAcceptedQty ?? 0)
    : condQty > 0 || isDeviationClosed || isMovedToIir
      ? Math.max(
          0,
          finalAccepted - condQty - devQtyFromActions - moveIirQtyFromActions
        )
      : finalAccepted;

  const inspectorDisposition = String(
    report.inspectorDisposition || report.disposition || ''
  ).trim();

  const postNcrDisposition = String(
    report.postNcrDisposition ||
      (hasDrnIssued
        ? condQty > 0
          ? 'Conditionally Approved + DRN Issued'
          : 'DRN Issued'
        : isDeviationClosed
          ? 'Accepted with Deviation'
          : isMovedToIir
            ? 'Moved to IIR (Accepted)'
            : condQty > 0
              ? 'Conditionally Approved'
              : '')
  ).trim();

  const fallbackApprovals =
    rawList.length === 0 && condQty > 0
      ? [
          {
            qty: condQty,
            ncrNumber: report.ncrNumber || sourceNcr.ncrNumber || '',
            approvedBy: report.reviewedBy || sourceNcr.reviewedBy || '',
            approvedByName:
              report.reviewedByName || sourceNcr.reviewedByName || 'QC Manager',
            approvedAt: report.reviewedAt || sourceNcr.reviewedAt || null,
            notes: report.managerReviewNotes || sourceNcr.managerNotes || '',
          },
        ]
      : rawList;

  const ncrRef = report.ncrNumber || sourceNcr.ncrNumber || '';

  let events = rawActions.map((entry) => {
    const isDrn = entry?.type === 'move_to_drn';
    const isDev = entry?.type === 'accept_with_deviation';
    const isMoveIir = entry?.type === 'approve_to_iir';
    return {
      type: entry?.type || 'conditional_approve',
      label: entry?.label || 'QC Manager Decision',
      qty: Math.max(0, Number(entry?.qty || 0)),
      docNumber: entry?.docNumber || '',
      ncrNumber: entry?.ncrNumber || ncrRef,
      actorName: entry?.actorName || report.reviewedByName || sourceNcr.reviewedByName || 'QC Manager',
      actedAt: entry?.actedAt || report.reviewedAt || sourceNcr.reviewedAt || null,
      notes: entry?.notes || '',
      tone: isDrn ? 'fail' : isDev || isMoveIir ? 'info' : 'pass',
    };
  });

  if (events.length === 0) {
    events = fallbackApprovals.map((entry) => ({
      type: 'conditional_approve',
      label: 'Conditionally Approved',
      qty: Math.max(0, Number(entry?.qty || 0)),
      docNumber: report.iirNumber || ncrRef,
      ncrNumber: entry?.ncrNumber || ncrRef,
      actorName: entry?.approvedByName || 'QC Manager',
      actedAt: entry?.approvedAt || null,
      notes: entry?.notes || '',
      tone: 'pass',
    }));
    if (hasDrnIssued) {
      events.push({
        type: 'move_to_drn',
        label: 'Rejected & Moved to DRN',
        qty: rejectedToDrnQty,
        docNumber: drnNumber,
        ncrNumber: ncrRef,
        actorName: report.reviewedByName || sourceNcr.reviewedByName || 'QC Manager',
        actedAt: report.reviewedAt || sourceNcr.reviewedAt || null,
        notes: report.managerReviewNotes || sourceNcr.managerNotes || '',
        tone: 'fail',
      });
    } else if (isDeviationClosed) {
      events.push({
        type: 'accept_with_deviation',
        label: deviationRef
          ? `Accepted with Deviation (${deviationRef})`
          : 'Accepted with Deviation',
        qty: Math.max(0, inspectorRejected - condQty),
        docNumber: deviationRef || ncrRef,
        ncrNumber: ncrRef,
        actorName: report.reviewedByName || sourceNcr.reviewedByName || 'QC Manager',
        actedAt: report.reviewedAt || sourceNcr.reviewedAt || null,
        notes: report.managerReviewNotes || sourceNcr.managerNotes || '',
        tone: 'info',
      });
    } else if (isMovedToIir) {
      events.push({
        type: 'approve_to_iir',
        label: 'Moved to IIR (All Accepted)',
        qty: Math.max(0, inspectorRejected - condQty),
        docNumber: report.iirNumber || 'IIR',
        ncrNumber: ncrRef,
        actorName: report.reviewedByName || sourceNcr.reviewedByName || 'QC Manager',
        actedAt: report.reviewedAt || sourceNcr.reviewedAt || null,
        notes: report.managerReviewNotes || sourceNcr.managerNotes || '',
        tone: 'pass',
      });
    }
  }

  const hasConditionalApproval = condQty > 0 || fallbackApprovals.length > 0;
  const hasPostNcrDecision =
    hasConditionalApproval ||
    hasDrnIssued ||
    isDeviationClosed ||
    isMovedToIir ||
    events.length > 0;

  return {
    hasConditionalApproval,
    hasPostNcrDecision,
    hasDrnIssued,
    isDeviationClosed,
    isMovedToIir,
    conditionallyApprovedQty: condQty,
    rejectedToDrnQty,
    deviationAcceptedQty:
      devQtyFromActions > 0
        ? devQtyFromActions
        : isDeviationClosed
          ? Math.max(0, inspectorRejected - condQty - rejectedToDrnQty)
          : 0,
    movedToIirQty:
      moveIirQtyFromActions > 0
        ? moveIirQtyFromActions
        : isMovedToIir
          ? Math.max(0, inspectorRejected - condQty - rejectedToDrnQty)
          : 0,
    inspectorAcceptedQty: inspectorAccepted,
    inspectorRejectedQty: inspectorRejected,
    inspectorDisposition,
    postNcrDisposition,
    finalAcceptedQty: finalAccepted,
    remainingRejectedQty: remainingRejected,
    ncrNumber: ncrRef,
    drnNumber,
    deviationRef,
    approvals: fallbackApprovals,
    events,
  };
}
