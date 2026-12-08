import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Cpu,
  FileWarning,
  Plus,
  ScanBarcode,
  Wrench,
} from 'lucide-react';
import BarcodeScannerModal from './BarcodeScannerModal.jsx';

export const RECORD_TYPES = [
  'Customer Complaint',
  'Field Failure',
  'Warranty Failure',
  'Installation Failure',
];

export const REPORTED_BY_OPTIONS = [
  'Customer',
  'Service Team',
  'Installation Team',
  'Operation Team',
  'Internal Team',
];

export const SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];

export const ISSUE_CATEGORIES = [
  'Hardware Failure',
  'Firmware / Electronics',
  'Mechanical / Structural',
  'Assembly / Sub-Assembly',
  'Installation / Commissioning',
  'Cosmetic / Packaging',
  'Documentation / Other',
];

export const FAILURE_OCCURRENCES = [
  'First Occurrence',
  'Repeated Occurrence',
  'Intermittent Occurrence',
];

export const WORKING_CONDITIONS = [
  'Down / Non-Operational',
  'Partially Working',
  'Operational (Degraded)',
  'Replaced at Site',
  'Under Bypass / Containment',
  'Unknown / Inspecting',
];

const ADD_NEW_PRODUCT_VALUE = '__add_new_product__';
const LOCAL_PRODUCTS_KEY = 'qms_complaint_products_cache';

function loadCachedProducts() {
  try {
    const raw = localStorage.getItem(LOCAL_PRODUCTS_KEY);
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCachedProducts(list) {
  try {
    localStorage.setItem(LOCAL_PRODUCTS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage limits
  }
}

/**
 * Full-page Complaint & Field Failure Registration workspace.
 * Replaces the cramped modal with a 3-stage workflow and persistent product catalog dropdown.
 */
export default function ComplaintRegisterPage({
  users = [],
  complaints = [],
  savedProducts = [],
  onSaveProduct,
  onSubmitComplaint,
  onBack,
  onOpenComplaint,
}) {
  const [recordType, setRecordType] = useState('Customer Complaint');
  const [severity, setSeverity] = useState('Medium');
  const [issueReportedBy, setIssueReportedBy] = useState('Customer');
  const [reportedPersonName, setReportedPersonName] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [siteLocation, setSiteLocation] = useState('');
  const [customerContact, setCustomerContact] = useState('');

  const [selectedProductOption, setSelectedProductOption] = useState('');
  const [newProductName, setNewProductName] = useState('');
  const [savingProduct, setSavingProduct] = useState(false);

  const [serialOrBatchNo, setSerialOrBatchNo] = useState('');
  const [installationDate, setInstallationDate] = useState('');
  const [failureDate, setFailureDate] = useState('');
  const [defectCategory, setDefectCategory] = useState(ISSUE_CATEGORIES[0]);
  const [failureOccurrence, setFailureOccurrence] = useState(FAILURE_OCCURRENCES[0]);
  const [affectedQty, setAffectedQty] = useState('1');
  const [workingCondition, setWorkingCondition] = useState(WORKING_CONDITIONS[0]);

  const [issueTitle, setIssueTitle] = useState('');
  const [failureDescription, setFailureDescription] = useState('');
  const [immediateContainment, setImmediateContainment] = useState('');
  const [assignedToEmail, setAssignedToEmail] = useState('');
  const [linkedRef, setLinkedRef] = useState('');
  const [productionOrderNo, setProductionOrderNo] = useState('');

  const [localProducts, setLocalProducts] = useState(() => loadCachedProducts());
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const productOptions = useMemo(() => {
    const map = new Map();
    const ingest = (raw) => {
      const clean = String(raw || '').trim();
      if (clean && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    };
    for (const p of savedProducts) ingest(p);
    for (const c of complaints) ingest(c?.deviceModel);
    for (const p of localProducts) ingest(p);
    return Array.from(map.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    );
  }, [savedProducts, complaints, localProducts]);

  useEffect(() => {
    if (productOptions.length === 0) {
      if (!selectedProductOption) {
        setSelectedProductOption(ADD_NEW_PRODUCT_VALUE);
      }
    } else if (
      selectedProductOption &&
      selectedProductOption !== ADD_NEW_PRODUCT_VALUE &&
      !productOptions.includes(selectedProductOption)
    ) {
      setSelectedProductOption(productOptions[0]);
    }
  }, [productOptions, selectedProductOption]);

  const isAddingNewProduct =
    selectedProductOption === ADD_NEW_PRODUCT_VALUE || productOptions.length === 0;

  const resolvedProductName = isAddingNewProduct
    ? newProductName.trim()
    : selectedProductOption.trim();

  const investigators = useMemo(
    () =>
      users.filter((u) =>
        ['QC Engineer', 'QC Engineer Vendor Line', 'QC Manager', 'Administration'].includes(u.role)
      ),
    [users]
  );

  function addProductToLocalCache(name) {
    const clean = String(name || '').trim();
    if (!clean) return;
    setLocalProducts((prev) => {
      if (prev.some((p) => p.toLowerCase() === clean.toLowerCase())) return prev;
      const next = [...prev, clean].sort((a, b) => a.localeCompare(b));
      saveCachedProducts(next);
      return next;
    });
  }

  async function handleSaveNewProductOnly() {
    const clean = newProductName.trim();
    if (!clean) return;
    setSavingProduct(true);
    try {
      addProductToLocalCache(clean);
      if (onSaveProduct) {
        await onSaveProduct(clean);
      }
      setSelectedProductOption(clean);
      setNewProductName('');
    } catch {
      // Cache still keeps product selectable locally
      setSelectedProductOption(clean);
    } finally {
      setSavingProduct(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError('');

    if (!reportedPersonName.trim()) {
      setFormError('Reported Person Name is required.');
      return;
    }
    if (!customerName.trim()) {
      setFormError('Customer Name is required.');
      return;
    }
    if (!resolvedProductName) {
      setFormError('Product Name is required.');
      return;
    }
    if (!issueTitle.trim()) {
      setFormError('Issue Title is required.');
      return;
    }
    if (!failureDescription.trim()) {
      setFormError('Detailed Issue Description is required.');
      return;
    }

    const pickedAssignee = investigators.find(
      (u) => String(u.email || '').toLowerCase() === String(assignedToEmail || '').toLowerCase()
    );

    setSubmitting(true);
    try {
      addProductToLocalCache(resolvedProductName);
      const res = await onSubmitComplaint({
        recordType,
        severity,
        issueReportedBy,
        reportedPersonName: reportedPersonName.trim(),
        customerName: customerName.trim(),
        siteLocation: siteLocation.trim(),
        customerContact: customerContact.trim(),
        deviceModel: resolvedProductName,
        serialOrBatchNo: serialOrBatchNo.trim(),
        productionOrderNo: productionOrderNo.trim(),
        installationDate,
        failureDate,
        defectCategory,
        failureOccurrence,
        affectedQty: Math.max(1, Number.parseInt(affectedQty, 10) || 1),
        workingCondition: workingCondition.trim(),
        issueTitle: issueTitle.trim(),
        failureDescription: failureDescription.trim(),
        immediateContainment: immediateContainment.trim(),
        linkedRef: linkedRef.trim(),
        assignedToEmail: pickedAssignee?.email || '',
        assignedToName: pickedAssignee?.name || '',
      });
      if (res?.data && onOpenComplaint) {
        onOpenComplaint(res.data);
      } else {
        onBack?.();
      }
    } catch (err) {
      setFormError(err.message || 'Unable to register complaint.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className="panel cmp-detail-shell cmp-register-page section-transition"
      aria-label="Register Field Failure / Complaint"
    >
      {/* Top Breadcrumb Bar */}
      <div className="cmp-detail-topbar">
        <button
          type="button"
          className="btn btn-outline cmp-back-btn"
          disabled={submitting}
          onClick={onBack}
        >
          <ArrowLeft size={15} strokeWidth={2} aria-hidden="true" />
          <span>Back to Field Complaints</span>
        </button>

        <div className="cmp-detail-topbar-right">
          <span className="tm-iir-badge">CMP/YY-YY/XXXX · Auto</span>
        </div>
      </div>

      {/* Hero Header */}
      <div className="cmp-detail-hero">
        <h2 className="cmp-detail-title">
          <AlertOctagon size={21} strokeWidth={2} style={{ color: '#e11d48' }} aria-hidden="true" />
          <span>Register Field Failure / Complaint</span>
        </h2>
        <p className="panel-subtitle" style={{ margin: '4px 0 0' }}>
          Complete classification, product details, failure timeline, and service containment actions
          to create an audit-ready case workspace.
        </p>
      </div>

      <form className="cmp-reg-form" onSubmit={handleSubmit}>
        {formError && (
          <div className="alert" role="alert">
            {formError}
          </div>
        )}

        {/* Section 1: Classification & Reporter Details */}
        <article className="cmp-section-card">
          <div className="cmp-reg-section-head">
            <span className="cmp-reg-step-num">1</span>
            <div>
              <h3 className="cmp-section-heading">
                <ClipboardList size={16} strokeWidth={1.9} aria-hidden="true" />
                <span>Classification, Source &amp; Customer Site</span>
              </h3>
              <p className="panel-subtitle" style={{ margin: '2px 0 0' }}>
                Select failure category, severity, who reported the issue, and affected customer site.
              </p>
            </div>
          </div>

          <div className="cmp-reg-pills-stack">
            <div className="tm-field">
              <label>Record Type *</label>
              <div className="cmp-pill-row" role="group" aria-label="Record Type">
                {RECORD_TYPES.map((rt) => (
                  <button
                    key={rt}
                    type="button"
                    className={`cmp-pill-btn ${recordType === rt ? 'active' : ''}`}
                    onClick={() => setRecordType(rt)}
                  >
                    {rt}
                  </button>
                ))}
              </div>
            </div>

            <div className="tm-field">
              <label>Severity *</label>
              <div className="cmp-pill-row" role="group" aria-label="Severity">
                {SEVERITIES.map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    className={`cmp-pill-btn ${severity === sev ? 'active' : ''}`}
                    onClick={() => setSeverity(sev)}
                  >
                    {sev}
                  </button>
                ))}
              </div>
            </div>

            <div className="tm-field">
              <label>Issue Reported By *</label>
              <div className="cmp-pill-row" role="group" aria-label="Issue Reported By">
                {REPORTED_BY_OPTIONS.map((src) => (
                  <button
                    key={src}
                    type="button"
                    className={`cmp-pill-btn ${issueReportedBy === src ? 'active' : ''}`}
                    onClick={() => setIssueReportedBy(src)}
                  >
                    {src}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="cmp-reg-grid-3">
            <div className="tm-field">
              <label htmlFor="cmpr-reporter">Reported Person Name *</label>
              <input
                id="cmpr-reporter"
                type="text"
                placeholder="e.g. Rajesh Nair / Site Lead"
                value={reportedPersonName}
                onChange={(e) => setReportedPersonName(e.target.value)}
                required
              />
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-customer">Customer Name *</label>
              <input
                id="cmpr-customer"
                type="text"
                placeholder="e.g. Apex Logistics Hub"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                required
              />
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-site">Site / Location (Optional)</label>
              <input
                id="cmpr-site"
                type="text"
                placeholder="e.g. Bengaluru Warehouse #4"
                value={siteLocation}
                onChange={(e) => setSiteLocation(e.target.value)}
              />
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-contact">Customer Contact (Email / Phone, Optional)</label>
              <input
                id="cmpr-contact"
                type="text"
                placeholder="e.g. ops@client.com / +91-98..."
                value={customerContact}
                onChange={(e) => setCustomerContact(e.target.value)}
              />
            </div>
          </div>
        </article>

        {/* Section 2: Product, Timeline & Occurrence */}
        <article className="cmp-section-card">
          <div className="cmp-reg-section-head">
            <span className="cmp-reg-step-num">2</span>
            <div>
              <h3 className="cmp-section-heading">
                <Cpu size={16} strokeWidth={1.9} aria-hidden="true" />
                <span>Product Details, Timeline &amp; Occurrence</span>
              </h3>
              <p className="panel-subtitle" style={{ margin: '2px 0 0' }}>
                Select a saved product or add a new product name (saved automatically for future logs).
              </p>
            </div>
          </div>

          <div className="cmp-reg-grid-3">
            <div className="tm-field cmp-reg-product-field">
              <label htmlFor="cmpr-product-select">Product Name *</label>
              {productOptions.length > 0 && (
                <select
                  id="cmpr-product-select"
                  value={selectedProductOption}
                  onChange={(e) => setSelectedProductOption(e.target.value)}
                >
                  <option value="" disabled>
                    Select a stored product...
                  </option>
                  {productOptions.map((prod) => (
                    <option key={prod} value={prod}>
                      {prod}
                    </option>
                  ))}
                  <option value={ADD_NEW_PRODUCT_VALUE}>+ Add New Product...</option>
                </select>
              )}

              {isAddingNewProduct && (
                <div className="cmp-new-product-row">
                  <input
                    id="cmpr-product-new"
                    type="text"
                    placeholder="Enter new product name (e.g. IBS R9 Pro)"
                    value={newProductName}
                    onChange={(e) => setNewProductName(e.target.value)}
                    required
                  />
                  {productOptions.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-secondary cmp-save-prod-btn"
                      disabled={savingProduct || !newProductName.trim()}
                      onClick={handleSaveNewProductOnly}
                      title="Save product to dropdown now"
                    >
                      <Plus size={14} />
                      <span>{savingProduct ? 'Saving...' : 'Save Product'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-serial">Product ID / Serial No.</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  id="cmpr-serial"
                  type="text"
                  placeholder="e.g. SN-2026-0842"
                  style={{ flex: 1, textTransform: 'uppercase' }}
                  value={serialOrBatchNo}
                  onChange={(e) =>
                    setSerialOrBatchNo(e.target.value.replace(/\s+/g, '').toUpperCase())
                  }
                />
                <button
                  id="cmpr-scan-serial-btn"
                  type="button"
                  className="btn btn-outline tm-btn-icon"
                  title="Scan Product ID / Serial barcode"
                  aria-label="Scan Product ID barcode"
                  style={{ flexShrink: 0 }}
                  onClick={() => setScannerOpen(true)}
                >
                  <ScanBarcode size={15} strokeWidth={1.85} aria-hidden="true" />
                  <span>Scan</span>
                </button>
              </div>
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-qty">Affected Quantity *</label>
              <input
                id="cmpr-qty"
                type="number"
                min={1}
                step={1}
                value={affectedQty}
                onChange={(e) => setAffectedQty(e.target.value)}
                required
              />
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-cat">Issue Category *</label>
              <select
                id="cmpr-cat"
                value={defectCategory}
                onChange={(e) => setDefectCategory(e.target.value)}
              >
                {ISSUE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-occ">Failure Occurrence *</label>
              <select
                id="cmpr-occ"
                value={failureOccurrence}
                onChange={(e) => setFailureOccurrence(e.target.value)}
              >
                {FAILURE_OCCURRENCES.map((occ) => (
                  <option key={occ} value={occ}>
                    {occ}
                  </option>
                ))}
              </select>
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-cond">Current Device Working Condition</label>
              <select
                id="cmpr-cond"
                value={workingCondition}
                onChange={(e) => setWorkingCondition(e.target.value)}
              >
                {WORKING_CONDITIONS.map((cond) => (
                  <option key={cond} value={cond}>
                    {cond}
                  </option>
                ))}
              </select>
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-inst-date">Installation Date (Optional)</label>
              <input
                id="cmpr-inst-date"
                type="date"
                value={installationDate}
                onChange={(e) => setInstallationDate(e.target.value)}
              />
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-fail-date">Failure Identified Date (Optional)</label>
              <input
                id="cmpr-fail-date"
                type="date"
                value={failureDate}
                onChange={(e) => setFailureDate(e.target.value)}
              />
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-po">Production Order No. (Optional)</label>
              <input
                id="cmpr-po"
                type="text"
                placeholder="e.g. PO-2026-502"
                value={productionOrderNo}
                onChange={(e) => setProductionOrderNo(e.target.value)}
              />
            </div>
          </div>
        </article>

        {/* Section 3: Issue Title, Detailed Description, Immediate Action & Assignment */}
        <article className="cmp-section-card">
          <div className="cmp-reg-section-head">
            <span className="cmp-reg-step-num">3</span>
            <div>
              <h3 className="cmp-section-heading">
                <FileWarning size={16} strokeWidth={1.9} aria-hidden="true" />
                <span>Issue Narrative &amp; Immediate Service Action</span>
              </h3>
              <p className="panel-subtitle" style={{ margin: '2px 0 0' }}>
                Capture a concise issue title, full symptom details, and any immediate action taken at site.
              </p>
            </div>
          </div>

          <div className="cmp-reg-grid-3">
            <div className="tm-field cmp-span-2-3">
              <label htmlFor="cmpr-title">Issue Title *</label>
              <input
                id="cmpr-title"
                type="text"
                placeholder="e.g. Door sensor intermittent timeout during peak load"
                value={issueTitle}
                onChange={(e) => setIssueTitle(e.target.value)}
                required
              />
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-assignee">Assign Investigator (Optional)</label>
              <select
                id="cmpr-assignee"
                value={assignedToEmail}
                onChange={(e) => setAssignedToEmail(e.target.value)}
              >
                <option value="">Unassigned (Open Queue)</option>
                {investigators.map((inv) => (
                  <option key={inv.email} value={inv.email}>
                    {inv.name} ({inv.role})
                  </option>
                ))}
              </select>
            </div>

            <div className="tm-field cmp-span-all">
              <label htmlFor="cmpr-desc">Detailed Issue Description *</label>
              <textarea
                id="cmpr-desc"
                rows={4}
                placeholder="Describe symptoms, error codes, environmental conditions, reproduction steps, and customer impact..."
                value={failureDescription}
                onChange={(e) => setFailureDescription(e.target.value)}
                required
              />
            </div>

            <div className="tm-field cmp-span-2-3">
              <label htmlFor="cmpr-action">Immediate Action Taken By Service Team</label>
              <textarea
                id="cmpr-action"
                rows={2}
                placeholder="On-site reset, swapped sub-assembly, firmware patch, temporary bypass..."
                value={immediateContainment}
                onChange={(e) => setImmediateContainment(e.target.value)}
              />
            </div>

            <div className="tm-field">
              <label htmlFor="cmpr-linked-ref">Linked Task / IIR / NCR Ref (Optional)</label>
              <input
                id="cmpr-linked-ref"
                type="text"
                placeholder="e.g. FIR/26-27/0001 or NCR/26-27/0002"
                value={linkedRef}
                onChange={(e) => setLinkedRef(e.target.value)}
              />
            </div>
          </div>
        </article>

        {/* Bottom Sticky-Style Action Bar */}
        <div className="cmp-reg-footer-bar">
          <div className="cmp-reg-footer-hint">
            <Wrench size={14} aria-hidden="true" />
            <span>
              Submitting creates the complaint record, saves any new product to the catalog, and
              opens its investigation workspace.
            </span>
          </div>
          <div className="cmp-reg-footer-actions">
            <button
              type="button"
              className="btn btn-outline"
              disabled={submitting}
              onClick={onBack}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary cmp-submit-page-btn" disabled={submitting}>
              <CheckCircle2 size={15} strokeWidth={2} aria-hidden="true" />
              <span>{submitting ? 'Registering...' : 'Register Complaint'}</span>
            </button>
          </div>
        </div>
      </form>
      <BarcodeScannerModal
        open={scannerOpen}
        title="Scan Complaint Product ID Barcode"
        targetLabel="Product ID / Serial No."
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => {
          setSerialOrBatchNo(code);
          return { ok: true, done: true, message: `Scanned Product ID: ${code}` };
        }}
      />
    </section>
  );
}
