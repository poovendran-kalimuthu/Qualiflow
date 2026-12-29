import { useCallback, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';

export const REGISTER_PAGE_SIZE = 24;

export function useRealtimeRegisterSync(onSync) {
  const [isSyncing, setIsSyncing] = useState(false);
  const seqRef = useRef(0);

  const triggerSync = useCallback(async () => {
    if (typeof onSync !== 'function') return;
    const seq = ++seqRef.current;
    setIsSyncing(true);
    try {
      await onSync();
    } catch {
      // Query client surfaces errors; always clear local syncing flag
    } finally {
      if (seqRef.current === seq) {
        setIsSyncing(false);
      }
    }
  }, [onSync]);

  return { isSyncing, triggerSync };
}

export function RegisterPagination({
  totalItems = 0,
  pageSize = REGISTER_PAGE_SIZE,
  currentPage = 1,
  itemLabel = 'records',
  onPageChange,
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const pageNumbers = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages = new Set([1, totalPages, safePage, safePage - 1, safePage + 1]);
    if (safePage <= 3) {
      pages.add(2);
      pages.add(3);
      pages.add(4);
    }
    if (safePage >= totalPages - 2) {
      pages.add(totalPages - 1);
      pages.add(totalPages - 2);
      pages.add(totalPages - 3);
    }
    const sorted = Array.from(pages)
      .filter((p) => p >= 1 && p <= totalPages)
      .sort((a, b) => a - b);
    const result = [];
    for (let i = 0; i < sorted.length; i += 1) {
      if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
        result.push(`ellipsis-${sorted[i - 1]}`);
      }
      result.push(sorted[i]);
    }
    return result;
  }, [totalPages, safePage]);

  if (totalItems <= pageSize) return null;

  function goTo(next) {
    const clamped = Math.max(1, Math.min(totalPages, next));
    if (clamped === safePage) return;
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    onPageChange?.(clamped);
  }

  return (
    <nav className="tm-pagination-bar" aria-label={`${itemLabel} pagination`}>
      <span className="tm-pagination-info">
        Showing{' '}
        <strong>
          {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, totalItems)}
        </strong>{' '}
        of <strong>{totalItems}</strong> {itemLabel}
      </span>

      <div className="tm-pagination-btns">
        <button
          type="button"
          className="btn btn-ghost tm-page-nav-btn"
          disabled={safePage <= 1}
          onClick={() => goTo(safePage - 1)}
        >
          <ArrowLeft size={14} strokeWidth={1.85} aria-hidden="true" />
          <span>Previous</span>
        </button>

        <div className="tm-page-numbers" role="group" aria-label="Pages">
          {pageNumbers.map((item) =>
            typeof item === 'string' ? (
              <span key={item} className="tm-page-ellipsis" aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                aria-current={item === safePage ? 'page' : undefined}
                className={`tm-page-num ${item === safePage ? 'is-active' : ''}`}
                onClick={() => goTo(item)}
              >
                {item}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          className="btn btn-ghost tm-page-nav-btn"
          disabled={safePage >= totalPages}
          onClick={() => goTo(safePage + 1)}
        >
          <span>Next</span>
          <ArrowRight size={14} strokeWidth={1.85} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
