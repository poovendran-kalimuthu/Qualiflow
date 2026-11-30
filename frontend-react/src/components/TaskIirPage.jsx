import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Lock,
  Minus,
  Plus,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import CustomSelect from './CustomSelect.jsx';
import {
  canUserWorkOnTask,
  isTaskAccepted,
  isTaskAssigned,
  isTaskAssignee,
} from '../utils/taskAccess.js';

const DISPOSITION_OPTIONS = [
  'Accepted',
  'Accepted with Deviation',
  'Rejected / Hold',
];

const CHECK_RESULTS = ['Pass', 'Fail', 'N/A'];
const MAX_SAMPLE_COLUMNS = 20;

const PREDEFINED_INSTRUMENTS = [
  'Vernier Caliper',
  'Digital Vernier Caliper',
  'Outside Micrometer',
  'Inside Micrometer',
  'Depth Micrometer',
  'Height Gauge',
  'Dial Indicator / Plunger Dial',
  'Bore Gauge',
  'Pin Gauge / Plug Gauge',
  'Thread Ring / Plug Gauge',
  'Feeler Gauge',
  'Radius Gauge',
  'Bevel Protractor',
  'Surface Roughness Tester',
  'CMM (Coordinate Measuring Machine)',
  'Profile Projector',
  'Hardness Tester (Rockwell / Shore)',
  'Weighing Scale / Balance',
  'Torque Wrench',
  'Visual Inspection',
  'Multimeter',
  'LCR Meter',
  'Oscilloscope',
];

const PREDEFINED_UOMS = [
  'mm',
  'µm',
  'cm',
  'm',
  'inch',
  'deg (°)',
  'HRC',
  'HRB',
  'HV',
  'Shore A',
  'Shore D',
  'Ra (µm)',
  'g',
  'kg',
  'N',
  'N·m',
  'bar',
  'psi',
  '°C',
  'Ω',
  'V',
  'A',
  'Hz',
  '%',
  'Nos',
  'Visual',
];

function clampSampleCount(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.min(MAX_SAMPLE_COLUMNS, Math.floor(num));
}

function getSavedChecks(task) {
  if (task?.iirReport?.checks?.length) {
    const reportCount = clampSampleCount(task.iirReport.sampleCount || 1);
    return task.iirReport.checks.map((c) => {
      const savedSamples =
        Array.isArray(c.samples) && c.samples.length > 0
          ? c.samples.map((s) => String(s ?? ''))
          : c.observed
            ? [String(c.observed)]
            : [];
      const rowCount = clampSampleCount(
        c.sampleCount > 0 ? c.sampleCount : savedSamples.length || reportCount
      );
      return {
        parameter: c.parameter || '',
        specification: c.specification || '',
        instrument: c.instrument || '',
        uom: c.uom || '',
        sampleCount: rowCount,
        hasCustomSampleCount: c.sampleCount > 0 && c.sampleCount !== reportCount,
        samples: savedSamples,
        result: c.result || 'Pass',
      };
    });
  }
  return [];
}

function getTaskSpecEntries(task) {
  const d = task?.details || {};
  const entries = [];
  if (d.partName) entries.push(['Part Name', d.partName]);
  if (d.assemblyName) entries.push(['Assembly Name', d.assemblyName]);
  if (d.deviceName) entries.push(['Device Name', d.deviceName]);
  if (d.deviceModel) entries.push(['Device Model', d.deviceModel]);
  if (d.vendorName || d.supplierName) entries.push(['Vendor Name', d.vendorName || d.supplierName]);
  if (d.partNumber) entries.push(['Part Number', d.partNumber]);
  if (d.serialNumber) entries.push(['Serial / Unit #', d.serialNumber]);
  if (d.grnNumber || d.poOrGrnNumber) entries.push(['GRN / PO', d.grnNumber || d.poOrGrnNumber]);
  if (d.lotNumber) entries.push(['Lot Number', d.lotNumber]);
  if (d.receivedQty) entries.push(['Received Qty', d.receivedQty]);
  if (d.sampleQty && !d.receivedQty) entries.push(['Sample Qty', d.sampleQty]);
  if (d.testRigId) entries.push(['Test Rig ID', d.testRigId]);
  if (d.firmwareVersion) entries.push(['Firmware', d.firmwareVersion]);
  if (d.inspectionStage) entries.push(['Device Stage', d.inspectionStage]);
  if (d.productionLine) entries.push(['Production Line', d.productionLine]);
  if (d.batchOrWorkOrder) entries.push(['Batch / Work Order', d.batchOrWorkOrder]);
  if (d.auditType) entries.push(['Inspection Type', d.auditType]);
  return entries;
}

export default function TaskIirPage({
  task,
  currentUser,
  permissions,
  loading = false,
  onBack,
  onAccept,
  onSaveIir,
}) {
  const [inspectionDate, setInspectionDate] = useState(
    () => new Date().toISOString().slice(0, 10)
  );
  const [sampleCount, setSampleCount] = useState(3);
  const [sampledQty, setSampledQty] = useState('');
  const [acceptedQty, setAcceptedQty] = useState('');
  const [rejectedQty, setRejectedQty] = useState('0');
  const [disposition, setDisposition] = useState('Accepted');
  const [checks, setChecks] = useState([]);
  const [remarks, setRemarks] = useState('');
  const [formError, setFormError] = useState('');
  const [busyAction, setBusyAction] = useState('');

  useEffect(() => {
    if (!task) return;
    const report = task.iirReport || {};
    const defaultReceived = Number(task.details?.receivedQty || task.details?.sampleQty || 0);
    const initialSampled =
      report.sampledQty > 0 ? report.sampledQty : defaultReceived > 0 ? defaultReceived : 1;

    const savedChecks = getSavedChecks(task);
    const maxSavedSamples = savedChecks.reduce(
      (max, c) => Math.max(max, c.samples?.length || 0),
      0
    );
    const initialSampleCount =
      report.sampleCount > 0
        ? clampSampleCount(report.sampleCount)
        : maxSavedSamples > 0
          ? clampSampleCount(maxSavedSamples)
          : clampSampleCount(Math.min(5, Math.max(2, initialSampled)));

    setInspectionDate(report.inspectionDate || new Date().toISOString().slice(0, 10));
    setSampleCount(initialSampleCount);
    setSampledQty(String(initialSampled));
    setAcceptedQty(
      report.acceptedQty !== undefined && report.sampledQty > 0
        ? String(report.acceptedQty)
        : String(initialSampled)
    );
    setRejectedQty(
      report.rejectedQty !== undefined && report.sampledQty > 0
        ? String(report.rejectedQty)
        : '0'
    );
    setDisposition(report.disposition || 'Accepted');
    setChecks(savedChecks);
    setRemarks(report.remarks || '');
    setFormError('');
  }, [task]);

  const specEntries = useMemo(() => getTaskSpecEntries(task), [task]);

  if (loading && !task) {
    return (
      <section className="panel" aria-label="Loading IIR">
        <div className="panel-header">
          <div>
            <h2>Loading Inspection Report (IIR)...</h2>
            <p className="panel-subtitle">Fetching inspection specification and parameters.</p>
          </div>
          <button type="button" className="btn btn-ghost tm-btn-icon" onClick={onBack}>
            <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
            <span>Back to Tasks</span>
          </button>
        </div>
      </section>
    );
  }

  if (!task) {
    return (
      <section className="panel" aria-label="IIR Not Found">
        <div className="panel-header">
          <div>
            <h2>Task Not Found</h2>
            <p className="panel-subtitle">
              The requested inspection task could not be located.
            </p>
          </div>
          <button type="button" className="btn btn-primary tm-btn-icon" onClick={onBack}>
            <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
            <span>Back to Task Manager</span>
          </button>
        </div>
      </section>
    );
  }

  const isCompleted = task.status === 'Complete';
  const hasPermission = Boolean(permissions?.update);
  const accepted = isTaskAccepted(task);
  const isAssignee = isTaskAssignee(task, currentUser);
  const needsAcceptance = !isCompleted && !accepted && (isAssignee || !isTaskAssigned(task));
  const canWork =
    hasPermission && !isCompleted && accepted && canUserWorkOnTask(task, currentUser);
  const isLocked = isTaskAssigned(task) && !canUserWorkOnTask(task, currentUser);
  const isMechanical = task.subCategory === 'Mechanical components Inward';

  const sampledNum = Number(sampledQty || 0);
  const acceptedNum = Number(acceptedQty || 0);
  const rejectedNum = Number(rejectedQty || 0);
  const qtyMatched = sampledNum > 0 && acceptedNum + rejectedNum === sampledNum;
  const configuredChecks = checks
    .map((row, idx) => ({ row, idx }))
    .filter(({ row }) => row.parameter.trim().length > 0);

  function updateDefaultSampleCount(nextVal) {
    const next = clampSampleCount(nextVal);
    setSampleCount(next);
    setChecks((prev) =>
      prev.map((row) => (row.hasCustomSampleCount ? row : { ...row, sampleCount: next }))
    );
  }

  function updateRowSampleCount(rowIndex, nextVal) {
    const next = clampSampleCount(nextVal);
    setChecks((prev) =>
      prev.map((row, idx) =>
        idx === rowIndex
          ? {
              ...row,
              sampleCount: next,
              hasCustomSampleCount: true,
              samples: Array.from(
                { length: Math.max(next, row.samples?.length || 0) },
                (_, i) => row.samples?.[i] ?? ''
              ),
            }
          : row
      )
    );
  }

  function updateCheckField(index, field, value) {
    setChecks((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
  }

  function updateSampleReading(rowIndex, sampleIdx, value) {
    setChecks((prev) =>
      prev.map((row, idx) => {
        if (idx !== rowIndex) return row;
        const rowCount = clampSampleCount(row.sampleCount || sampleCount);
        const nextSamples = Array.from(
          { length: Math.max(rowCount, row.samples?.length || 0) },
          (_, i) => (row.samples?.[i] ?? '')
        );
        nextSamples[sampleIdx] = value;
        return { ...row, samples: nextSamples };
      })
    );
  }

  function addCheckRow() {
    setChecks((prev) => [
      ...prev,
      {
        parameter: '',
        specification: '',
        instrument: '',
        uom: '',
        sampleCount,
        hasCustomSampleCount: false,
        samples: Array.from({ length: sampleCount }, () => ''),
        result: 'Pass',
      },
    ]);
  }

  function removeCheckRow(index) {
    setChecks((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleAction(action) {
    setFormError('');
    if (!canWork) return;

    const cleanChecks = checks
      .map((c) => {
        const rowCount = clampSampleCount(c.sampleCount || sampleCount);
        const slicedSamples = Array.from({ length: rowCount }, (_, idx) =>
          String(c.samples?.[idx] ?? '').trim()
        );
        return {
          parameter: c.parameter.trim(),
          specification: c.specification.trim(),
          instrument: (c.instrument || '').trim(),
          uom: (c.uom || '').trim(),
          sampleCount: rowCount,
          samples: slicedSamples,
          observed: slicedSamples.filter(Boolean).join(', '),
          result: c.result || 'Pass',
        };
      })
      .filter(
        (c) =>
          c.parameter ||
          c.specification ||
          c.instrument ||
          c.uom ||
          c.samples.some(Boolean)
      );

    if (action === 'complete') {
      if (!Number.isFinite(sampledNum) || sampledNum <= 0) {
        setFormError('Sampled / Inspected quantity must be greater than 0.');
        return;
      }
      if (!Number.isFinite(acceptedNum) || acceptedNum < 0 || !Number.isFinite(rejectedNum) || rejectedNum < 0) {
        setFormError('Accepted and Rejected quantities cannot be negative.');
        return;
      }
      if (acceptedNum + rejectedNum !== sampledNum) {
        setFormError('Accepted Qty + Rejected Qty must equal Sampled Qty.');
        return;
      }
      const incompleteRow = cleanChecks.find((c) => {
        const rowCount = clampSampleCount(c.sampleCount || sampleCount);
        const allSamplesFilled =
          c.samples.length === rowCount && c.samples.every((val) => val.length > 0);
        if (isMechanical) {
          return !c.parameter || !c.specification || !c.instrument || !c.uom || !allSamplesFilled;
        }
        return !c.parameter || !allSamplesFilled;
      });
      if (incompleteRow) {
        const rowCount = clampSampleCount(incompleteRow.sampleCount || sampleCount);
        const paramLabel = incompleteRow.parameter || 'this parameter';
        setFormError(
          isMechanical
            ? `Fill Parameter, Required Specification, Instrument, UOM, and all ${rowCount} sample reading(s) for ${paramLabel}.`
            : `Fill Parameter name and all ${rowCount} sample reading(s) for ${paramLabel}.`
        );
        return;
      }
    }

    setBusyAction(action);
    try {
      await onSaveIir(task._id, {
        action,
        inspectionDate,
        sampleCount,
        sampledQty: Number.isFinite(sampledNum) ? sampledNum : 0,
        acceptedQty: Number.isFinite(acceptedNum) ? acceptedNum : 0,
        rejectedQty: Number.isFinite(rejectedNum) ? rejectedNum : 0,
        disposition,
        checks: cleanChecks,
        remarks: remarks.trim(),
      });
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusyAction('');
    }
  }

  return (
    <section className="iir-page" aria-label="Incoming Inspection Report Workspace">
      <div className="iir-topbar">
        <button type="button" className="btn btn-ghost tm-btn-icon" onClick={onBack}>
          <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
          <span>Task Manager</span>
        </button>

        <div className="iir-topbar-badges">
          <span className="kb-code-pill">{task.taskCode}</span>
          <span className="kb-priority-pill kb-tag-medium">{task.priority}</span>
          <span
            className={`kb-status-pill ${
              task.status === 'Complete'
                ? 'kb-count-complete'
                : task.status === 'Review'
                  ? 'kb-count-review'
                  : task.status === 'In Progress'
                    ? 'kb-count-progress'
                    : 'kb-count-todo'
            }`}
          >
            {task.status}
          </span>
        </div>
      </div>

      <article className="iir-sheet">
        <header className="iir-sheet-header">
          <div className="iir-sheet-title-col">
            <div className="iir-sheet-kicker">
              <span>{task.category}</span>
              {task.subCategory && (
                <>
                  <span className="iir-dot-sep" aria-hidden="true">·</span>
                  <span>{task.subCategory}</span>
                </>
              )}
            </div>
            <h1>{task.title}</h1>
          </div>

          <div className="iir-sheet-owners">
            <div className="iir-owner-pair">
              <span className="iir-owner-label">Inspector</span>
              <strong>{task.assignedTo || 'Unassigned'}</strong>
            </div>
            {(task.assignedByName || task.assignedBy || task.createdBy) && (
              <div className="iir-owner-pair">
                <span className="iir-owner-label">Assigned By</span>
                <strong>{task.assignedByName || task.assignedBy || task.createdBy}</strong>
              </div>
            )}
            {task.dueDate && (
              <div className="iir-owner-pair">
                <span className="iir-owner-label">Due Date</span>
                <strong>{task.dueDate}</strong>
              </div>
            )}
          </div>
        </header>

        {(isCompleted || isLocked || needsAcceptance || (!accepted && !isCompleted) || formError) && (
          <div className="iir-sheet-alerts">
            {isCompleted && (
              <div className="notice-info" role="status">
                <span className="tm-path-crumb">
                  <CheckCircle2 size={16} strokeWidth={1.85} aria-hidden="true" />
                  <span>
                    Completed by{' '}
                    <strong>
                      {task.iirReport?.completedByName || task.iirReport?.completedBy || task.assignedTo}
                    </strong>
                    {task.iirReport?.completedAt
                      ? ` on ${new Date(task.iirReport.completedAt).toLocaleString()}`
                      : ''}
                    .
                  </span>
                </span>
              </div>
            )}

            {isLocked && !isCompleted && (
              <div className="iir-lock-banner" role="status">
                <Lock size={15} strokeWidth={1.85} aria-hidden="true" />
                <span>
                  Read-only — only <strong>{task.assignedTo || 'the assigned inspector'}</strong> and{' '}
                  <strong>{task.assignedByName || task.assignedBy || task.createdBy}</strong> can edit this report.
                </span>
              </div>
            )}

            {needsAcceptance && (
              <div className="notice-info" role="status">
                <span>
                  <strong>Acceptance Required:</strong> Accept this task to assign an IIR number and unlock QC entry.
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ height: '36px' }}
                  onClick={() => onAccept?.(task)}
                >
                  Accept &amp; Start QC
                </button>
              </div>
            )}

            {!accepted && !needsAcceptance && !isLocked && !isCompleted && (
              <div className="iir-pending-banner" role="status">
                <span>
                  Awaiting acceptance by <strong>{task.assignedTo || 'assigned inspector'}</strong>.
                </span>
              </div>
            )}

            {formError && (
              <div className="auth-error" role="alert">
                {formError}
              </div>
            )}
          </div>
        )}

        <div className="iir-ledger" aria-label="Inspection Specification Ledger">
          <div className={`iir-ledger-cell ${task.iirNumber ? 'is-ref' : 'is-pending'}`}>
            <span className="iir-ledger-label">IIR Reference</span>
            <strong className="iir-ledger-value">
              {task.iirNumber || 'Pending acceptance'}
            </strong>
          </div>
          {specEntries.map(([label, val]) => (
            <div key={label} className="iir-ledger-cell">
              <span className="iir-ledger-label">{label}</span>
              <strong className="iir-ledger-value">{val}</strong>
            </div>
          ))}
        </div>

        {/* Band 1: Parameter Configuration */}
        <section className="iir-band" aria-label="Parameters">
          <div className="iir-band-head">
            <div className="iir-band-title">
              <h2>Parameters</h2>
              <span className="iir-count-tag">{checks.length}</span>
            </div>

            <div className="iir-param-toolbar">
              <div className="iir-sample-stepper" aria-label="Default samples per parameter">
                <span className="iir-stepper-label">Default Samples</span>
                <button
                  type="button"
                  className="iir-stepper-btn"
                  disabled={!canWork || sampleCount <= 1}
                  aria-label="Decrease default sample count"
                  onClick={() => updateDefaultSampleCount(sampleCount - 1)}
                >
                  <Minus size={14} strokeWidth={2} />
                </button>
                <input
                  type="number"
                  className="iir-stepper-input"
                  min="1"
                  max={MAX_SAMPLE_COLUMNS}
                  aria-label="Default samples per parameter"
                  disabled={!canWork}
                  value={sampleCount}
                  onChange={(e) => updateDefaultSampleCount(e.target.value)}
                />
                <button
                  type="button"
                  className="iir-stepper-btn"
                  disabled={!canWork || sampleCount >= MAX_SAMPLE_COLUMNS}
                  aria-label="Increase default sample count"
                  onClick={() => updateDefaultSampleCount(sampleCount + 1)}
                >
                  <Plus size={14} strokeWidth={2} />
                </button>
              </div>

              {canWork && (
                <button
                  type="button"
                  className="btn btn-primary tm-btn-icon"
                  onClick={addCheckRow}
                >
                  <Plus size={15} strokeWidth={2} aria-hidden="true" />
                  <span>Add Parameter</span>
                </button>
              )}
            </div>
          </div>

          {checks.length === 0 ? (
            <div className="iir-empty-rule">
              {canWork
                ? 'No inspection parameters added. Select Add Parameter to begin.'
                : 'No inspection parameters recorded.'}
            </div>
          ) : (
            <>
              <div className={`iir-param-table ${isMechanical ? 'is-mechanical' : ''}`}>
                <div className="iir-param-table-head" aria-hidden="true">
                  <span>#</span>
                  <span>{isMechanical ? 'Parameter *' : 'Check Parameter *'}</span>
                  <span>{isMechanical ? 'Required Specification *' : 'Specification / Criteria'}</span>
                  {isMechanical && <span>Instrument *</span>}
                  {isMechanical && <span>UOM *</span>}
                  {canWork && <span />}
                </div>

                {checks.map((row, idx) => (
                  <div key={idx} className="iir-param-table-row">
                    <span className="iir-row-num">{String(idx + 1).padStart(2, '0')}</span>

                    <div className="iir-cell-field">
                      <label htmlFor={`check-param-${idx}`} className="iir-mobile-label">
                        {isMechanical ? 'Parameter *' : 'Check Parameter *'}
                      </label>
                      <input
                        id={`check-param-${idx}`}
                        type="text"
                        disabled={!canWork}
                        placeholder={
                          isMechanical ? 'e.g. Outer Diameter' : 'e.g. Visual Finish'
                        }
                        value={row.parameter}
                        onChange={(e) => updateCheckField(idx, 'parameter', e.target.value)}
                      />
                    </div>

                    <div className="iir-cell-field">
                      <label htmlFor={`check-spec-${idx}`} className="iir-mobile-label">
                        {isMechanical ? 'Required Specification *' : 'Specification'}
                      </label>
                      <input
                        id={`check-spec-${idx}`}
                        type="text"
                        disabled={!canWork}
                        placeholder={isMechanical ? 'e.g. 24.50 ± 0.05' : 'Tolerance / limit'}
                        value={row.specification}
                        onChange={(e) => updateCheckField(idx, 'specification', e.target.value)}
                      />
                    </div>

                    {isMechanical && (
                      <>
                        <div className="iir-cell-field">
                          <label htmlFor={`check-inst-${idx}`} className="iir-mobile-label">
                            Instrument *
                          </label>
                          <CustomSelect
                            id={`check-inst-${idx}`}
                            ariaLabel={`Instrument for parameter ${idx + 1}`}
                            disabled={!canWork}
                            value={row.instrument || ''}
                            placeholder="Select instrument"
                            searchPlaceholder="Search or type instrument..."
                            options={PREDEFINED_INSTRUMENTS}
                            allowCustom
                            onChange={(val) => updateCheckField(idx, 'instrument', val)}
                          />
                        </div>

                        <div className="iir-cell-field">
                          <label htmlFor={`check-uom-${idx}`} className="iir-mobile-label">
                            UOM *
                          </label>
                          <CustomSelect
                            id={`check-uom-${idx}`}
                            ariaLabel={`UOM for parameter ${idx + 1}`}
                            disabled={!canWork}
                            value={row.uom || ''}
                            placeholder="UOM"
                            searchPlaceholder="Search or type UOM..."
                            options={PREDEFINED_UOMS}
                            allowCustom
                            onChange={(val) => updateCheckField(idx, 'uom', val)}
                          />
                        </div>
                      </>
                    )}

                    {canWork && (
                      <div className="iir-param-actions">
                        <button
                          type="button"
                          className="iir-row-remove"
                          aria-label={`Remove parameter ${idx + 1}`}
                          onClick={() => removeCheckRow(idx)}
                        >
                          <Trash2 size={14} strokeWidth={1.75} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {configuredChecks.length === 0 && (
                <p className="iir-param-helper-note">
                  Enter a Parameter name to open its sample measurement row below.
                </p>
              )}
            </>
          )}
        </section>

        {/* Band 2: Sample Measurements */}
        {configuredChecks.length > 0 && (
          <section className="iir-band" aria-label="Sample Measurements">
            <div className="iir-band-head">
              <div className="iir-band-title">
                <h2>Sample Measurements</h2>
                <span className="iir-count-tag">{configuredChecks.length}</span>
              </div>
            </div>

            <div className="iir-measurements-list">
              {configuredChecks.map(({ row, idx: rowIdx }, displayIdx) => {
                const rowSampleCount = clampSampleCount(row.sampleCount || sampleCount);
                const rowSampleIndices = Array.from({ length: rowSampleCount }, (_, i) => i);
                const specMeta = [
                  row.specification,
                  row.uom,
                  row.instrument,
                ]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <div key={rowIdx} className="iir-measure-block">
                    <div className="iir-measure-head">
                      <div className="iir-measure-info">
                        <span className="iir-row-num">
                          {String(displayIdx + 1).padStart(2, '0')}
                        </span>
                        <div className="iir-measure-heading">
                          <strong>{row.parameter.trim()}</strong>
                          {specMeta && <span className="iir-measure-spec">{specMeta}</span>}
                        </div>
                      </div>

                      <div className="iir-samples-card-controls">
                        <div
                          className="iir-sample-stepper is-compact"
                          aria-label={`Sample count for ${row.parameter.trim()}`}
                        >
                          <span className="iir-stepper-label">Samples</span>
                          <button
                            type="button"
                            className="iir-stepper-btn"
                            disabled={!canWork || rowSampleCount <= 1}
                            aria-label={`Decrease samples for ${row.parameter.trim()}`}
                            onClick={() => updateRowSampleCount(rowIdx, rowSampleCount - 1)}
                          >
                            <Minus size={13} strokeWidth={2} />
                          </button>
                          <input
                            type="number"
                            className="iir-stepper-input"
                            min="1"
                            max={MAX_SAMPLE_COLUMNS}
                            aria-label={`Number of samples for ${row.parameter.trim()}`}
                            disabled={!canWork}
                            value={rowSampleCount}
                            onChange={(e) => updateRowSampleCount(rowIdx, e.target.value)}
                          />
                          <button
                            type="button"
                            className="iir-stepper-btn"
                            disabled={!canWork || rowSampleCount >= MAX_SAMPLE_COLUMNS}
                            aria-label={`Increase samples for ${row.parameter.trim()}`}
                            onClick={() => updateRowSampleCount(rowIdx, rowSampleCount + 1)}
                          >
                            <Plus size={13} strokeWidth={2} />
                          </button>
                        </div>

                        <div
                          className="iir-segmented"
                          role="radiogroup"
                          aria-label={`Result for ${row.parameter || rowIdx + 1}`}
                        >
                          {CHECK_RESULTS.map((resOpt) => (
                            <button
                              key={resOpt}
                              type="button"
                              disabled={!canWork}
                              className={`iir-seg-btn tone-${resOpt.toLowerCase().replace('/', '')} ${
                                row.result === resOpt ? 'is-selected' : ''
                              }`}
                              onClick={() => updateCheckField(rowIdx, 'result', resOpt)}
                            >
                              {resOpt}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="iir-samples-grid">
                      {rowSampleIndices.map((sIdx) => (
                        <div key={sIdx} className="iir-sample-field">
                          <label htmlFor={`sample-${rowIdx}-${sIdx}`}>
                            Sample {sIdx + 1}
                          </label>
                          <input
                            id={`sample-${rowIdx}-${sIdx}`}
                            type="text"
                            disabled={!canWork}
                            placeholder={row.uom || `S${sIdx + 1}`}
                            value={row.samples?.[sIdx] ?? ''}
                            onChange={(e) => updateSampleReading(rowIdx, sIdx, e.target.value)}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Band 3: Lot Disposition & Sign-Off */}
        <section className="iir-band" aria-label="Lot Disposition and Sign-Off">
          <div className="iir-band-head">
            <div className="iir-band-title">
              <h2>Lot Disposition &amp; Sign-Off</h2>
            </div>
            <span className={`iir-balance-pill ${qtyMatched ? 'is-valid' : 'is-warn'}`}>
              {acceptedNum + rejectedNum} / {sampledNum || 0} accounted
            </span>
          </div>

          <div className="iir-qty-grid">
            <div className="iir-cell-field">
              <label htmlFor="iir-date">Inspection Date</label>
              <input
                id="iir-date"
                type="date"
                disabled={!canWork}
                value={inspectionDate}
                onChange={(e) => setInspectionDate(e.target.value)}
              />
            </div>

            <div className="iir-cell-field">
              <label htmlFor="iir-sampled">Sampled Qty *</label>
              <input
                id="iir-sampled"
                type="number"
                min="1"
                disabled={!canWork}
                value={sampledQty}
                onChange={(e) => setSampledQty(e.target.value)}
              />
            </div>

            <div className="iir-cell-field">
              <label htmlFor="iir-accepted">Accepted Qty *</label>
              <input
                id="iir-accepted"
                type="number"
                min="0"
                disabled={!canWork}
                value={acceptedQty}
                onChange={(e) => {
                  const nextAcc = e.target.value;
                  setAcceptedQty(nextAcc);
                  const accN = Number(nextAcc);
                  if (Number.isFinite(accN) && sampledNum >= accN && accN >= 0) {
                    setRejectedQty(String(sampledNum - accN));
                  }
                }}
              />
            </div>

            <div className="iir-cell-field">
              <label htmlFor="iir-rejected">Rejected Qty *</label>
              <input
                id="iir-rejected"
                type="number"
                min="0"
                disabled={!canWork}
                value={rejectedQty}
                onChange={(e) => setRejectedQty(e.target.value)}
              />
            </div>

            <div className="iir-cell-field">
              <label htmlFor="iir-disposition">Disposition</label>
              <CustomSelect
                id="iir-disposition"
                ariaLabel="Overall Disposition"
                disabled={!canWork}
                value={disposition}
                options={DISPOSITION_OPTIONS}
                onChange={(val) => setDisposition(val)}
              />
            </div>
          </div>

          <div className="iir-remarks-block">
            <label htmlFor="iir-remarks">Inspector Remarks</label>
            <textarea
              id="iir-remarks"
              rows={3}
              disabled={!canWork}
              placeholder="Deviations, NCR reference, calibration IDs, or release notes..."
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
          </div>
        </section>

        <footer className="iir-sheet-footer">
          <button type="button" className="btn btn-ghost tm-btn-icon" onClick={onBack}>
            <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
            <span>Back to Tasks</span>
          </button>

          {canWork && (
            <div className="iir-footer-right">
              <button
                type="button"
                className="btn btn-ghost tm-btn-icon"
                disabled={Boolean(busyAction)}
                onClick={() => handleAction('draft')}
              >
                <Save size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>{busyAction === 'draft' ? 'Saving...' : 'Save Draft'}</span>
              </button>

              {task.status !== 'Review' && (
                <button
                  type="button"
                  className="btn btn-ghost tm-btn-icon"
                  disabled={Boolean(busyAction)}
                  onClick={() => handleAction('review')}
                >
                  <Send size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span>{busyAction === 'review' ? 'Submitting...' : 'Send to Review'}</span>
                </button>
              )}

              <button
                type="button"
                className="btn btn-primary tm-btn-icon"
                disabled={Boolean(busyAction)}
                onClick={() => handleAction('complete')}
              >
                <CheckCircle2 size={15} strokeWidth={1.85} aria-hidden="true" />
                <span>{busyAction === 'complete' ? 'Completing IIR...' : 'Complete IIR'}</span>
              </button>
            </div>
          )}
        </footer>
      </article>
    </section>
  );
}
