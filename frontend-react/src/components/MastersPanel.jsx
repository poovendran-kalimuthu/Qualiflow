import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Database,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { qmsApi } from '../api/client.js';
import { confirmAction } from '../utils/confirmBus.js';
import { notifyToast, reportAlert } from '../utils/toastBus.js';
import { SyncStatusBadge, TasksSkeletonGrid } from './SkeletonLoaders.jsx';

const MASTER_TABS = [
  { id: 'vendor', label: 'Vendor Names', placeholder: 'e.g. Sri Kalaivani Industries' },
  { id: 'part', label: 'Part Names', placeholder: 'e.g. IGLR3 Gear Shield' },
  { id: 'device', label: 'Device / Model Names', placeholder: 'e.g. IBS R9 Plus' },
  { id: 'partNumber', label: 'Part Numbers', placeholder: 'e.g. RM-000087' },
  { id: 'parameter', label: 'Parameters', placeholder: 'e.g. Outer Diameter / Visual Check' },
  { id: 'rejectionReason', label: 'Rejection Reasons', placeholder: 'e.g. Damaged in Transit / Packaging' },
  { id: 'format', label: 'Formatting Variables', placeholder: '' },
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

export default function MastersPanel({ currentUser }) {
  const [activeTab, setActiveTab] = useState('vendor');
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [formatVars, setFormatVars] = useState(DEFAULT_FORMAT_VARS);
  const [search, setSearch] = useState('');
  const [newValue, setNewValue] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editingValue, setEditingValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const canManageMasters = Boolean(
    ['Administration', 'QC Manager', 'QC Engineer', 'QC Engineer Vendor Line'].includes(
      currentUser?.role
    ) || currentUser?.permissions?.tasks?.create
  );

  const loadMasters = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await qmsApi.listMasterReferences();
      const data = res?.data || {};
      setItems(Array.isArray(data.items) ? data.items : []);
      if (data.formatVars) {
        setFormatVars({ ...DEFAULT_FORMAT_VARS, ...data.formatVars });
      }
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to load masters.', 'Masters');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMasters();
  }, [loadMasters]);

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

  const filteredItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items
      .filter((row) => row.type === activeTab)
      .filter((row) => !term || String(row.value || '').toLowerCase().includes(term))
      .sort((a, b) => String(a.value || '').localeCompare(String(b.value || '')));
  }, [items, activeTab, search]);

  const activeTabMeta = MASTER_TABS.find((t) => t.id === activeTab) || MASTER_TABS[0];

  async function handleAddEntry(e) {
    e.preventDefault();
    if (!canManageMasters || busy) return;
    const clean = newValue.trim();
    if (!clean) {
      reportAlert(setError, `Enter a ${activeTabMeta.label.replace(/s$/, '')} value.`, 'Masters');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const res = await qmsApi.createMasterReference({ type: activeTab, value: clean });
      if (res?.data) {
        setItems((prev) => [...prev, res.data]);
      }
      setNewValue('');
      notifyToast({
        type: 'success',
        title: 'Master Entry Added',
        message: `Added "${clean}" to ${activeTabMeta.label}.`,
      });
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to add master entry.', 'Masters');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(row) {
    if (!canManageMasters || busy) return;
    const clean = editingValue.trim();
    if (!clean) {
      reportAlert(setError, 'Value cannot be empty.', 'Masters');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const res = await qmsApi.updateMasterReference(row._id, { value: clean });
      if (res?.data) {
        setItems((prev) => prev.map((item) => (item._id === row._id ? res.data : item)));
      }
      setEditingId('');
      setEditingValue('');
      notifyToast({
        type: 'success',
        title: 'Master Entry Updated',
        message: `Updated entry to "${clean}".`,
      });
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to update master entry.', 'Masters');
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
    setError('');
    setBusy(true);
    try {
      await qmsApi.deleteMasterReference(row._id);
      setItems((prev) => prev.filter((item) => item._id !== row._id));
      notifyToast({
        type: 'success',
        title: 'Master Entry Deleted',
        message: `Removed "${row.value}" from ${activeTabMeta.label}.`,
      });
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to delete master entry.', 'Masters');
    } finally {
      setBusy(false);
    }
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
    setError('');
    setBusy(true);
    try {
      const res = await qmsApi.updateMasterFormatVars(formatVars);
      if (res?.data) {
        setFormatVars({ ...DEFAULT_FORMAT_VARS, ...res.data });
      }
      notifyToast({
        type: 'success',
        title: 'Formatting Variables Saved',
        message: 'Updated QMS formatting variables in database.',
      });
    } catch (err) {
      reportAlert(setError, err.message || 'Failed to save formatting variables.', 'Masters');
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
  }

  return (
    <section className="panel" aria-label="Masters Management">
      <div className="panel-header ncr-header-bar">
        <div>
          <div className="iir-band-title">
            <Database size={18} strokeWidth={1.85} aria-hidden="true" />
            <h2>Masters &amp; Formatting Variables</h2>
            <span className="iir-count-tag">{items.length}</span>
          </div>
          <p className="panel-subtitle">
            Manage dropdown reference lists (Vendor Names, Part Names, Device Models, Part Numbers,
            Parameters, Rejection Reasons) and QMS document formatting variables.
          </p>
        </div>

        <div className="kb-header-right">
          {loading && <SyncStatusBadge label="Syncing masters..." />}
          {activeTab !== 'format' && (
            <div className="kb-search-box">
              <span className="kb-search-icon" aria-hidden="true">
                <Search size={15} strokeWidth={1.75} />
              </span>
              <input
                type="search"
                autoComplete="off"
                aria-label="Search master entries"
                placeholder={`Search ${activeTabMeta.label.toLowerCase()}...`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          )}
        </div>
      </div>

      <div className="approvals-tabs" role="tablist" aria-label="Master Categories" style={{ marginBottom: 16 }}>
        {MASTER_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`approvals-tab ${activeTab === tab.id ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab(tab.id);
              setEditingId('');
              setError('');
            }}
          >
            <span>{tab.label}</span>
            {tab.id !== 'format' && (
              <span className="approvals-tab-count">{countsByType[tab.id] ?? 0}</span>
            )}
          </button>
        ))}
      </div>

      {error && (
        <div className="auth-error" role="alert" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}

      {loading ? (
        <TasksSkeletonGrid count={4} label="Loading masters" />
      ) : activeTab === 'format' ? (
        <form
          className="iir-sheet"
          style={{ padding: 20 }}
          onSubmit={handleSaveFormatVars}
          noValidate
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 14,
              marginBottom: 18,
            }}
          >
            <div className="iir-cell-field">
              <label htmlFor="fmt-company-name">Company Name</label>
              <input
                id="fmt-company-name"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.companyName}
                onChange={(e) =>
                  setFormatVars((prev) => ({ ...prev, companyName: e.target.value }))
                }
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-dept-name">Department Name</label>
              <input
                id="fmt-dept-name"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.departmentName}
                onChange={(e) =>
                  setFormatVars((prev) => ({ ...prev, departmentName: e.target.value }))
                }
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-iir-prefix">IIR Number Prefix</label>
              <input
                id="fmt-iir-prefix"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.iirPrefix}
                onChange={(e) =>
                  setFormatVars((prev) => ({ ...prev, iirPrefix: e.target.value.toUpperCase() }))
                }
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-fir-prefix">FIR Number Prefix</label>
              <input
                id="fmt-fir-prefix"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.firPrefix}
                onChange={(e) =>
                  setFormatVars((prev) => ({ ...prev, firPrefix: e.target.value.toUpperCase() }))
                }
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-vir-prefix">VIR Number Prefix</label>
              <input
                id="fmt-vir-prefix"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.virPrefix}
                onChange={(e) =>
                  setFormatVars((prev) => ({ ...prev, virPrefix: e.target.value.toUpperCase() }))
                }
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-ncr-prefix">NCR Number Prefix</label>
              <input
                id="fmt-ncr-prefix"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.ncrPrefix}
                onChange={(e) =>
                  setFormatVars((prev) => ({ ...prev, ncrPrefix: e.target.value.toUpperCase() }))
                }
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-drn-prefix">DRN Number Prefix</label>
              <input
                id="fmt-drn-prefix"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.drnPrefix}
                onChange={(e) =>
                  setFormatVars((prev) => ({ ...prev, drnPrefix: e.target.value.toUpperCase() }))
                }
              />
            </div>
            <div className="iir-cell-field">
              <label htmlFor="fmt-dir-prefix">DIR Number Prefix</label>
              <input
                id="fmt-dir-prefix"
                type="text"
                disabled={!canManageMasters || busy}
                value={formatVars.dirPrefix}
                onChange={(e) =>
                  setFormatVars((prev) => ({ ...prev, dirPrefix: e.target.value.toUpperCase() }))
                }
              />
            </div>
          </div>

          {canManageMasters && (
            <div className="ncr-review-bar" style={{ justifyContent: 'space-between', gap: 10 }}>
              <button
                type="button"
                className="btn btn-ghost tm-btn-icon"
                disabled={busy}
                onClick={handleResetFormatVars}
              >
                <RotateCcw size={14} strokeWidth={1.85} aria-hidden="true" />
                <span>Reset Defaults</span>
              </button>
              <button type="submit" className="btn btn-primary tm-btn-icon" disabled={busy}>
                <Save size={14} strokeWidth={1.85} aria-hidden="true" />
                <span>{busy ? 'Saving...' : 'Save Formatting Variables'}</span>
              </button>
            </div>
          )}
        </form>
      ) : (
        <div className="iir-sheet" style={{ padding: 18 }}>
          {canManageMasters && (
            <form
              onSubmit={handleAddEntry}
              style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}
            >
              <input
                id="masters-add-input"
                type="text"
                autoComplete="off"
                style={{
                  flex: '1 1 280px',
                  height: 38,
                  padding: '0 12px',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                }}
                placeholder={`Add new ${activeTabMeta.label.replace(/s$/, '')} (${activeTabMeta.placeholder})`}
                disabled={busy}
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
              />
              <button
                id="masters-add-btn"
                type="submit"
                className="btn btn-primary tm-btn-icon"
                disabled={busy}
              >
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
                <span>Add to Master</span>
              </button>
            </form>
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
            <div style={{ overflowX: 'auto' }}>
              <table className="dir-consolidated-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ width: 56 }}>#</th>
                    <th>Value</th>
                    <th style={{ width: 180 }}>Updated</th>
                    {canManageMasters && <th style={{ width: 160, textAlign: 'right' }}>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((row, idx) => {
                    const isEditing = editingId === row._id;
                    return (
                      <tr key={row._id}>
                        <td>{idx + 1}</td>
                        <td>
                          {isEditing ? (
                            <input
                              type="text"
                              autoComplete="off"
                              style={{
                                width: '100%',
                                height: 32,
                                padding: '0 10px',
                                border: '1px solid #6366f1',
                                borderRadius: 6,
                              }}
                              value={editingValue}
                              onChange={(e) => setEditingValue(e.target.value)}
                            />
                          ) : (
                            <strong>{row.value}</strong>
                          )}
                        </td>
                        <td style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                          {row.updatedAt ? new Date(row.updatedAt).toLocaleDateString() : '—'}
                        </td>
                        {canManageMasters && (
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: 6 }}>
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
                                    }}
                                  >
                                    <Pencil size={13} />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost tm-btn-icon"
                                    style={{ height: 30, padding: '0 10px', color: '#dc2626' }}
                                    disabled={busy}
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
