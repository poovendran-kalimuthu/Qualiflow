import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileWarning,
  Save,
  Trash2,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { IirSkeletonSheet } from './SkeletonLoaders.jsx';

const LIFECYCLE_STEPS = [
  'Registered',
  'Under Investigation',
  'R&D Investigation',
  'Assembly Team Review & Implementation',
  'Procurement Team Review & Implementation',
  'CAPA In Progress',
  'Resolved',
  'Closed',
];

const DEPARTMENT_OPTIONS = [
  'R&D Investigation',
  'Assembly Team Review & Implementation',
  'Procurement Team Review & Implementation',
  'Service / Customer Support',
  'Quality Control (QC)',
  'Production / Manufacturing',
];

function fmtDate(val) {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val).slice(0, 10);
  return dt.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtDateTime(val) {
  if (!val) return '';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val).slice(0, 16);
  return dt.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getSeverityTone(severity = 'Medium') {
  const s = String(severity).toLowerCase();
  if (s === 'critical' || s === 'high') return 'is-high';
  if (s === 'low') return 'is-low';
  return 'is-medium';
}

function getStatusTone(status = 'Registered') {
  if (status === 'Resolved' || status === 'Closed') return 'is-complete';
  if (status === 'CAPA In Progress') return 'is-progress';
  if (
    [
      'Under Investigation',
      'R&D Investigation',
      'Assembly Team Review & Implementation',
      'Procurement Team Review & Implementation',
    ].includes(status)
  ) {
    return 'is-review';
  }
  return 'is-warn';
}

/**
 * Full-page individual Field Failure & Customer Complaint case workspace
 * with lifecycle progression, RCA/CAPA editor, and activity history.
 */
export default function ComplaintDetailPage({
  complaint,
  currentUser,
  users = [],
  loading = false,
  onBack,
  onUpdateComplaint,
  onUpdateStatus,
  onRouteDepartment,
  onSubmitDepartmentReport,
  onDeleteComplaint,
}) {
  const [editSeverity, setEditSeverity] = useState('Medium');
  const [editAssigneeEmail, setEditAssigneeEmail] = useState('');
  const [editContainment, setEditContainment] = useState('');
  const [editRootCause, setEditRootCause] = useState('');
  const [editCorrective, setEditCorrective] = useState('');
  const [editPreventive, setEditPreventive] = useState('');
  const [editLinkedRef, setEditLinkedRef] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [savingCapa, setSavingCapa] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);

  // Dynamic department routing (QC Manager) + Allotted user report/comments state
  const [routeDept, setRouteDept] = useState('R&D Investigation');
  const [customDept, setCustomDept] = useState('');
  const [routeUserEmail, setRouteUserEmail] = useState('');
  const [routeNote, setRouteNote] = useState('');
  const [routingBusy, setRoutingBusy] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [deptDraftById, setDeptDraftById] = useState({});
  const [deptBusyId, setDeptBusyId] = useState('');

  const investigators = useMemo(
    () =>
      users.filter((u) =>
        ['QC Engineer', 'QC Engineer Vendor Line', 'QC Manager', 'Administration'].includes(u.role)
      ),
    [users]
  );

  useEffect(() => {
    if (!complaint) return;
    setEditSeverity(complaint.severity || 'Medium');
    setEditAssigneeEmail(complaint.assignedToEmail || '');
    setEditContainment(complaint.immediateContainment || '');
    setEditRootCause(complaint.rootCause || '');
    setEditCorrective(complaint.correctiveAction || '');
    setEditPreventive(complaint.preventiveAction || '');
    setEditLinkedRef(complaint.linkedRef || '');
    setStatusNote('');
  }, [complaint?._id, complaint?.updatedAt]);

  if (loading && !complaint) {
    return (
      <section className="panel" aria-label="Loading Complaint Case">
        <IirSkeletonSheet />
      </section>
    );
  }

  if (!complaint) {
    return (
      <section className="panel cmp-detail-shell section-transition" aria-label="Complaint Not Found">
        <div className="cmp-detail-topbar">
          <button type="button" className="btn btn-outline cmp-back-btn" onClick={onBack}>
            <ArrowLeft size={15} />
            <span>Back to Field Complaints</span>
          </button>
        </div>
        <div className="empty-state">
          <span>This complaint record could not be found or may have been deleted.</span>
        </div>
      </section>
    );
  }

  const userEmail = String(currentUser?.email || '').trim().toLowerCase();
  const isAdmin = currentUser?.role === 'Administration';
  const isQcManagerOrAdmin = ['QC Manager', 'Administration'].includes(currentUser?.role);
  const canDelete =
    isAdmin ||
    (String(complaint.registeredByEmail || '').toLowerCase() === userEmail &&
      complaint.status === 'Registered');
  const departmentRoutes = Array.isArray(complaint?.departmentRoutes)
    ? complaint.departmentRoutes
    : [];

  async function handleDynamicDepartmentRoute(e) {
    e.preventDefault();
    if (!onRouteDepartment || routingBusy) return;
    const finalDept = routeDept === '__custom__' ? customDept.trim() : routeDept;
    if (!finalDept) {
      setRouteError('Select or enter a department name.');
      return;
    }
    const pickedUser = users.find(
      (u) => String(u.email || '').trim().toLowerCase() === String(routeUserEmail || '').toLowerCase()
    );
    if (!pickedUser) {
      setRouteError('Select an allotted user from the target department.');
      return;
    }
    setRouteError('');
    setRoutingBusy(true);
    try {
      await onRouteDepartment(complaint._id, {
        department: finalDept,
        assignedToEmail: pickedUser.email,
        assignedToName: pickedUser.name,
        instructionNote: routeNote.trim(),
      });
      setRouteNote('');
    } catch (err) {
      setRouteError(err?.message || 'Failed to route complaint.');
    } finally {
      setRoutingBusy(false);
    }
  }

  async function handleDeptReportSubmit(routeItem) {
    if (!onSubmitDepartmentReport || deptBusyId) return;
    const key = String(routeItem._id);
    const draft = deptDraftById[key] || {
      reportText: routeItem.reportText || '',
      comments: routeItem.comments || '',
    };
    const reportText = String(draft.reportText ?? routeItem.reportText ?? '').trim();
    const comments = String(draft.comments ?? routeItem.comments ?? '').trim();
    if (!reportText || !comments) return;
    setDeptBusyId(key);
    try {
      await onSubmitDepartmentReport(complaint._id, {
        routeId: routeItem._id,
        reportText,
        comments,
      });
    } finally {
      setDeptBusyId('');
    }
  }

  const currentStepIdx = Math.max(0, LIFECYCLE_STEPS.indexOf(complaint.status));

  async function handleSaveCapa(e) {
    e.preventDefault();
    const pickedAssignee = investigators.find(
      (u) => String(u.email || '').toLowerCase() === String(editAssigneeEmail || '').toLowerCase()
    );
    setSavingCapa(true);
    try {
      await onUpdateComplaint(complaint._id, {
        severity: editSeverity,
        assignedToEmail: pickedAssignee?.email || '',
        assignedToName: pickedAssignee?.name || '',
        immediateContainment: editContainment.trim(),
        rootCause: editRootCause.trim(),
        correctiveAction: editCorrective.trim(),
        preventiveAction: editPreventive.trim(),
        linkedRef: editLinkedRef.trim(),
        closeCase: true,
      });
    } finally {
      setSavingCapa(false);
    }
  }

  async function handleTransition(nextStatus) {
    setStatusBusy(true);
    try {
      await onUpdateStatus(complaint._id, {
        status: nextStatus,
        note: statusNote.trim(),
      });
      setStatusNote('');
    } finally {
      setStatusBusy(false);
    }
  }

  return (
    <section
      className="panel cmp-detail-shell section-transition"
      aria-label={`Complaint Case ${complaint.complaintNumber}`}
    >
      {/* Top Breadcrumb & Actions Header */}
      <div className="cmp-detail-topbar">
        <button type="button" className="btn btn-outline cmp-back-btn" onClick={onBack}>
          <ArrowLeft size={15} strokeWidth={2} aria-hidden="true" />
          <span>Back to Field Complaints</span>
        </button>

        <div className="cmp-detail-topbar-right">
          <span className={`dash-act-stage ${getStatusTone(complaint.status)}`}>
            {complaint.status}
          </span>
          {canDelete && onDeleteComplaint && (
            <button
              type="button"
              className="btn btn-outline cmp-delete-btn"
              onClick={() => onDeleteComplaint(complaint._id, complaint.complaintNumber)}
            >
              <Trash2 size={14} strokeWidth={1.9} />
              <span>Delete Case</span>
            </button>
          )}
        </div>
      </div>

      {/* Case Hero Title Band */}
      <div className="cmp-detail-hero">
        <div className="cmp-detail-hero-badges">
          <span className="tm-iir-badge">{complaint.complaintNumber}</span>
          <span className="cmp-type-pill">{complaint.recordType}</span>
          <span className={`dash-prio-pill ${getSeverityTone(complaint.severity)}`}>
            {complaint.severity} Severity
          </span>
          {complaint.linkedRef && (
            <span className="tm-split-badge">Linked: {complaint.linkedRef}</span>
          )}
        </div>
        <h2 className="cmp-detail-title">
          <AlertOctagon size={20} strokeWidth={2} style={{ color: '#e11d48' }} aria-hidden="true" />
          <span>
            {complaint.issueTitle || `${complaint.deviceModel} — ${complaint.customerName}`}
          </span>
        </h2>
        <p className="panel-subtitle" style={{ margin: '4px 0 0' }}>
          <strong>{complaint.deviceModel}</strong> · Customer:{' '}
          <strong>{complaint.customerName}</strong>
          {complaint.siteLocation ? ` (${complaint.siteLocation})` : ''} · Reported by{' '}
          <strong>{complaint.reportedPersonName || complaint.registeredByName || complaint.registeredByEmail}</strong>{' '}
          ({complaint.issueReportedBy || 'Customer'}) · Logged {fmtDate(complaint.createdAt)}
        </p>
      </div>

      {/* Horizontal Lifecycle Stepper */}
      <div className="cmp-stepper" aria-label="Complaint Lifecycle">
        {LIFECYCLE_STEPS.map((step, idx) => {
          const isDone = idx < currentStepIdx || complaint.status === 'Closed';
          const isCurrent = idx === currentStepIdx && complaint.status !== 'Closed';
          return (
            <div
              key={step}
              className={`cmp-step ${isDone ? 'is-done' : ''} ${isCurrent ? 'is-current' : ''}`.trim()}
            >
              <span className="cmp-step-num">{isDone ? '✓' : idx + 1}</span>
              <span className="cmp-step-label">{step}</span>
            </div>
          );
        })}
      </div>

      {/* Specification Ledger */}
      <div className="iir-ledger cmp-detail-ledger" aria-label="Complaint Metadata Ledger">
        <div className="iir-ledger-cell">
          <span className="iir-ledger-label">Reported By / Person</span>
          <strong className="iir-ledger-value">
            {complaint.issueReportedBy || 'Customer'} · {complaint.reportedPersonName || '—'}
          </strong>
        </div>
        <div className="iir-ledger-cell">
          <span className="iir-ledger-label">Customer / Site Location</span>
          <strong className="iir-ledger-value">
            {complaint.customerName}
            {complaint.siteLocation ? ` · ${complaint.siteLocation}` : ''}
          </strong>
        </div>
        <div className="iir-ledger-cell">
          <span className="iir-ledger-label">Product Name &amp; Qty</span>
          <strong className="iir-ledger-value">
            {complaint.deviceModel} · {complaint.affectedQty} unit(s)
          </strong>
        </div>
        <div className="iir-ledger-cell">
          <span className="iir-ledger-label">Product ID / Serial No.</span>
          <strong className="iir-ledger-value">
            {complaint.serialOrBatchNo || complaint.productionOrderNo || '—'}
          </strong>
        </div>
        <div className="iir-ledger-cell">
          <span className="iir-ledger-label">Install / Failure Date</span>
          <strong className="iir-ledger-value">
            {complaint.installationDate ? fmtDate(complaint.installationDate) : '—'} /{' '}
            {complaint.failureDate ? fmtDate(complaint.failureDate) : '—'}
          </strong>
        </div>
        <div className="iir-ledger-cell">
          <span className="iir-ledger-label">Category &amp; Occurrence</span>
          <strong className="iir-ledger-value">
            {complaint.defectCategory} · {complaint.failureOccurrence || 'First Occurrence'}
          </strong>
        </div>
        <div className="iir-ledger-cell">
          <span className="iir-ledger-label">Working Condition</span>
          <strong className="iir-ledger-value">
            {complaint.workingCondition || '—'}
          </strong>
        </div>
        <div className="iir-ledger-cell">
          <span className="iir-ledger-label">Assigned Investigator</span>
          <strong className="iir-ledger-value">
            {complaint.assignedToName || 'Unassigned'}
          </strong>
        </div>
      </div>

      {/* Spacious 2-Column Main Workspace */}
      <div className="cmp-detail-grid">
        {/* Left: Symptom + Containment + RCA & CAPA Form */}
        <div className="cmp-detail-main">
          <article className="cmp-section-card">
            <h3 className="cmp-section-heading">Reported Failure / Complaint Details</h3>
            <div className="cmp-symptom-box">{complaint.failureDescription}</div>
          </article>

          <form className="cmp-section-card cmp-capa-form" onSubmit={handleSaveCapa}>
            <div className="cmp-section-head">
              <div>
                <h3 className="cmp-section-heading">
                  <FileWarning size={16} strokeWidth={1.9} aria-hidden="true" />
                  <span>Investigation, Containment &amp; CAPA</span>
                </h3>
                <p className="panel-subtitle" style={{ margin: '2px 0 0' }}>
                  Document containment, 5-Why root cause, corrective &amp; preventive actions.
                </p>
              </div>
            </div>

            <div className="cmp-capa-grid">
              <div className="cmp-field">
                <label htmlFor="cmpd-assignee">Assigned Investigator</label>
                <select
                  id="cmpd-assignee"
                  value={editAssigneeEmail}
                  onChange={(e) => setEditAssigneeEmail(e.target.value)}
                >
                  <option value="">Unassigned (Open Queue)</option>
                  {investigators.map((inv) => (
                    <option key={inv.email} value={inv.email}>
                      {inv.name} ({inv.role})
                    </option>
                  ))}
                </select>
              </div>

              <div className="cmp-field">
                <label htmlFor="cmpd-severity">Severity Level</label>
                <select
                  id="cmpd-severity"
                  value={editSeverity}
                  onChange={(e) => setEditSeverity(e.target.value)}
                >
                  {['Low', 'Medium', 'High', 'Critical'].map((sev) => (
                    <option key={sev} value={sev}>
                      {sev}
                    </option>
                  ))}
                </select>
              </div>

              <div className="cmp-field cmp-span-2">
                <label htmlFor="cmpd-linked-ref">Linked Task / FIR / NCR Reference</label>
                <input
                  id="cmpd-linked-ref"
                  type="text"
                  placeholder="e.g. FIR/26-27/0001 or NCR/26-27/0002"
                  value={editLinkedRef}
                  onChange={(e) => setEditLinkedRef(e.target.value)}
                />
              </div>

              <div className="cmp-field cmp-span-2">
                <label htmlFor="cmpd-contain">Immediate Action Taken By Service Team</label>
                <textarea
                  id="cmpd-contain"
                  rows={2}
                  placeholder="Replacement units dispatched, on-site fix, customer advisory..."
                  value={editContainment}
                  onChange={(e) => setEditContainment(e.target.value)}
                />
              </div>

              <div className="cmp-field cmp-span-2">
                <label htmlFor="cmpd-rca">Root Cause Analysis (RCA)</label>
                <textarea
                  id="cmpd-rca"
                  rows={3}
                  placeholder="Detailed 5-Why or technical root cause finding..."
                  value={editRootCause}
                  onChange={(e) => setEditRootCause(e.target.value)}
                />
              </div>

              <div className="cmp-field">
                <label htmlFor="cmpd-ca">Corrective Action</label>
                <textarea
                  id="cmpd-ca"
                  rows={3}
                  placeholder="Immediate corrective fix implemented..."
                  value={editCorrective}
                  onChange={(e) => setEditCorrective(e.target.value)}
                />
              </div>

              <div className="cmp-field">
                <label htmlFor="cmpd-pa">Preventive Action</label>
                <textarea
                  id="cmpd-pa"
                  rows={3}
                  placeholder="Long-term SOP / inspection / design prevention..."
                  value={editPreventive}
                  onChange={(e) => setEditPreventive(e.target.value)}
                />
              </div>
            </div>

            <div className="cmp-form-footer">
              <button type="submit" className="btn btn-primary cmp-save-btn" disabled={savingCapa}>
                <ClipboardCheck size={15} strokeWidth={2} aria-hidden="true" />
                <span>
                  {savingCapa ? 'Closing Case...' : 'Close Investigation & Complaint Case'}
                </span>
              </button>
            </div>
          </form>

          {/* Department Reports & Comments from Allotted Users */}
          <article className="cmp-section-card" style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <h3 className="cmp-section-heading" style={{ margin: 0 }}>
                <UserCheck size={16} strokeWidth={1.9} aria-hidden="true" />
                <span>Department Reports &amp; Comments ({departmentRoutes.length})</span>
              </h3>
              {departmentRoutes.length > 0 && (
                <span className="dash-act-stage is-progress">
                  {departmentRoutes.filter((r) => r.status === 'Completed').length} /{' '}
                  {departmentRoutes.length} Completed
                </span>
              )}
            </div>
            <p className="panel-subtitle" style={{ margin: '0 0 12px' }}>
              Each allotted user from a QC Manager–selected department submits their report and
              implementation comments here.
            </p>

            {departmentRoutes.length === 0 ? (
              <div className="empty-state" style={{ padding: '14px 12px' }}>
                <span>
                  No department assignments yet. QC Manager can dynamically move this complaint to a
                  department from Workflow Stage Actions.
                </span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {departmentRoutes.map((rt, rIdx) => {
                  const rKey = String(rt._id || rIdx);
                  const isCompleted = rt.status === 'Completed';
                  const isAllottedUser =
                    Boolean(userEmail) &&
                    String(rt.assignedToEmail || '').trim().toLowerCase() === userEmail;
                  const canSubmitForRoute = (isAllottedUser || isQcManagerOrAdmin) && Boolean(onSubmitDepartmentReport);
                  const draft = deptDraftById[rKey] || {
                    reportText: rt.reportText || '',
                    comments: rt.comments || '',
                  };
                  return (
                    <div
                      key={rKey}
                      style={{
                        border: '1px solid #cbd5e1',
                        borderRadius: 10,
                        padding: '12px 14px',
                        background: isCompleted ? '#f0fdf4' : '#f8fafc',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
                        <div>
                          <strong style={{ fontSize: '0.92rem', color: '#0f172a' }}>
                            {rt.department}
                          </strong>{' '}
                          <span style={{ fontSize: '0.8rem', color: '#475569' }}>
                            · Allotted to <strong>{rt.assignedToName || rt.assignedToEmail}</strong>
                          </span>
                        </div>
                        <span className={`dash-act-stage ${isCompleted ? 'is-complete' : 'is-review'}`}>
                          {isCompleted ? 'Report Submitted' : 'Pending Report'}
                        </span>
                      </div>

                      {rt.instructionNote && (
                        <p style={{ margin: '0 0 8px', fontSize: '0.82rem', color: '#334155' }}>
                          <strong>QC Manager Instruction:</strong> {rt.instructionNote}
                        </p>
                      )}

                      {canSubmitForRoute ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div className="cmp-field">
                            <label htmlFor={`cmp-dept-report-input-${rIdx}`}>
                              Department Report Findings *
                            </label>
                            <textarea
                              id={`cmp-dept-report-input-${rIdx}`}
                              rows={2}
                              placeholder={`Enter ${rt.department} inspection / implementation report...`}
                              disabled={deptBusyId === rKey}
                              value={draft.reportText}
                              onChange={(e) =>
                                setDeptDraftById((prev) => ({
                                  ...prev,
                                  [rKey]: { ...draft, reportText: e.target.value },
                                }))
                              }
                            />
                          </div>
                          <div className="cmp-field">
                            <label htmlFor={`cmp-dept-comment-input-${rIdx}`}>
                              Comments / Verification Notes *
                            </label>
                            <input
                              id={`cmp-dept-comment-input-${rIdx}`}
                              type="text"
                              placeholder="Enter implementation comments or remarks..."
                              disabled={deptBusyId === rKey}
                              value={draft.comments}
                              onChange={(e) =>
                                setDeptDraftById((prev) => ({
                                  ...prev,
                                  [rKey]: { ...draft, comments: e.target.value },
                                }))
                              }
                            />
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                            <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                              {isCompleted && rt.submittedAt
                                ? `Last updated by ${rt.submittedByName || rt.submittedByEmail} · ${fmtDateTime(rt.submittedAt)}`
                                : 'Awaiting submission from allotted user'}
                            </span>
                            <button
                              id={`cmp-dept-report-submit-${rIdx}`}
                              type="button"
                              className="btn btn-primary tm-btn-icon"
                              disabled={
                                deptBusyId === rKey ||
                                !String(draft.reportText || '').trim() ||
                                !String(draft.comments || '').trim()
                              }
                              onClick={() => handleDeptReportSubmit(rt)}
                            >
                              <Save size={13} strokeWidth={1.9} aria-hidden="true" />
                              <span>
                                {deptBusyId === rKey
                                  ? 'Submitting...'
                                  : isCompleted
                                    ? 'Update Report & Comments'
                                    : 'Submit Report & Comments'}
                              </span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ fontSize: '0.84rem', color: '#1e293b' }}>
                          {isCompleted ? (
                            <>
                              <p style={{ margin: '0 0 4px' }}>
                                <strong>Report:</strong> {rt.reportText}
                              </p>
                              <p style={{ margin: 0 }}>
                                <strong>Comments:</strong> {rt.comments}
                              </p>
                            </>
                          ) : (
                            <span style={{ color: '#64748b' }}>
                              Awaiting report &amp; comments from {rt.assignedToName || rt.assignedToEmail}.
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </article>
        </div>

        {/* Right: Stage Actions + Activity Log */}
        <div className="cmp-detail-side">
          <article className="cmp-section-card">
            <h3 className="cmp-section-heading">
              <UserCheck size={16} strokeWidth={1.9} aria-hidden="true" />
              <span>Workflow Stage Actions</span>
            </h3>
            <p className="panel-subtitle" style={{ margin: '2px 0 12px' }}>
              Advance investigation stages or dynamically route to a department.
            </p>

            {isQcManagerOrAdmin && onRouteDepartment && complaint.status !== 'Closed' && (
              <form
                onSubmit={handleDynamicDepartmentRoute}
                style={{
                  padding: '12px',
                  marginBottom: 14,
                  borderRadius: 10,
                  background: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0f172a' }}>
                  Dynamic Department Routing (QC Manager)
                </div>
                {routeError && (
                  <div className="auth-error" role="alert" style={{ marginBottom: 4 }}>
                    {routeError}
                  </div>
                )}
                <div className="cmp-field">
                  <label htmlFor="cmp-route-dept-select">Select Department *</label>
                  <select
                    id="cmp-route-dept-select"
                    value={routeDept}
                    disabled={routingBusy}
                    onChange={(e) => setRouteDept(e.target.value)}
                  >
                    {DEPARTMENT_OPTIONS.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                    <option value="__custom__">Other / Custom Department...</option>
                  </select>
                </div>
                {routeDept === '__custom__' && (
                  <div className="cmp-field">
                    <label htmlFor="cmp-route-custom-dept">Custom Department Name *</label>
                    <input
                      id="cmp-route-custom-dept"
                      type="text"
                      placeholder="Enter department name..."
                      disabled={routingBusy}
                      value={customDept}
                      onChange={(e) => setCustomDept(e.target.value)}
                    />
                  </div>
                )}
                <div className="cmp-field">
                  <label htmlFor="cmp-route-user-select">Allotted User from Department *</label>
                  <select
                    id="cmp-route-user-select"
                    value={routeUserEmail}
                    disabled={routingBusy}
                    onChange={(e) => setRouteUserEmail(e.target.value)}
                  >
                    <option value="">Select allotted user...</option>
                    {users.map((u) => (
                      <option key={u.email} value={u.email}>
                        {u.name} ({u.role})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="cmp-field">
                  <label htmlFor="cmp-route-note">Department Task / Handover Note</label>
                  <input
                    id="cmp-route-note"
                    type="text"
                    placeholder="Instructions for the allotted department user..."
                    disabled={routingBusy}
                    value={routeNote}
                    onChange={(e) => setRouteNote(e.target.value)}
                  />
                </div>
                <button
                  id="cmp-route-dept-btn"
                  type="submit"
                  className="btn btn-primary tm-btn-icon"
                  disabled={routingBusy}
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  <Wrench size={14} aria-hidden="true" />
                  <span>{routingBusy ? 'Routing...' : 'Move to Selected Department'}</span>
                </button>
              </form>
            )}

            <div className="cmp-field" style={{ marginBottom: '10px' }}>
              <label htmlFor="cmpd-status-note">Stage Transition Note (Optional)</label>
              <input
                id="cmpd-status-note"
                type="text"
                placeholder="e.g. Verified after 50h burn-in..."
                value={statusNote}
                onChange={(e) => setStatusNote(e.target.value)}
              />
            </div>

            <div className="cmp-stage-actions">
              {complaint.status === 'Registered' && (
                <button
                  type="button"
                  className="cmp-stage-btn"
                  disabled={statusBusy}
                  onClick={() => handleTransition('Under Investigation')}
                >
                  <Clock size={14} />
                  <span>Start Investigation</span>
                </button>
              )}
              {complaint.status !== 'Closed' && complaint.status !== 'R&D Investigation' && (
                <button
                  type="button"
                  className="cmp-stage-btn"
                  disabled={statusBusy}
                  onClick={() => handleTransition('R&D Investigation')}
                >
                  <Wrench size={14} />
                  <span>Moved to R&amp;D Investigation</span>
                </button>
              )}
              {complaint.status !== 'Closed' &&
                complaint.status !== 'Assembly Team Review & Implementation' && (
                  <button
                    type="button"
                    className="cmp-stage-btn"
                    disabled={statusBusy}
                    onClick={() => handleTransition('Assembly Team Review & Implementation')}
                  >
                    <UserCheck size={14} />
                    <span>Moved to Assembly team review &amp; Implementation</span>
                  </button>
                )}
              {complaint.status !== 'Closed' &&
                complaint.status !== 'Procurement Team Review & Implementation' && (
                  <button
                    type="button"
                    className="cmp-stage-btn"
                    disabled={statusBusy}
                    onClick={() => handleTransition('Procurement Team Review & Implementation')}
                  >
                    <UserCheck size={14} />
                    <span>Moved to Procurement team review &amp; Implementation</span>
                  </button>
                )}
              {[
                'Registered',
                'Under Investigation',
                'R&D Investigation',
                'Assembly Team Review & Implementation',
                'Procurement Team Review & Implementation',
              ].includes(complaint.status) && (
                <button
                  type="button"
                  className="cmp-stage-btn"
                  disabled={statusBusy}
                  onClick={() => handleTransition('CAPA In Progress')}
                >
                  <CheckCircle2 size={14} />
                  <span>
                    {[
                      'Assembly Team Review & Implementation',
                      'Procurement Team Review & Implementation',
                    ].includes(complaint.status)
                      ? 'Implementation & Review Completed — Add CAPA'
                      : 'Move to CAPA In Progress'}
                  </span>
                </button>
              )}
              {complaint.status !== 'Resolved' && complaint.status !== 'Closed' && (
                <button
                  type="button"
                  className="cmp-stage-btn is-resolve"
                  disabled={statusBusy}
                  onClick={() => handleTransition('Resolved')}
                >
                  <CheckCircle2 size={14} />
                  <span>Mark Resolved</span>
                </button>
              )}
              {complaint.status !== 'Closed' && (
                <button
                  type="button"
                  className="cmp-stage-btn"
                  disabled={statusBusy}
                  onClick={() => handleTransition('Closed')}
                >
                  <ClipboardCheck size={14} />
                  <span>Close Complaint Case</span>
                </button>
              )}
              {(complaint.status === 'Resolved' || complaint.status === 'Closed') && (
                <button
                  type="button"
                  className="cmp-stage-btn"
                  disabled={statusBusy}
                  onClick={() => handleTransition('Under Investigation')}
                >
                  <Clock size={14} />
                  <span>Reopen Investigation</span>
                </button>
              )}
            </div>
          </article>

          <article className="cmp-section-card">
            <h3 className="cmp-section-heading">
              <Clock size={16} strokeWidth={1.9} aria-hidden="true" />
              <span>Activity Log ({complaint.activityLog?.length || 0})</span>
            </h3>
            {!complaint.activityLog || complaint.activityLog.length === 0 ? (
              <div className="support-thread-empty">No activity logged yet.</div>
            ) : (
              <div className="cmp-timeline-list">
                {complaint.activityLog.map((act, idx) => (
                  <div key={act._id || idx} className="cmp-timeline-item">
                    <div className="cmp-timeline-head">
                      <strong>{act.action}</strong>
                      <span>{fmtDateTime(act.createdAt)}</span>
                    </div>
                    <div className="cmp-timeline-actor">
                      {act.actorName || act.actorEmail}
                      {act.actorRole ? ` (${act.actorRole})` : ''}
                    </div>
                    {act.note && <div className="cmp-timeline-note">{act.note}</div>}
                  </div>
                ))}
              </div>
            )}
          </article>
        </div>
      </div>
    </section>
  );
}
