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

  const finalAccepted = Number(report.acceptedQty ?? sourceNcr.acceptedQty ?? 0);
  const remainingRejected = Number(report.rejectedQty ?? sourceNcr.rejectedQty ?? 0);

  const hasSavedInspectorBaseline =
    (report.inspectorAcceptedQty !== null && report.inspectorAcceptedQty !== undefined) ||
    (sourceNcr.inspectorAcceptedQty !== null && sourceNcr.inspectorAcceptedQty !== undefined);

  const inspectorAccepted = hasSavedInspectorBaseline
    ? Number(report.inspectorAcceptedQty ?? sourceNcr.inspectorAcceptedQty ?? 0)
    : condQty > 0
      ? Math.max(0, finalAccepted - condQty)
      : finalAccepted;

  const inspectorRejected =
    report.inspectorRejectedQty !== null && report.inspectorRejectedQty !== undefined
      ? Number(report.inspectorRejectedQty)
      : sourceNcr.inspectorRejectedQty !== null && sourceNcr.inspectorRejectedQty !== undefined
        ? Number(sourceNcr.inspectorRejectedQty)
        : condQty > 0
          ? remainingRejected + condQty
          : remainingRejected;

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

  return {
    hasConditionalApproval: condQty > 0 || fallbackApprovals.length > 0,
    conditionallyApprovedQty: condQty,
    inspectorAcceptedQty: inspectorAccepted,
    inspectorRejectedQty: inspectorRejected,
    finalAcceptedQty: finalAccepted,
    remainingRejectedQty: remainingRejected,
    ncrNumber: report.ncrNumber || sourceNcr.ncrNumber || '',
    approvals: fallbackApprovals,
  };
}
