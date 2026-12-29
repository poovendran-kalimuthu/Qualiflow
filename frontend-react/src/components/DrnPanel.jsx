import { useEffect, useMemo, useState } from 'react';
import { FileX2, Search } from 'lucide-react';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';
import {
  REGISTER_PAGE_SIZE,
  RegisterPagination,
  useRealtimeRegisterSync,
} from './RegisterPagination.jsx';
import { downloadDrnPdfReport } from '../utils/iirPdfReport.js';
import { QualityRecordCard } from './QualityRecordCard.jsx';

export default function DrnPanel({
  items = [],
  loading = false,
  syncing = false,
  onSync,
  onOpenLinkedIir,
  onOpenNcrRegister,
  onOpenDrnReview,
}) {
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [openMenuId, setOpenMenuId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const { isSyncing, triggerSync } = useRealtimeRegisterSync(onSync);

  const drnItems = useMemo(
    () =>
      items.filter(
        (item) =>
          (Boolean(item.drnNumber) || item.status === 'DRN Issued') &&
          (!item.category || item.category === 'Inward Inspection')
      ),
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

  useEffect(() => {
    setCurrentPage(1);
  }, [search]);

  const paginatedItems = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filtered.length / REGISTER_PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * REGISTER_PAGE_SIZE;
    return filtered.slice(start, start + REGISTER_PAGE_SIZE);
  }, [filtered, currentPage]);

  const selectedRecord = useMemo(
    () => drnItems.find((item) => item._id === selectedId) || null,
    [drnItems, selectedId]
  );

  return (
    <section className="kb-shell" aria-label="DRN Register">
      <div className="tm-sticky-header">
        <div className="kb-header-bar" style={{ marginBottom: 0, paddingBottom: 0, borderBottom: 'none' }}>
          <div className="kb-brand-title">
            <span className="kb-brand-square" aria-hidden="true">
              <FileX2 size={18} strokeWidth={2} color="#ffffff" />
            </span>
            <div className="tm-header-copy">
              <div className="tm-header-title-row">
                <h1>Delivery Rejection Notes (DRN)</h1>
                <span className="tm-header-count-pill">{drnItems.length}</span>
                {(loading || syncing || isSyncing) && (
                  <SyncStatusBadge label="Syncing..." />
                )}
              </div>
              <p className="tm-header-subtitle">
                Formal DRN records issued by the QC Manager from reviewed NCRs with CAPA and GRN
                closure.
              </p>
            </div>
          </div>

          <div className="kb-header-right">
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
      </div>

      {loading || isSyncing ? (
        <TasksSkeletonGrid count={6} label="Loading DRNs" />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span>
            {search.trim()
              ? 'No DRN records match your search.'
              : 'No DRNs issued yet. Add CAPA on an Inward Inspection NCR in NCR Register and click "Reject & Move to DRN" to issue one.'}
          </span>
        </div>
      ) : (
        <div className="kb-cards-grid section-transition">
          {paginatedItems.map((drn) => (
            <QualityRecordCard
              key={drn._id}
              mode="drn"
              record={drn}
              menuOpen={openMenuId === drn._id}
              onToggleMenu={(id) => setOpenMenuId((prev) => (prev === id ? '' : id))}
              onCloseMenu={() => setOpenMenuId('')}
              onOpenDetail={(item) => (onOpenDrnReview ? onOpenDrnReview(item) : setSelectedId(item._id))}
              onDownloadPrimaryPdf={downloadDrnPdfReport}
              onOpenLinkedIir={onOpenLinkedIir}
              onSwitchRegister={onOpenNcrRegister}
            />
          ))}
        </div>
      )}

      {!loading && !isSyncing && (
        <RegisterPagination
          totalItems={filtered.length}
          currentPage={currentPage}
          itemLabel="DRNs"
          onPageChange={(page) => {
            setCurrentPage(page);
            triggerSync();
          }}
        />
      )}
    </section>
  );
}
