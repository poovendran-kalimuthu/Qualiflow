import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import { downloadDrnPdfReport } from '../utils/iirPdfReport.js';
import { QualityRecordCard, QualityRecordDetailModal } from './QualityRecordCard.jsx';

export default function DrnPanel({
  items = [],
  loading = false,
  onOpenLinkedIir,
  onOpenNcrRegister,
}) {
  const [search, setSearch] = useState('');
  const [openMenuId, setOpenMenuId] = useState('');
  const [selectedId, setSelectedId] = useState('');

  const drnItems = useMemo(
    () => items.filter((item) => Boolean(item.drnNumber) || item.status === 'DRN Issued'),
    [items]
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return drnItems;
    return drnItems.filter(
      (item) =>
        (item.drnNumber || '').toLowerCase().includes(term) ||
        (item.ncrNumber || '').toLowerCase().includes(term) ||
        (item.iirNumber || '').toLowerCase().includes(term) ||
        (item.taskCode || '').toLowerCase().includes(term) ||
        (item.partName || '').toLowerCase().includes(term) ||
        (item.partNumber || '').toLowerCase().includes(term) ||
        (item.vendorName || '').toLowerCase().includes(term) ||
        (item.grnNumber || '').toLowerCase().includes(term) ||
        (item.rejections || []).some(
          (r) =>
            (r.reason || '').toLowerCase().includes(term) ||
            (r.observedMeasurement || '').toLowerCase().includes(term)
        )
    );
  }, [drnItems, search]);

  const selectedRecord = useMemo(
    () => drnItems.find((item) => item._id === selectedId) || null,
    [drnItems, selectedId]
  );

  return (
    <section className="panel" aria-label="DRN Register">
      <div className="panel-header ncr-header-bar">
        <div>
          <div className="iir-band-title">
            <h2>Discrepant / Rejection Notes (DRN)</h2>
            <span className="iir-count-tag">{drnItems.length}</span>
          </div>
          <p className="panel-subtitle">
            Formal DRN records issued by the QC Manager from reviewed NCRs with CAPA and GRN
            closure.
          </p>
        </div>

        <div className="kb-header-right">
          {loading && <SyncStatusBadge label="Syncing DRNs..." />}

          <div className="kb-search-box">
            <span className="kb-search-icon" aria-hidden="true">
              <Search size={15} strokeWidth={1.75} />
            </span>
            <input
              type="search"
              autoComplete="off"
              aria-label="Search DRNs"
              placeholder="Search DRN, NCR, IIR, vendor..."
              value={search}
              disabled={loading}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {loading ? (
        <TasksSkeletonGrid count={6} label="Loading DRNs" />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span>
            {search.trim()
              ? 'No DRN records match your search.'
              : 'No DRNs issued yet. Add CAPA on an NCR in NCR Register and click "Move to DRN & Close GRN" to issue one.'}
          </span>
        </div>
      ) : (
        <div className="kb-cards-grid section-transition">
          {filtered.map((drn) => (
            <QualityRecordCard
              key={drn._id}
              mode="drn"
              record={drn}
              menuOpen={openMenuId === drn._id}
              onToggleMenu={(id) => setOpenMenuId((prev) => (prev === id ? '' : id))}
              onCloseMenu={() => setOpenMenuId('')}
              onOpenDetail={(item) => setSelectedId(item._id)}
              onDownloadPrimaryPdf={downloadDrnPdfReport}
              onOpenLinkedIir={onOpenLinkedIir}
              onSwitchRegister={onOpenNcrRegister}
            />
          ))}
        </div>
      )}

      <QualityRecordDetailModal
        mode="drn"
        record={selectedRecord}
        onClose={() => setSelectedId('')}
        onDownloadPrimaryPdf={downloadDrnPdfReport}
        onOpenLinkedIir={onOpenLinkedIir}
        onSwitchRegister={onOpenNcrRegister}
      />
    </section>
  );
}
