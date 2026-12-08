import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { downloadDrnPdfReport, downloadNcrPdfReport } from '../utils/iirPdfReport.js';
import { QualityRecordCard } from './QualityRecordCard.jsx';
import { notifyError } from '../utils/toastBus.js';
import {
  addCapaDraftRow,
  formatCapaSummary,
  getCapaDraftRows,
  getConditionalQtyInput,
  removeCapaDraftRow,
  serializeCapaPayload,
  updateCapaDraftRow,
  validateConditionalQty,
} from '../utils/capaHelpers.js';

const NCR_STATUS_FILTERS = [
  'All',
  'Review',
  'Pending Approval',
  'DRN Issued',
  'Conditionally Approved',
  'Accepted with Deviation',
  'Closed',
];

export default function NcrPanel({
  items = [],
  currentUser,
  loading = false,
  onReviewNcr,
  onOpenLinkedIir,
  onOpenDrns,
  onOpenNcrReview,
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [openMenuId, setOpenMenuId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [capaDrafts, setCapaDrafts] = useState({});
  const [notesById, setNotesById] = useState({});
  const [deviationRefsById, setDeviationRefsById] = useState({});
  const [conditionalQtyById, setConditionalQtyById] = useState({});
  const [errorById, setErrorById] = useState({});
  const [busyId, setBusyId] = useState('');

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

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
      if (item.category && item.category !== 'Inward Inspection') return false;
      if (statusFilter !== 'All' && item.status !== statusFilter) return false;
      if (!term) return true;
      return (
        (item.ncrNumber || '').toLowerCase().includes(term) ||
        (item.drnNumber || '').toLowerCase().includes(term) ||
        (item.iirNumber || '').toLowerCase().includes(term) ||
        (item.taskCode || '').toLowerCase().includes(term) ||
        (item.partName || '').toLowerCase().includes(term) ||
        (item.vendorName || '').toLowerCase().includes(term) ||
        (item.capa?.rootCause || '').toLowerCase().includes(term) ||
        (item.capa?.correctiveAction || '').toLowerCase().includes(term) ||
        formatCapaSummary(item).toLowerCase().includes(term) ||
        (item.rejections || []).some(
          (r) =>
            (r.reason || '').toLowerCase().includes(term) ||
            (r.observedMeasurement || '').toLowerCase().includes(term)
        )
      );
    });
  }, [items, search, statusFilter]);

  const selectedRecord = useMemo(
    () => items.find((item) => item._id === selectedId) || null,
    [items, selectedId]
  );

  const reviewPendingCount = items.filter((item) =>
    ['Review', 'Pending Approval'].includes(item.status)
  ).length;

  function updateCapaField(ncr, rowIdx, field, value) {
    if (!ncr) return;
    setErrorById((prev) => ({ ...prev, [ncr._id]: '' }));
    setCapaDrafts((prev) => updateCapaDraftRow(prev, ncr, rowIdx, field, value));
  }

  function addCapaRow(ncr) {
    if (!ncr) return;
    setErrorById((prev) => ({ ...prev, [ncr._id]: '' }));
    setCapaDrafts((prev) => addCapaDraftRow(prev, ncr));
  }

  function removeCapaRow(ncr, rowIdx) {
    if (!ncr) return;
    setErrorById((prev) => ({ ...prev, [ncr._id]: '' }));
    setCapaDrafts((prev) => removeCapaDraftRow(prev, ncr, rowIdx));
  }

  async function handleNcrAction(ncr, action) {
    if (!ncr || !onReviewNcr || busyId) return;
    const rawRows = getCapaDraftRows(ncr, capaDrafts);
    const capaActivities = serializeCapaPayload(rawRows);

    if (
      !['close_grn', 'return_to_engineer', 'approve_ncr'].includes(action) &&
      capaActivities.length === 0
    ) {
      const msg =
        action === 'save_capa'
          ? 'Enter Root Cause, Corrective Action, or Preventive Action to save CAPA.'
          : 'Add CAPA details before registering DRN, moving to IIR, or approving disposition.';
      setErrorById((prev) => ({
        ...prev,
        [ncr._id]: msg,
      }));
      notifyError(msg, 'CAPA Required');
      return;
    }

    let conditionalQtyPayload;
    if (action === 'conditionally_approved') {
      const check = validateConditionalQty(ncr, conditionalQtyById);
      if (check.error) {
        setErrorById((prev) => ({ ...prev, [ncr._id]: check.error }));
        notifyError(check.error, 'Conditional Quantity');
        return;
      }
      conditionalQtyPayload = check.qty;
    }

    setErrorById((prev) => ({ ...prev, [ncr._id]: '' }));
    setBusyId(ncr._id);
    try {
      await onReviewNcr(ncr._id, {
        action,
        capaActivities,
        capa: capaActivities[0],
        ...(conditionalQtyPayload !== undefined
          ? { conditionalQty: conditionalQtyPayload }
          : {}),
        managerNotes: notesById[ncr._id] ?? ncr.managerNotes ?? '',
        deviationRef: deviationRefsById[ncr._id] ?? ncr.deviationRef ?? '',
      });
      setConditionalQtyById((prev) => {
        const next = { ...prev };
        delete next[ncr._id];
        return next;
      });
    } catch (err) {
      setErrorById((prev) => ({ ...prev, [ncr._id]: err.message }));
      notifyError(err.message, 'NCR Action Failed');
    } finally {
      setBusyId('');
    }
  }

  return (
    <section className="panel" aria-label="NCR Register">
      <div className="panel-header ncr-header-bar">
        <div>
          <div className="iir-band-title">
            <h2>Non-Conformance Reports (NCR)</h2>
            <span className="iir-count-tag">{items.length}</span>
            {reviewPendingCount > 0 && (
              <span className="iir-balance-pill is-warn">
                {reviewPendingCount} pending QC Manager review
              </span>
            )}
          </div>
          <p className="panel-subtitle">
            QC Engineers add CAPA and submit completed NCRs for approval. QC Managers approve NCR
            dispositions, release IIR/DRN, or close GRNs.
          </p>
        </div>

        <div className="kb-header-right">
          {loading && <SyncStatusBadge label="Syncing NCRs..." />}

          <div className="kb-search-box">
            <span className="kb-search-icon" aria-hidden="true">
              <Search size={15} strokeWidth={1.75} />
            </span>
            <input
              type="search"
              autoComplete="off"
              aria-label="Search NCRs"
              placeholder="Search NCR, DRN, IIR, CAPA..."
              value={search}
              disabled={loading}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="ncr-filter-row" role="tablist" aria-label="Filter NCRs by status">
        {NCR_STATUS_FILTERS.map((st) => {
          const active = statusFilter === st;
          const count =
            st === 'All' ? items.length : items.filter((item) => item.status === st).length;
          return (
            <button
              key={st}
              type="button"
              role="tab"
              aria-selected={active}
              className={`ncr-filter-tab ${active ? 'is-active' : ''}`}
              onClick={() => setStatusFilter(st)}
            >
              <span>{st}</span>
              <span className="ncr-filter-count">{count}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <TasksSkeletonGrid count={6} label="Loading NCRs" />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span>
            {search.trim() || statusFilter !== 'All'
              ? 'No NCR records match your current filter.'
              : 'No Non-Conformance Reports created yet. Any rejected quantity on an IIR automatically creates an NCR here.'}
          </span>
        </div>
      ) : (
        <div className="kb-cards-grid section-transition">
          {filtered.map((ncr) => (
            <QualityRecordCard
              key={ncr._id}
              mode="ncr"
              record={ncr}
              isManagerOrAdmin={isManagerOrAdmin}
              canWorkNcr={canWorkNcr}
              menuOpen={openMenuId === ncr._id}
              onToggleMenu={(id) => setOpenMenuId((prev) => (prev === id ? '' : id))}
              onCloseMenu={() => setOpenMenuId('')}
              onOpenDetail={(item) => (onOpenNcrReview ? onOpenNcrReview(item) : setSelectedId(item._id))}
              onDownloadPrimaryPdf={downloadNcrPdfReport}
              onDownloadDrnPdf={downloadDrnPdfReport}
              onOpenLinkedIir={onOpenLinkedIir}
              onSwitchRegister={onOpenDrns}
            />
          ))}
        </div>
      )}

    </section>
  );
}
