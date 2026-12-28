export const GRN_NUMBER_REGEX = /^GRN-\d{1,10}$/;

export function normalizeGrnNumber(value = '') {
  return String(value || '').trim().toUpperCase();
}

export function isValidGrnNumber(value = '') {
  const normalized = normalizeGrnNumber(value);
  return GRN_NUMBER_REGEX.test(normalized);
}

/**
 * Determine whether a task/NCR uses Production Order, Work Order, or GRN closure semantics
 * and provide consistent display labels across Approvals, Timelines, and Registers.
 */
export function getTaskReleaseMeta(record = {}) {
  const d = record?.details || {};
  const isWorkOrder =
    record?.subCategory === 'Sub - Assembly QC' ||
    Boolean(String(d.workOrderNumber || record?.workOrderNumber || '').trim());
  const isProdOrder =
    record?.category === 'Device Inspection' ||
    Boolean(String(d.productionOrderNumber || record?.productionOrderNumber || '').trim());

  if (isWorkOrder) {
    const refNumber = String(d.workOrderNumber || record?.grnNumber || '').trim();
    return {
      kind: 'work_order',
      isOrderBased: true,
      docType: 'Work Order',
      refLabel: 'Prod / Work Order',
      refNumber,
      approvalBadge: 'Work Order Approval',
      awaitingLabel: 'Awaiting Work Order Closure',
      closedLabel: 'Work Order Closed',
      openLabel: 'Work Order Open',
      closureHeading: 'Work Order Closure',
      readyText: 'Ready to Release Work Order',
      movedToDrnReadyText: 'DRN Registered · Ready for Work Order',
      movedToIirReadyText: 'Moved to IIR · Ready for Work Order',
      verifyBtnText: 'Verify Work Order',
      verifyBtnTitle: 'Verify IIR & NCR details before approving Work Order closure',
      modalTitlePrefix: 'Verify & Close Work Order',
      modalConfirmText: 'Approve & Close Work Order',
      notesLabel: 'Work Order Closure Notes (Optional)',
      notesPlaceholder: 'Optional Work Order closure notes after verification...',
    };
  }

  if (isProdOrder) {
    const refNumber = String(
      d.productionOrderNumber || d.workOrderNumber || record?.grnNumber || ''
    ).trim();
    return {
      kind: 'production_order',
      isOrderBased: true,
      docType: 'Production Order',
      refLabel: 'Production Order',
      refNumber,
      approvalBadge: 'Production Order Approval',
      awaitingLabel: 'Awaiting Prod Order Closure',
      closedLabel: 'Prod Order Closed',
      openLabel: 'Prod Order Open',
      closureHeading: 'Prod Order Closure',
      readyText: 'Ready to Release Prod Order',
      movedToDrnReadyText: 'DRN Registered · Ready for Prod Order',
      movedToIirReadyText: 'Moved to IIR · Ready for Prod Order',
      verifyBtnText: 'Verify Prod Order',
      verifyBtnTitle: 'Verify FIR & NCR details before approving Production Order closure',
      modalTitlePrefix: 'Verify & Close Prod Order',
      modalConfirmText: 'Approve & Close Prod Order',
      notesLabel: 'Production Order Closure Notes (Optional)',
      notesPlaceholder: 'Optional Production Order closure notes after verification...',
    };
  }

  const refNumber = String(d.grnNumber || d.poOrGrnNumber || record?.grnNumber || '').trim();
  return {
    kind: 'grn',
    isOrderBased: false,
    docType: 'GRN',
    refLabel: 'GRN / PO',
    refNumber,
    approvalBadge: 'GRN Approval',
    awaitingLabel: 'Awaiting GRN Closure',
    closedLabel: 'GRN Closed',
    openLabel: 'GRN Open',
    closureHeading: 'GRN Closure',
    readyText: 'Ready to Release GRN',
    movedToDrnReadyText: 'DRN Registered · Ready for GRN',
    movedToIirReadyText: 'Moved to IIR · Ready for GRN',
    verifyBtnText: 'Verify GRN',
    verifyBtnTitle: 'Verify IIR & NCR details before approving GRN closure',
    modalTitlePrefix: 'Verify & Close GRN',
    modalConfirmText: 'Approve & Close GRN',
    notesLabel: 'GRN Closure Notes (Optional)',
    notesPlaceholder: 'Optional GRN closure notes after verification...',
  };
}

export function getApprovalsReleaseTabMeta(tasks = []) {
  const candidates = Array.isArray(tasks)
    ? tasks.filter((t) => Boolean(t?.iirNumber || t?.iirReport))
    : [];
  if (candidates.length === 0) {
    return {
      tabLabel: '1. GRN / Order Approvals',
      searchToken: 'GRN / Order',
      emptyPending: 'No inspection records awaiting closure.',
      emptyClosed: 'No closed records match your search.',
    };
  }

  let hasGrn = false;
  let hasWorkOrder = false;
  let hasProdOrder = false;
  for (const t of candidates) {
    const meta = getTaskReleaseMeta(t);
    if (meta.kind === 'work_order') hasWorkOrder = true;
    else if (meta.kind === 'production_order') hasProdOrder = true;
    else hasGrn = true;
  }

  if (!hasGrn && (hasWorkOrder || hasProdOrder)) {
    const tabLabel =
      hasWorkOrder && hasProdOrder
        ? '1. Prod / Work Order Approvals'
        : hasProdOrder
          ? '1. Production Order Approvals'
          : '1. Work Order Approvals';
    const noun =
      hasWorkOrder && hasProdOrder
        ? 'Production / Work Order'
        : hasProdOrder
          ? 'Production Order'
          : 'Work Order';
    return {
      tabLabel,
      searchToken: noun,
      emptyPending: `No inspection records awaiting ${noun} approval / closure.`,
      emptyClosed: `No closed ${noun} records match your search.`,
    };
  }

  if (hasGrn && (hasWorkOrder || hasProdOrder)) {
    return {
      tabLabel: '1. GRN / Order Approvals',
      searchToken: 'GRN / Work Order',
      emptyPending: 'No inspection records awaiting GRN or Production/Work Order closure.',
      emptyClosed: 'No closed GRN or Order records match your search.',
    };
  }

  return {
    tabLabel: '1. GRN Approvals',
    searchToken: 'GRN',
    emptyPending: 'No inspection records awaiting GRN approval / closure.',
    emptyClosed: 'No closed GRN records match your search.',
  };
}

/**
 * Determine whether a task belongs in the GRN / Order Register.
 * Covers GRN-based Inward lots, Sub-Assembly Work Orders, and Device Production Orders.
 */
export function isOrderOrGrnRegisterTask(task) {
  if (!task) return false;
  const d = task.details || {};
  const hasGrnRef = Boolean(String(d.grnNumber || d.poOrGrnNumber || '').trim());
  const hasOrderRef = Boolean(
    String(d.workOrderNumber || d.productionOrderNumber || '').trim()
  );
  const grnClosed = Boolean(task.iirReport?.grnClosed);
  const hasStarted = Boolean(task.iirNumber || task.iirReport);
  return (
    hasGrnRef ||
    hasOrderRef ||
    grnClosed ||
    ((task.category === 'Inward Inspection' || task.category === 'Device Inspection') &&
      hasStarted)
  );
}
