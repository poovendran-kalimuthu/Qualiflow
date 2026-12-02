import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { downloadDrnPdfReport, downloadNcrPdfReport } from '../utils/iirPdfReport.js';
import { QualityRecordCard, QualityRecordDetailModal } from './QualityRecordCard.jsx';

const NCR_STATUS_FILTERS = [
  'All',
  'Review',
  'DRN Issued',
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
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [openMenuId, setOpenMenuId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [capaDrafts, setCapaDrafts] = useState({});
  const [notesById, setNotesById] = useState({});
  const [deviationRefsById, setDeviationRefsById] = useState({});
  const [errorById, setErrorById] = useState({});
  const [busyId, setBusyId] = useState('');

  const isManagerOrAdmin = ['QC Manager', 'Administration'].includes(currentUser?.role);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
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
        (item.rejections || []).some((r) => (r.reason || '').toLowerCase().includes(term))
      );
    });
  }, [items, search, statusFilter]);

  const selectedRecord = useMemo(
    () => items.find((item) => item._id === selectedId) || null,
    [items, selectedId]
  );

  const reviewPendingCount = items.filter((item) => item.status === 'Review').length;

  function getCapaState(ncr) {
    if (!ncr) return { rootCause: '', correctiveAction: '', preventiveAction: '' };
    const draft = capaDrafts[ncr._id];
    return {
      rootCause: draft?.rootCause ?? ncr.capa?.rootCause ?? '',
      correctiveAction: draft?.correctiveAction ?? ncr.capa?.correctiveAction ?? '',
      preventiveAction: draft?.preventiveAction ?? ncr.capa?.preventiveAction ?? '',
    };
  }

  function updateCapaField(ncr, field, value) {
    if (!ncr) return;
    setErrorById((prev) => ({ ...prev, [ncr._id]: '' }));
    setCapaDrafts((prev) => ({
      ...prev,
      [ncr._id]: {
        ...getCapaState(ncr),
        [field]: value,
      },
    }));
  }

  async function handleNcrAction(ncr, action) {
    if (!ncr || !onReviewNcr || busyId) return;
    const capa = getCapaState(ncr);
    const hasCapa =
      Boolean(capa.rootCause.trim()) ||
      Boolean(capa.correctiveAction.trim()) ||
      Boolean(capa.preventiveAction.trim());

    if (!hasCapa) {
      setErrorById((prev) => ({
        ...prev,
        [ncr._id]:
          action === 'save_capa'
            ? 'Enter Root Cause, Corrective Action, or Preventive Action to save CAPA.'
            : 'Add CAPA details before moving to DRN or Accepting with Deviation.',
      }));
      return;
    }

    setErrorById((prev) => ({ ...prev, [ncr._id]: '' }));
    setBusyId(ncr._id);
    try {
      await onReviewNcr(ncr._id, {
        action,
        capa,
        managerNotes: notesById[ncr._id] ?? ncr.managerNotes ?? '',
        deviationRef: deviationRefsById[ncr._id] ?? ncr.deviationRef ?? '',
      });
    } catch (err) {
      setErrorById((prev) => ({ ...prev, [ncr._id]: err.message }));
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
            QC Manager can add CAPA on any NCR and either move it to DRN or Accept with Deviation
            to close the GRN.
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
              menuOpen={openMenuId === ncr._id}
              onToggleMenu={(id) => setOpenMenuId((prev) => (prev === id ? '' : id))}
              onCloseMenu={() => setOpenMenuId('')}
              onOpenDetail={(item) => setSelectedId(item._id)}
              onDownloadPrimaryPdf={downloadNcrPdfReport}
              onDownloadDrnPdf={downloadDrnPdfReport}
              onOpenLinkedIir={onOpenLinkedIir}
              onSwitchRegister={onOpenDrns}
            />
          ))}
        </div>
      )}

      <QualityRecordDetailModal
        mode="ncr"
        record={selectedRecord}
        isManagerOrAdmin={isManagerOrAdmin}
        capa={getCapaState(selectedRecord)}
        deviationRef={
          selectedRecord ? deviationRefsById[selectedRecord._id] ?? selectedRecord.deviationRef ?? '' : ''
        }
        managerNotes={
          selectedRecord ? notesById[selectedRecord._id] ?? selectedRecord.managerNotes ?? '' : ''
        }
        error={selectedRecord ? errorById[selectedRecord._id] || '' : ''}
        busy={Boolean(selectedRecord && busyId === selectedRecord._id)}
        onClose={() => setSelectedId('')}
        onChangeCapa={(field, value) => updateCapaField(selectedRecord, field, value)}
        onChangeDeviationRef={(value) => {
          if (!selectedRecord) return;
          setDeviationRefsById((prev) => ({ ...prev, [selectedRecord._id]: value }));
        }}
        onChangeManagerNotes={(value) => {
          if (!selectedRecord) return;
          setNotesById((prev) => ({ ...prev, [selectedRecord._id]: value }));
        }}
        onNcrAction={(action) => handleNcrAction(selectedRecord, action)}
        onDownloadPrimaryPdf={downloadNcrPdfReport}
        onDownloadDrnPdf={downloadDrnPdfReport}
        onOpenLinkedIir={onOpenLinkedIir}
        onSwitchRegister={onOpenDrns}
      />
    </section>
  );
}
