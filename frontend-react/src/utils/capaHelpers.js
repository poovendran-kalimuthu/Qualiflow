export function createEmptyCapaRow(rejectionReason = '') {
  return {
    rejectionReason: String(rejectionReason || ''),
    rootCause: '',
    correctiveAction: '',
    preventiveAction: '',
  };
}

export function normalizeCapaRow(entry = {}) {
  return {
    rejectionReason: String(entry?.rejectionReason ?? ''),
    rootCause: String(entry?.rootCause ?? ''),
    correctiveAction: String(entry?.correctiveAction ?? ''),
    preventiveAction: String(entry?.preventiveAction ?? ''),
  };
}

export function isCapaRowFilled(row) {
  if (!row) return false;
  return Boolean(
    String(row.rootCause || '').trim() ||
      String(row.correctiveAction || '').trim() ||
      String(row.preventiveAction || '').trim()
  );
}

/**
 * Returns saved non-empty CAPA activities from an NCR/DRN record,
 * falling back to legacy single-object `record.capa` when needed.
 */
export function getSavedCapaActivities(record) {
  if (!record) return [];
  if (Array.isArray(record.capaActivities) && record.capaActivities.length > 0) {
    const cleaned = record.capaActivities.map(normalizeCapaRow).filter(isCapaRowFilled);
    if (cleaned.length > 0) return cleaned;
  }
  if (record.capa && isCapaRowFilled(record.capa)) {
    return [normalizeCapaRow(record.capa)];
  }
  return [];
}

/**
 * Resolves editable CAPA activity rows for an NCR detail modal,
 * seeding with one empty row when no CAPA exists yet.
 */
export function getCapaDraftRows(record, capaDrafts = {}) {
  if (!record) return [createEmptyCapaRow()];
  const draft = capaDrafts[record._id];
  if (Array.isArray(draft) && draft.length > 0) {
    return draft.map(normalizeCapaRow);
  }
  const saved = getSavedCapaActivities(record);
  return saved.length > 0 ? saved : [createEmptyCapaRow()];
}

export function serializeCapaPayload(rows = []) {
  return rows
    .map((entry) => ({
      rejectionReason: String(entry?.rejectionReason ?? '').trim(),
      rootCause: String(entry?.rootCause ?? '').trim(),
      correctiveAction: String(entry?.correctiveAction ?? '').trim(),
      preventiveAction: String(entry?.preventiveAction ?? '').trim(),
    }))
    .filter(isCapaRowFilled);
}

export function formatCapaSummary(record) {
  const list = getSavedCapaActivities(record);
  if (list.length === 0) return '';
  return list
    .map((item) => item.correctiveAction || item.rootCause || item.preventiveAction)
    .filter(Boolean)
    .join(' | ');
}

export function updateCapaDraftRow(prevDrafts, record, rowIdx, field, value) {
  const current = getCapaDraftRows(record, prevDrafts);
  return {
    ...prevDrafts,
    [record._id]: current.map((row, idx) => (idx === rowIdx ? { ...row, [field]: value } : row)),
  };
}

export function addCapaDraftRow(prevDrafts, record) {
  const current = getCapaDraftRows(record, prevDrafts);
  return {
    ...prevDrafts,
    [record._id]: [...current, createEmptyCapaRow()],
  };
}

export function removeCapaDraftRow(prevDrafts, record, rowIdx) {
  const current = getCapaDraftRows(record, prevDrafts);
  if (current.length <= 1) return prevDrafts;
  return {
    ...prevDrafts,
    [record._id]: current.filter((_, idx) => idx !== rowIdx),
  };
}

export function getConditionalQtyInput(record, qtyDraftMap = {}) {
  if (!record) return '';
  if (qtyDraftMap[record._id] !== undefined) return qtyDraftMap[record._id];
  return record.rejectedQty > 0 ? String(record.rejectedQty) : '';
}

export function validateConditionalQty(record, qtyDraftMap = {}) {
  const raw = getConditionalQtyInput(record, qtyDraftMap);
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { error: 'Enter a valid Conditionally Approved Qty greater than 0.' };
  }
  if (record?.rejectedQty > 0 && parsed > record.rejectedQty) {
    return {
      error: `Conditionally Approved Qty (${parsed}) cannot exceed Rejected Qty (${record.rejectedQty}).`,
    };
  }
  return { qty: parsed };
}
