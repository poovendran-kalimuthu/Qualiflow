import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  Cpu,
  Database,
  FileDown,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getEventsStreamUrl, getStoredToken, qmsApi } from '../api/client.js';
import { confirmAction } from '../utils/confirmBus.js';
import { notifyToast } from '../utils/toastBus.js';
import { SlidingTabList } from './ui/SlidingTabList.jsx';
import {
  MastersSectionSkeleton,
  SyncStatusBadge,
} from './SkeletonLoaders.jsx';
import { useRealtimeRegisterSync } from './RegisterPagination.jsx';

const MASTER_TABS = [
  {
    id: 'vendor',
    label: 'Vendor Names',
    singular: 'Vendor Name',
    placeholder: 'e.g. Sri Kalaivani Industries',
    icon: Building2,
  },
  {
    id: 'part',
    label: 'Parts (Name & No.)',
    singular: 'Part',
    placeholder: 'e.g. IGLR3 Gear Shield',
    icon: Package,
  },
  {
    id: 'device',
    label: 'Device / Model Names',
    singular: 'Device / Model Name',
    placeholder: 'e.g. IBS R9 Plus',
    icon: Cpu,
  },
  {
    id: 'parameter',
    label: 'Parameters',
    singular: 'Parameter',
    placeholder: 'e.g. Outer Diameter / Visual Check',
    icon: SlidersHorizontal,
  },
  {
    id: 'rejectionReason',
    label: 'Rejection Reasons',
    singular: 'Rejection Reason',
    placeholder: 'e.g. Damaged in Transit / Packaging',
    icon: AlertTriangle,
  },
  {
    id: 'format',
    label: 'Formatting Variables',
    singular: 'Formatting Variables',
    placeholder: '',
    icon: Settings2,
  },
];

const DEFAULT_FORMAT_VARS = {
  companyName: 'Sectorqube Technolabs Pvt. Ltd.',
  departmentName: 'Quality Control (QC)',
  iirPrefix: 'IIR',
  firPrefix: 'FIR',
  virPrefix: 'VIR',
  ncrPrefix: 'NCR',
  drnPrefix: 'DRN',
  dirPrefix: 'DIR',
};

export default function MastersPanel({
  currentUser,
  masterData = null,
  loading: parentLoading = false,
  syncing = false,
  realtimeConnected = false,
  lastSyncedAt = 0,
  onSyncMasters,
  onMutated,
}) {
  const [activeTab, setActiveTab] = useState('vendor');
  const [standaloneLoading, setStandaloneLoading] = useState(!masterData && !onSyncMasters);
  const [standaloneData, setStandaloneData] = useState(null);
  const [standaloneSyncedAt, setStandaloneSyncedAt] = useState(0);
  const [formatVars, setFormatVars] = useState(DEFAULT_FORMAT_VARS);
  const [formatDirty, setFormatDirty] = useState(false);

  const [search, setSearch] = useState('');
  const [partFilter, setPartFilter] = useState('all'); // 'all' | 'mapped' | 'missing'
  const [newValue, setNewValue] = useState('');
  const [newLinkedValue, setNewLinkedValue] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editingValue, setEditingValue] = useState('');
  const [editingLinkedValue, setEditingLinkedValue] = useState('');
  const [busy, setBusy] = useState(false);
  const excelInputRef = useRef(null);

  const canManageMasters = Boolean(
    ['Administration', 'QC Manager', 'QC Engineer', 'QC Engineer Vendor Line'].includes(
      currentUser?.role
    ) || currentUser?.permissions?.tasks?.create
  );

  const showErrorToast = useCallback((message, title = 'Masters') => {
    notifyToast({
      type: 'error',
      title,
      message: message || 'Something went wrong.',
    });
  }, []);

  const loadStandaloneMasters = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setStandaloneLoading(true);
      try {
        const res = await qmsApi.listMasterReferences();
        const data = res?.data || {};
        setStandaloneData(data);
        setStandaloneSyncedAt(Date.now());
      } catch (err) {
        showErrorToast(err.message || 'Failed to load masters.');
      } finally {
        if (!silent) setStandaloneLoading(false);
      }
    },
    [showErrorToast]
  );

  // Standalone fetch & SSE listener when rendered without parent React Query props
  useEffect(() => {
    if (onSyncMasters) return undefined;
    loadStandaloneMasters();

    const token = getStoredToken();
    const streamUrl = getEventsStreamUrl();
    if (!token || !streamUrl || typeof EventSource === 'undefined') {
      return undefined;
    }
    const es = new EventSource(streamUrl);
    const onUpdate = (ev) => {
      try {
        const parsed = ev?.data ? JSON.parse(ev.data) : null;
        if (['tasks', 'masters', 'workspace'].includes(parsed?.scope)) {
          loadStandaloneMasters({ silent: true });
        }
      } catch {
        // Ignore malformed SSE event
      }
    };
    es.addEventListener('qms-update', onUpdate);
    return () => {
      es.removeEventListener('qms-update', onUpdate);
      es.close();
    };
  }, [onSyncMasters, loadStandaloneMasters]);

  const performRealtimeSync = useCallback(async () => {
    if (typeof onSyncMasters === 'function') {
      await onSyncMasters();
    } else {
      await loadStandaloneMasters({ silent: true });
    }
  }, [onSyncMasters, loadStandaloneMasters]);

  const { isSyncing, triggerSync } = useRealtimeRegisterSync(performRealtimeSync);

  const notifyAfterMutation = useCallback(async () => {
    if (typeof onMutated === 'function') {
      await onMutated();
    } else if (typeof onSyncMasters === 'function') {
      await onSyncMasters();
    } else {
      await loadStandaloneMasters({ silent: true });
    }
  }, [onMutated, onSyncMasters, loadStandaloneMasters]);

  const resolvedData = masterData || standaloneData;
  const items = useMemo(
    () => (Array.isArray(resolvedData?.items) ? resolvedData.items : []),
    [resolvedData]
  );

  useEffect(() => {
    if (resolvedData?.formatVars && !formatDirty) {
      setFormatVars({ ...DEFAULT_FORMAT_VARS, ...resolvedData.formatVars });
    }
  }, [resolvedData?.formatVars, formatDirty]);

  const isInitialLoading = Boolean(
    !resolvedData && (parentLoading || standaloneLoading)
  );
  const showSkeletonBody = Boolean(
    isInitialLoading || parentLoading || standaloneLoading || isSyncing
  );
  const isActivelySyncing = Boolean(
    isInitialLoading || parentLoading || standaloneLoading || isSyncing || syncing
  );
  const effectiveSyncedAt = lastSyncedAt || standaloneSyncedAt;

  const countsByType = useMemo(() => {
    const counts = {};
    for (const tab of MASTER_TABS) {
      if (tab.id !== 'format') counts[tab.id] = 0;
    }
    for (const row of items) {
      if (counts[row.type] !== undefined) {
        counts[row.type] += 1;
      }
    }
    return counts;
  }, [items]);

  const partMappingStats = useMemo(() => {
    let mapped = 0;
    let missing = 0;
    for (const row of items) {
      if (row.type !== 'part') continue;
      if (String(row.linkedValue || '').trim()) {
        mapped += 1;
      } else {
        missing += 1;
      }
    }
    return { total: mapped + missing, mapped, missing };
  }, [items]);

  const filteredItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items
      .filter((row) => row.type === activeTab)
      .filter((row) => {
        if (activeTab !== 'part') return true;
        const hasPartNo = Boolean(String(row.linkedValue || '').trim());
        if (partFilter === 'mapped') return hasPartNo;
        if (partFilter === 'missing') return !hasPartNo;
        return true;
      })
      .filter(
        (row) =>
          !term ||
          String(row.value || '').toLowerCase().includes(term) ||
          String(row.linkedValue || '').toLowerCase().includes(term)
      )
      .sort((a, b) => String(a.value || '').localeCompare(String(b.value || '')));
  }, [items, activeTab, partFilter, search]);

  const activeTabMeta = MASTER_TABS.find((t) => t.id === activeTab) || MASTER_TABS[0];

  async function handleAddEntry(e) {
    e.preventDefault();
    if (!canManageMasters || busy) return;
    const clean = newValue.trim();
    const cleanLinked = activeTab === 'part' ? newLinkedValue.trim() : '';
    if (!clean) {
      showErrorToast(`Enter a ${activeTabMeta.singular} value.`);
      return;
    }
    if (activeTab === 'part' && !cleanLinked) {
      showErrorToast('Part No is required when adding a Part.');
      return;
    }
    setBusy(true);
    try {
      const res = await qmsApi.createMasterReference({
        type: activeTab,
        value: clean,
        ...(activeTab === 'part' ? { linkedValue: cleanLinked } : {}),
      });
      if (res?.data) {
        await notifyAfterMutation();
      }
      setNewValue('');
      setNewLinkedValue('');
      notifyToast({
        type: 'success',
        title: 'Master Entry Added',
        message: cleanLinked
          ? `Added "${clean}" (${cleanLinked}) to ${activeTabMeta.label}.`
          : `Added "${clean}" to ${activeTabMeta.label}.`,
      });
    } catch (err) {
      showErrorToast(err.message || 'Failed to add master entry.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(row) {
    if (!canManageMasters || busy) return;
    const clean = editingValue.trim();
    const cleanLinked = row.type === 'part' ? editingLinkedValue.trim() : undefined;
    if (!clean) {
      showErrorToast('Value cannot be empty.');
      return;
    }
    if (row.type === 'part' && !cleanLinked) {
      showErrorToast('Part No is required for a Part entry.');
      return;
    }
    setBusy(true);
    try {
      const res = await qmsApi.updateMasterReference(row._id, {
        value: clean,
        ...(row.type === 'part' ? { linkedValue: cleanLinked } : {}),
      });
      if (res?.data) {
        await notifyAfterMutation();
      }
      setEditingId('');
      setEditingValue('');
      setEditingLinkedValue('');
      notifyToast({
        type: 'success',
        title: 'Master Entry Updated',
        message: cleanLinked ? `Updated "${clean}" (${cleanLinked}).` : `Updated entry to "${clean}".`,
      });
    } catch (err) {
      showErrorToast(err.message || 'Failed to update master entry.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteEntry(row) {
    if (!canManageMasters || busy) return;
    const confirmed = await confirmAction({
      title: 'Delete Master Entry',
      message: `Remove "${row.value}" from ${activeTabMeta.label}?`,
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await qmsApi.deleteMasterReference(row._id);
      await notifyAfterMutation();
      notifyToast({
        type: 'success',
        title: 'Master Entry Deleted',
        message: `Removed "${row.value}" from ${activeTabMeta.label}.`,
      });
    } catch (err) {
      showErrorToast(err.message || 'Failed to delete master entry.');
    } finally {
      setBusy(false);
    }
  }

  async function handleImportExcelFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canManageMasters || busy) return;
    setBusy(true);
    try {
      const fileBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected file.'));
        reader.readAsDataURL(file);
      });
      const res = await qmsApi.importMasterReferencesExcel({
        type: activeTab,
        fileBase64,
        fileName: file.name,
      });
      const stats = res?.data || {};
      await notifyAfterMutation();
      notifyToast({
        type: 'success',
        title: 'Excel Import Complete',
        message: `Imported ${stats.imported || 0}, updated ${stats.updated || 0}, skipped ${stats.skipped || 0}.`,
      });
    } catch (err) {
      showErrorToast(err.message || 'Failed to import Excel file.');
    } finally {
      setBusy(false);
    }
  }

  function handleDownloadSampleTemplate() {
    const csvContent =
      activeTab === 'part'
        ? 'Part Name,Part No\nIGLR3 Gear Shield,RM-000087\nLatch Well IGTLR2,RM-000104\n'
        : `${activeTabMeta.singular}\nSample Entry 1\nSample Entry 2\n`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `masters-${activeTab}-template.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    notifyToast({
      type: 'info',
      title: 'Template Downloaded',
      message: `Downloaded sample CSV template for ${activeTabMeta.label}.`,
    });
  }

  async function handleSaveFormatVars(e) {
    e.preventDefault();
    if (!canManageMasters || busy) return;
    const confirmed = await confirmAction({
      title: 'Save Formatting Variables',
      message: 'Save updated company, department, and document prefix formatting variables?',
      confirmLabel: 'Save Variables',
      tone: 'primary',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const res = await qmsApi.updateMasterFormatVars(formatVars);
      if (res?.data) {
        setFormatVars({ ...DEFAULT_FORMAT_VARS, ...res.data });
      }
      setFormatDirty(false);
      await notifyAfterMutation();
      notifyToast({
        type: 'success',
        title: 'Formatting Variables Saved',
        message: 'Updated QMS formatting variables in database.',
      });
    } catch (err) {
      showErrorToast(err.message || 'Failed to save formatting variables.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetFormatVars() {
    if (!canManageMasters || busy) return;
    const confirmed = await confirmAction({
      title: 'Reset Formatting Variables',
      message: 'Reset all formatting variables back to default values?',
      confirmLabel: 'Reset Defaults',
      tone: 'warn',
    });
    if (!confirmed) return;
    setFormatVars(DEFAULT_FORMAT_VARS);
    setFormatDirty(true);
    notifyToast({
      type: 'info',
      title: 'Defaults Restored',
      message: 'Click "Save Formatting Variables" to apply defaults.',
    });
  }

  const totalMasterEntries = Object.values(countsByType).reduce((acc, n) => acc + n, 0);
  const formattedSyncedTime = effectiveSyncedAt
    ? new Date(effectiveSyncedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '';

  return (
    <section className="kb-shell" aria-label="Masters Management">
      <div className="tm-sticky-header">
        <div className="kb-header-bar">
          <div className="kb-brand-title">
            <span className="kb-brand-square" aria-hidden="true">
              <Database size={18} strokeWidth={2} color="#ffffff" />
            </span>
            <div className="tm-header-copy">
              <div className="tm-header-title-row">
                <h1>Masters &amp; Formatting</h1>
                {isInitialLoading ? (
                  <span className="skeleton-block skeleton-count" aria-hidden="true" />
                ) : (
                  <span className="tm-header-count-pill" title={`${totalMasterEntries} total entries`}>
                    {totalMasterEntries}
                  </span>
                )}
                {(isActivelySyncing || busy) && (
                  <SyncStatusBadge
                    label={busy ? 'Saving...' : 'Syncing live masters...'}
                  />
                )}
              </div>
              <p className="tm-header-subtitle">
                Manage dropdown lists, Part Name ↔ Part No mapping, Excel imports, and QMS document prefixes.
              </p>
            </div>
          </div>

          <div className="kb-header-right">
            {effectiveSyncedAt > 0 && !isInitialLoading && (
              <span
                className="mst-live-pill"
                title={
                  realtimeConnected
                    ? `Real-time SSE stream active · Last synced at ${formattedSyncedTime}`
                    : `Last synced with API at ${formattedSyncedTime}`
                }
              >
                <span
                  className={`mst-live-dot ${realtimeConnected ? 'is-live' : ''}`}
                  aria-hidden="true"
                />
                <span>{realtimeConnected ? `Live · ${formattedSyncedTime}` : `Synced ${formattedSyncedTime}`}</span>
              </span>
            )}

            <button
              type="button"
              className="btn btn-ghost tm-btn-icon"
              disabled={isActivelySyncing || busy}
              title="Sync latest master lists from API"
              onClick={() => triggerSync()}
            >
              <RefreshCw
                size={14}
                strokeWidth={1.85}
                className={isActivelySyncing ? 'qms-spin' : ''}
                aria-hidden="true"
              />
              <span>{isActivelySyncing ? 'Syncing...' : 'Sync'}</span>
            </button>

            {activeTab !== 'format' && (
              <>
                <div className="kb-search-box">
                  <span className="kb-search-icon" aria-hidden="true">
                    <Search size={15} strokeWidth={1.75} />
                  </span>
                  <input
                    type="search"
                    autoComplete="off"
                    aria-label="Search master entries"
                    disabled={isInitialLoading}
                    placeholder={
                      activeTab === 'part'
                        ? 'Search part name or no...'
                        : `Search ${activeTabMeta.label.toLowerCase()}...`
                    }
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>

                {canManageMasters && (
                  <>
                    <input
                      ref={excelInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      style={{ display: 'none' }}
                      onChange={handleImportExcelFile}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost tm-btn-icon"
                      disabled={busy || showSkeletonBody}
                      title="Download sample CSV template"
                      onClick={handleDownloadSampleTemplate}
                    >
                      <FileDown size={14} strokeWidth={1.85} aria-hidden="true" />
                      <span>Template</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost tm-btn-icon"
                      disabled={busy || showSkeletonBody}
                      title={
                        activeTab === 'part'
                          ? 'Import Part Names & Part Numbers from Excel (.xlsx) or CSV'
                          : `Import ${activeTabMeta.label} from Excel (.xlsx) or CSV`
                      }
                      onClick={() => excelInputRef.current?.click()}
                    >
                      <Upload size={14} strokeWidth={1.85} aria-hidden="true" />
                      <span>Import Excel</span>
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        <SlidingTabList
          activeKey={activeTab}
          className="mst-tabs-bar"
          ariaLabel="Master Categories"
        >
          {MASTER_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`mst-tab-pill ${active ? 'is-active' : ''}`}
                onClick={() => {
                  setActiveTab(tab.id);
                  setEditingId('');
                  setEditingLinkedValue('');
                  setNewValue('');
                  setNewLinkedValue('');
                  setPartFilter('all');
                  triggerSync();
                }}
              >
                <Icon size={14} strokeWidth={1.9} aria-hidden="true" />
                <span>{tab.label}</span>
                {tab.id !== 'format' &&
                  (isInitialLoading ? (
                    <span
                      className="skeleton-block skeleton-count"
                      style={{ minWidth: 24, height: 18 }}
                      aria-hidden="true"
                    />
                  ) : (
                    <span className="mst-tab-count">{countsByType[tab.id] ?? 0}</span>
                  ))}
              </button>
            );
          })}
        </SlidingTabList>
      </div>

      {showSkeletonBody ? (
        <MastersSectionSkeleton
          activeTab={activeTab}
          canManage={canManageMasters}
          rows={Math.min(Math.max(filteredItems.length || 6, 4), 10)}
        />
      ) : activeTab === 'format' ? (
        <form className="mst-card section-transition" onSubmit={handleSaveFormatVars} noValidate>
          <div className="mst-card-head">
            <div>
              <h3>Organization &amp; Document Prefixes</h3>
              <p>Configure company headers and automatic numbering prefixes across QMS reports.</p>
            </div>
          </div>

          <div className="mst-format-grid">
            <div className="iir-cell-field">
              <label htmlFor="fmt-company-name">Company Name</label>
              <input
                id="fmt-company-name"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.companyName}
                onChange={(e) => {
                  setFormatDirty(true);
                  setFormatVars((prev) => ({ ...prev, companyName: e.target.value }));
                }}
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-dept-name">Department Name</label>
              <input
                id="fmt-dept-name"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.departmentName}
                onChange={(e) => {
                  setFormatDirty(true);
                  setFormatVars((prev) => ({ ...prev, departmentName: e.target.value }));
                }}
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-iir-prefix">IIR Prefix</label>
              <input
                id="fmt-iir-prefix"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.iirPrefix}
                onChange={(e) => {
                  setFormatDirty(true);
                  setFormatVars((prev) => ({ ...prev, iirPrefix: e.target.value.toUpperCase() }));
                }}
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-fir-prefix">FIR Prefix</label>
              <input
                id="fmt-fir-prefix"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.firPrefix}
                onChange={(e) => {
                  setFormatDirty(true);
                  setFormatVars((prev) => ({ ...prev, firPrefix: e.target.value.toUpperCase() }));
                }}
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-vir-prefix">VIR Prefix</label>
              <input
                id="fmt-vir-prefix"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.virPrefix}
                onChange={(e) => {
                  setFormatDirty(true);
                  setFormatVars((prev) => ({ ...prev, virPrefix: e.target.value.toUpperCase() }));
                }}
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-ncr-prefix">NCR Prefix</label>
              <input
                id="fmt-ncr-prefix"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.ncrPrefix}
                onChange={(e) => {
                  setFormatDirty(true);
                  setFormatVars((prev) => ({ ...prev, ncrPrefix: e.target.value.toUpperCase() }));
                }}
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-drn-prefix">DRN Prefix</label>
              <input
                id="fmt-drn-prefix"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.drnPrefix}
                onChange={(e) => {
                  setFormatDirty(true);
                  setFormatVars((prev) => ({ ...prev, drnPrefix: e.target.value.toUpperCase() }));
                }}
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-dir-prefix">DIR Prefix</label>
              <input
                id="fmt-dir-prefix"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.dirPrefix}
                onChange={(e) => {
                  setFormatDirty(true);
                  setFormatVars((prev) => ({ ...prev, dirPrefix: e.target.value.toUpperCase() }));
                }}
              />
            </div>
          </div>

          {canManageMasters && (
            <div className="mst-card-foot">
              <button
                type="button"
                className="btn btn-ghost tm-btn-icon"
                disabled={busy}
                onClick={handleResetFormatVars}
              >
                <RotateCcw size={14} strokeWidth={1.85} aria-hidden="true" />
                <span>Reset Defaults</span>
              </button>
              <button type="submit" className="btn-kb-new" disabled={busy}>
                <Save size={14} strokeWidth={1.85} aria-hidden="true" />
                <span>{busy ? 'Saving...' : 'Save Formatting Variables'}</span>
              </button>
            </div>
          )}
        </form>
      ) : (
        <div className="mst-workspace section-transition">
          {canManageMasters && (
            <form className="mst-add-card" onSubmit={handleAddEntry}>
              <div className="mst-add-fields">
                <div className="mst-add-field is-grow">
                  <label htmlFor="masters-add-input">
                    {activeTab === 'part' ? 'Part Name *' : `${activeTabMeta.singular} *`}
                  </label>
                  <input
                    id="masters-add-input"
                    type="text"
                    autoComplete="off"
                    placeholder={
                      activeTab === 'part'
                        ? 'e.g. IGLR3 Gear Shield'
                        : activeTabMeta.placeholder
                    }
                    disabled={busy}
                    value={newValue}
                    onChange={(e) => setNewValue(e.target.value)}
                  />
                </div>

                {activeTab === 'part' && (
                  <div className="mst-add-field is-part-no">
                    <label htmlFor="masters-add-linked-input">Part No *</label>
                    <input
                      id="masters-add-linked-input"
                      type="text"
                      autoComplete="off"
                      placeholder="e.g. RM-000087"
                      disabled={busy}
                      value={newLinkedValue}
                      onChange={(e) => setNewLinkedValue(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <button
                id="masters-add-btn"
                type="submit"
                className="btn-kb-new"
                disabled={busy}
              >
                <Plus size={15} strokeWidth={2} aria-hidden="true" />
                <span>Add to Master</span>
              </button>
            </form>
          )}

          {activeTab === 'part' && (
            <div className="mst-subfilter-bar">
              <div className="mst-subfilter-pills" role="group" aria-label="Filter parts by Part No mapping">
                <button
                  type="button"
                  className={`mst-subfilter-pill ${partFilter === 'all' ? 'is-active' : ''}`}
                  onClick={() => {
                    setPartFilter('all');
                    triggerSync();
                  }}
                >
                  All Parts <span>{partMappingStats.total}</span>
                </button>
                <button
                  type="button"
                  className={`mst-subfilter-pill ${partFilter === 'mapped' ? 'is-active' : ''}`}
                  onClick={() => {
                    setPartFilter('mapped');
                    triggerSync();
                  }}
                >
                  With Part No <span>{partMappingStats.mapped}</span>
                </button>
                <button
                  type="button"
                  className={`mst-subfilter-pill ${partFilter === 'missing' ? 'is-active' : ''}`}
                  onClick={() => {
                    setPartFilter('missing');
                    triggerSync();
                  }}
                >
                  Missing Part No <span>{partMappingStats.missing}</span>
                </button>
              </div>
              <span className="mst-result-meta">
                Showing <strong>{filteredItems.length}</strong> entr{filteredItems.length === 1 ? 'y' : 'ies'}
              </span>
            </div>
          )}

          {filteredItems.length === 0 ? (
            <div className="empty-state">
              <span>
                {search.trim()
                  ? `No ${activeTabMeta.label.toLowerCase()} match "${search.trim()}".`
                  : `No ${activeTabMeta.label.toLowerCase()} saved yet.`}
              </span>
            </div>
          ) : (
            <div className="mst-table-wrap">
              <table className="mst-table">
                <thead>
                  <tr>
                    <th style={{ width: 56 }}>#</th>
                    <th>{activeTab === 'part' ? 'Part Name' : activeTabMeta.singular}</th>
                    {activeTab === 'part' && <th style={{ width: 220 }}>Part No</th>}
                    <th style={{ width: 140 }}>Updated</th>
                    {canManageMasters && <th style={{ width: 160, textAlign: 'right' }}>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((row, idx) => {
                    const isEditing = editingId === row._id;
                    return (
                      <tr key={row._id}>
                        <td className="mst-td-num">{idx + 1}</td>
                        <td>
                          {isEditing ? (
                            <input
                              type="text"
                              autoComplete="off"
                              className="mst-inline-input"
                              value={editingValue}
                              onChange={(e) => setEditingValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveEdit(row);
                                } else if (e.key === 'Escape') {
                                  setEditingId('');
                                  setEditingValue('');
                                  setEditingLinkedValue('');
                                }
                              }}
                            />
                          ) : (
                            <span className="mst-value-text">{row.value}</span>
                          )}
                        </td>
                        {activeTab === 'part' && (
                          <td>
                            {isEditing ? (
                              <input
                                type="text"
                                autoComplete="off"
                                placeholder="Part No *"
                                className="mst-inline-input"
                                value={editingLinkedValue}
                                onChange={(e) => setEditingLinkedValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveEdit(row);
                                  } else if (e.key === 'Escape') {
                                    setEditingId('');
                                    setEditingValue('');
                                    setEditingLinkedValue('');
                                  }
                                }}
                              />
                            ) : row.linkedValue ? (
                              <span className="tm-iir-badge">{row.linkedValue}</span>
                            ) : (
                              <span className="mst-missing-badge">Missing Part No</span>
                            )}
                          </td>
                        )}
                        <td className="mst-td-date">
                          {row.updatedAt ? new Date(row.updatedAt).toLocaleDateString() : '—'}
                        </td>
                        {canManageMasters && (
                          <td style={{ textAlign: 'right' }}>
                            <div className="mst-row-actions">
                              {isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-primary tm-btn-icon"
                                    style={{ height: 30, padding: '0 10px' }}
                                    disabled={busy}
                                    onClick={() => handleSaveEdit(row)}
                                  >
                                    <Check size={13} />
                                    <span>Save</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost tm-btn-icon"
                                    style={{ height: 30, padding: '0 8px' }}
                                    disabled={busy}
                                    onClick={() => {
                                      setEditingId('');
                                      setEditingValue('');
                                      setEditingLinkedValue('');
                                    }}
                                  >
                                    <X size={13} />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-ghost tm-btn-icon"
                                    style={{ height: 30, padding: '0 10px' }}
                                    disabled={busy}
                                    onClick={() => {
                                      setEditingId(row._id);
                                      setEditingValue(row.value || '');
                                      setEditingLinkedValue(row.linkedValue || '');
                                    }}
                                  >
                                    <Pencil size={13} />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost tm-btn-icon"
                                    style={{ height: 30, padding: '0 9px', color: '#dc2626' }}
                                    disabled={busy}
                                    aria-label={`Delete ${row.value}`}
                                    onClick={() => handleDeleteEntry(row)}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
