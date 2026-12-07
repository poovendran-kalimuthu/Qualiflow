import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  FileDown,
  Keyboard,
  Lock,
  Pencil,
  Plus,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import CustomSelect, { focusAdjacentField } from './CustomSelect.jsx';
import Modal from './Modal.jsx';
import { IirSkeletonSheet } from './SkeletonLoaders.jsx';
import { TaskOverviewTimelineSection } from './TaskTimelineOverview.jsx';
import ConditionalApprovalSection from './ConditionalApprovalSection.jsx';
import { getConditionalApprovalSummary } from '../utils/conditionalApprovalHelpers.js';
import { downloadIirPdfReport } from '../utils/iirPdfReport.js';
import { reportAlert } from '../utils/toastBus.js';
import {
  canApproveSubmittedIir,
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

const CHECKPOINT_SUBCATEGORIES = [
  'Sub - Assembly QC',
  'Electrical & Electronics components Inward',
  'Bought - out (Consumables)',
];

const CHECKPOINT_RESULT_OPTIONS = ['Pass', 'Fail', 'N/A'];

const PREDEFINED_CHECKPOINTS = [
  'Visual Inspection / Physical Condition',
  'Continuity / Polarity Check',
  'Insulation Resistance / Hi-Pot',
  'Voltage / Current Output Test',
  'Functional / Operational Test',
  'Solder Joint / Termination Quality',
  'Component Value / Rating Verification',
  'Mechanical Fitment / Fastening',
  'Torque / Assembly Alignment',
  'Dimensions / Mounting Check',
  'CoA / Test Certificate Verification',
  'Marking / Labeling / Packaging',
  'Quantity & Batch Verification',
];

const MAX_SAMPLE_COLUMNS = 20;

const PREDEFINED_PARAMETERS = [
  'Outer Diameter (OD)',
  'Inner Diameter (ID)',
  'Length',
  'Width',
  'Height / Thickness',
  'Wall Thickness',
  'Hole Diameter',
  'Center-to-Center Distance',
  'Thread Pitch / Go-NoGo',
  'Chamfer / Radius',
  'Surface Finish (Ra)',
  'Concentricity / Runout',
  'Flatness / Straightness',
  'Perpendicularity',
  'Hardness',
  'Weight',
  'Coating / Plating Thickness',
  'Visual Finish / Burrs',
  'Marking / Labeling',
  'Continuity / Resistance',
  'Voltage / Current Output',
  'Insulation Resistance',
  'Solder Joint Quality',
  'Dimensional Fitment',
];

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

const PREDEFINED_REJECTION_REASONS = [
  'Out of Dimensional Tolerance',
  'Surface Finish / Burrs / Scratches',
  'Corrosion / Contamination',
  'Damaged in Transit / Packaging',
  'Missing / Incorrect Part Marking',
  'CoA / Test Report Missing',
  'Electrical / Functional Failure',
  'Wrong Material / Specification',
];

function isDimensionalRejectionReason(reason = '') {
  const text = String(reason || '').trim().toLowerCase();
  return text === 'out of dimensional tolerance' || text.includes('dimension');
}

function clampSampleCount(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.min(MAX_SAMPLE_COLUMNS, Math.floor(num));
}

function getBalancedStripCols(count) {
  const n = clampSampleCount(count);
  if (n <= 10) return n;
  if (n === 15) return 5;
  return Math.ceil(n / 2);
}

function parsePositiveSampleCount(val) {
  const raw = String(val ?? '').trim();
  if (!raw) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 1) return null;
  return Math.min(MAX_SAMPLE_COLUMNS, Math.floor(num));
}

function getFirstMissingParamField(row, idx, isMechanical, isCheckpointsMode = false) {
  if (isCheckpointsMode) {
    if (!String(row?.parameter || '').trim()) {
      return { id: `check-param-${idx}`, label: 'Check point' };
    }
    if (row?.result !== 'N/A') {
      const tested = Number(row?.testedQty);
      if (!String(row?.testedQty ?? '').trim() || !Number.isFinite(tested) || tested <= 0) {
        return { id: `check-tested-${idx}`, label: 'Tested QTY' };
      }
      const passedRaw = String(row?.passedQty ?? '').trim();
      const passed = Number(row?.passedQty);
      if (passedRaw === '' || !Number.isFinite(passed) || passed < 0 || passed > tested) {
        return { id: `check-passed-${idx}`, label: 'Passed QTY' };
      }
    }
    return null;
  }
  if (!String(row?.parameter || '').trim()) {
    return { id: `check-param-${idx}`, label: 'Parameter' };
  }
  if (isMechanical && !String(row?.specification || '').trim()) {
    return { id: `check-spec-${idx}`, label: 'Required Specification' };
  }
  if (isMechanical && !String(row?.instrument || '').trim()) {
    return { id: `check-inst-${idx}`, label: 'Instrument' };
  }
  if (isMechanical && !String(row?.uom || '').trim()) {
    return { id: `check-uom-${idx}`, label: 'UOM' };
  }
  if (!parsePositiveSampleCount(row?.sampleCount)) {
    return { id: `check-samples-${idx}`, label: 'No. of Samples' };
  }
  return null;
}

function getSampleUsageStats(samples = [], count = 1) {
  const limit = clampSampleCount(count);
  const stats = new Map();
  let emptyCount = 0;

  for (let i = 0; i < limit; i += 1) {
    const val = String(samples?.[i] ?? '').trim();
    if (!val) {
      emptyCount += 1;
      continue;
    }
    const prev = stats.get(val);
    stats.set(val, { count: (prev?.count || 0) + 1, lastIdx: i });
  }

  let mostUsedValue = '';
  let mostUsedCount = 0;
  let bestLastIdx = -1;
  for (const [val, info] of stats.entries()) {
    if (
      info.count > mostUsedCount ||
      (info.count === mostUsedCount && info.lastIdx > bestLastIdx)
    ) {
      mostUsedValue = val;
      mostUsedCount = info.count;
      bestLastIdx = info.lastIdx;
    }
  }

  return { mostUsedValue, mostUsedCount, emptyCount };
}

function getMostUsedSampleValue(samples = [], count = 1) {
  const { mostUsedValue, emptyCount } = getSampleUsageStats(samples, count);
  return emptyCount > 0 && mostUsedValue ? mostUsedValue : '';
}

function getRepeatedSampleSuggestion(samples = [], count = 1) {
  const { mostUsedValue, mostUsedCount, emptyCount } = getSampleUsageStats(samples, count);
  if (mostUsedCount < 2 || emptyCount === 0 || !mostUsedValue) return null;
  return { value: mostUsedValue, emptyCount };
}

function parseStrictNumber(raw) {
  const s = String(raw ?? '').trim();
  if (!s || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function roundCalc(num) {
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 1e6) / 1e6;
}

function formatCalcNumber(num) {
  if (!Number.isFinite(num)) return '';
  return String(roundCalc(num));
}

function analyzeParameterRow(row, fallbackSampleCount = 1) {
  const parsedCount = parsePositiveSampleCount(row?.sampleCount);
  const hasSampleCount = parsedCount !== null;
  const rowSampleCount = parsedCount || clampSampleCount(fallbackSampleCount);
  const nominal = parseStrictNumber(row?.specification);
  const tolMinusStr = String(row?.toleranceMinus ?? '').trim();
  const tolPlusStr = String(row?.tolerancePlus ?? '').trim();
  const tolMinusVal = parseStrictNumber(tolMinusStr);
  const tolPlusVal = parseStrictNumber(tolPlusStr);

  const hasLimits = nominal !== null && (tolMinusVal !== null || tolPlusVal !== null);
  let minLimit = null;
  let maxLimit = null;

  if (hasLimits) {
    const lowerDelta =
      tolMinusVal === null
        ? 0
        : tolMinusStr.startsWith('+')
          ? Math.abs(tolMinusVal)
          : -Math.abs(tolMinusVal);
    const upperDelta =
      tolPlusVal === null
        ? 0
        : tolPlusStr.startsWith('-')
          ? -Math.abs(tolPlusVal)
          : Math.abs(tolPlusVal);
    const boundA = roundCalc(nominal + lowerDelta);
    const boundB = roundCalc(nominal + upperDelta);
    minLimit = Math.min(boundA, boundB);
    maxLimit = Math.max(boundA, boundB);
  }

  const sampleEvals = [];
  const numericValues = [];
  let inSpecCount = 0;
  let outOfSpecCount = 0;

  for (let i = 0; i < rowSampleCount; i += 1) {
    const raw = String(row?.samples?.[i] ?? '').trim();
    if (!raw) {
      sampleEvals.push({ status: 'empty', deltaText: '' });
      continue;
    }
    const numVal = parseStrictNumber(raw);
    if (numVal === null) {
      sampleEvals.push({ status: 'text', deltaText: '' });
      continue;
    }
    numericValues.push(numVal);

    if (hasLimits) {
      const diffLow = roundCalc(numVal - minLimit);
      const diffHigh = roundCalc(numVal - maxLimit);
      if (numVal >= minLimit - 1e-9 && numVal <= maxLimit + 1e-9) {
        inSpecCount += 1;
        sampleEvals.push({ status: 'pass', deltaText: 'In spec' });
      } else if (diffHigh > 1e-9) {
        outOfSpecCount += 1;
        sampleEvals.push({ status: 'fail', deltaText: `+${formatCalcNumber(diffHigh)} over` });
      } else {
        outOfSpecCount += 1;
        sampleEvals.push({ status: 'fail', deltaText: `${formatCalcNumber(diffLow)} under` });
      }
    } else {
      sampleEvals.push({ status: 'neutral', deltaText: '' });
    }
  }

  const evaluatedCount = inSpecCount + outOfSpecCount;
  const minReading = numericValues.length ? Math.min(...numericValues) : null;
  const maxReading = numericValues.length ? Math.max(...numericValues) : null;
  const avgReading = numericValues.length
    ? roundCalc(numericValues.reduce((sum, v) => sum + v, 0) / numericValues.length)
    : null;
  const computedResult =
    hasLimits && evaluatedCount > 0 ? (outOfSpecCount > 0 ? 'Fail' : 'Pass') : null;

  return {
    hasSampleCount,
    rowSampleCount,
    nominal,
    hasLimits,
    minLimit,
    maxLimit,
    sampleEvals,
    numericCount: numericValues.length,
    minReading,
    maxReading,
    avgReading,
    inSpecCount,
    outOfSpecCount,
    evaluatedCount,
    computedResult,
  };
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
      const hasQty =
        c.testedQty > 0 || c.passedQty > 0 || c.rejectedQty > 0;
      return {
        parameter: c.parameter || '',
        specification: c.specification || '',
        tolerancePlus: c.tolerancePlus || '',
        toleranceMinus: c.toleranceMinus || '',
        instrument: c.instrument || '',
        uom: c.uom || '',
        sampleCount: rowCount,
        hasCustomSampleCount: c.sampleCount > 0 && c.sampleCount !== reportCount,
        samples: savedSamples,
        testedQty: c.testedQty > 0 ? String(c.testedQty) : '',
        passedQty: hasQty ? String(c.passedQty ?? 0) : '',
        rejectedQty: hasQty ? String(c.rejectedQty ?? 0) : '',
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
  if (d.deviceModel) entries.push(['Device / Model', d.deviceModel]);
  if (d.inspectionDescription) entries.push(['Inspection Description', d.inspectionDescription]);
  if (d.vendorName || d.supplierName) entries.push(['Vendor Name', d.vendorName || d.supplierName]);
  if (d.partNumber) entries.push(['Part Number', d.partNumber]);
  if (d.serialNumber) entries.push(['Serial / Unit #', d.serialNumber]);
  if (d.grnNumber || d.poOrGrnNumber) entries.push(['GRN / PO', d.grnNumber || d.poOrGrnNumber]);
  if (d.lotNumber) entries.push(['Lot Number', d.lotNumber]);
  if (d.receivedQty) entries.push(['Received Qty', d.receivedQty]);
  if (d.lotTotalQty) entries.push(['Lot Total Qty', d.lotTotalQty]);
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
  ncrs = [],
  currentUser,
  permissions,
  loading = false,
  onBack,
  onAccept,
  onSaveIir,
  onOpenNcrs,
}) {
  const [showOverviewTimeline, setShowOverviewTimeline] = useState(false);
  const [inspectionDate, setInspectionDate] = useState(
    () => new Date().toISOString().slice(0, 10)
  );
  const [sampleCount, setSampleCount] = useState(3);
  const [sampledQty, setSampledQty] = useState('');
  const [acceptedQty, setAcceptedQty] = useState('');
  const [rejectedQty, setRejectedQty] = useState('0');
  const [disposition, setDisposition] = useState('');
  const [ncrNumber, setNcrNumber] = useState('');
  const [grnNumber, setGrnNumber] = useState('');
  const [rejections, setRejections] = useState([]);
  const [checks, setChecks] = useState([]);
  const [remarks, setRemarks] = useState('');
  const [managerReviewNotes, setManagerReviewNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [busyAction, setBusyAction] = useState('');
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [sampleModalIdx, setSampleModalIdx] = useState(null);
  const [modalSkeletonCount, setModalSkeletonCount] = useState(null);
  const [editingParamIdx, setEditingParamIdx] = useState(null);
  const [dismissedFillKey, setDismissedFillKey] = useState('');
  const shortcutActionsRef = useRef(null);
  const sampleResizeTimerRef = useRef(null);
  const loadedTaskVersionRef = useRef('');

  function clearSampleResizeTimer() {
    if (sampleResizeTimerRef.current) {
      window.clearTimeout(sampleResizeTimerRef.current);
      sampleResizeTimerRef.current = null;
    }
  }

  useEffect(() => {
    function onWindowKeyDown(e) {
      shortcutActionsRef.current?.(e);
    }
    window.addEventListener('keydown', onWindowKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', onWindowKeyDown, { capture: true });
      clearSampleResizeTimer();
    };
  }, []);

  useEffect(() => {
    if (!task) {
      loadedTaskVersionRef.current = '';
      return;
    }
    const versionKey = [
      task._id,
      task.updatedAt || '',
      task.status || '',
      task.iirNumber || '',
      task.details?.grnNumber || task.details?.poOrGrnNumber || '',
      task.iirReport?.updatedAt || '',
      task.iirReport?.grnClosed ? '1' : '0',
    ].join('|');
    if (loadedTaskVersionRef.current === versionKey) {
      return;
    }
    loadedTaskVersionRef.current = versionKey;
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

    const hasReceivedLotInit = Number.isFinite(defaultReceived) && defaultReceived > 0;
    const savedAcceptedValid =
      report.acceptedQty !== undefined &&
      report.acceptedQty !== null &&
      (report.sampledQty > 0 || report.acceptedQty > 0 || report.rejectedQty > 0);
    const savedAcceptedVal = savedAcceptedValid ? Number(report.acceptedQty) : 0;
    const initialRejectedVal = savedAcceptedValid
      ? hasReceivedLotInit
        ? Math.max(0, defaultReceived - savedAcceptedVal)
        : Number(report.rejectedQty || 0)
      : 0;

    setInspectionDate(report.inspectionDate || new Date().toISOString().slice(0, 10));
    setSampleCount(initialSampleCount);
    setSampledQty(report.sampledQty > 0 ? String(report.sampledQty) : '');
    setAcceptedQty(savedAcceptedValid ? String(savedAcceptedVal) : '');
    setRejectedQty(String(initialRejectedVal));
    setDisposition(report.disposition || '');
    setNcrNumber(report.ncrNumber || '');
    setGrnNumber(String(task.details?.grnNumber || task.details?.poOrGrnNumber || '').trim());
    setRejections(
      Array.isArray(report.rejections)
        ? report.rejections.map((r) => ({
            qty: r?.qty !== undefined && r?.qty !== null ? String(r.qty) : '',
            reason: String(r?.reason || ''),
            observedMeasurement: String(r?.observedMeasurement || ''),
          }))
        : []
    );
    setChecks(savedChecks);
    setRemarks(report.remarks || '');
    setManagerReviewNotes(report.managerReviewNotes || '');
    setFormError('');
    setSampleModalIdx(null);
    setEditingParamIdx(null);
    setDismissedFillKey('');
  }, [task]);

  const specEntries = useMemo(() => getTaskSpecEntries(task), [task]);
  const linkedNcr = useMemo(
    () => (task ? ncrs.find((n) => n.taskId === task._id) || null : null),
    [ncrs, task]
  );

  const isCompleted = task?.status === 'Complete';
  const isInReview = task?.status === 'Review';
  const isManagerOrAdmin = Boolean(
    currentUser?.permissions?.approvals?.approve ??
      ['QC Manager', 'Administration'].includes(currentUser?.role)
  );
  const canApproveThisIir = task ? canApproveSubmittedIir(task, currentUser) : false;
  const approverDisplayLabel = task
    ? (task.assignedByRole === 'QC Inspector'
        ? task.taskApprovedByName || task.taskApprovedBy
        : task.assignedByName || task.assignedBy || task.createdBy) || 'the assigned Manager/Engineer'
    : 'the assigned Manager/Engineer';
  const acceptedOwnerLabel = task
    ? task.acceptedByName || task.acceptedBy || task.assignedTo || 'the assigned inspector'
    : 'the assigned inspector';
  const isInwardIir =
    task?.category === 'Inward Inspection' && task?.subCategory !== 'Sub - Assembly QC';
  const hasInitialGrn = Boolean(
    String(task?.details?.grnNumber || task?.details?.poOrGrnNumber || '').trim()
  );
  const hasPermission = Boolean(permissions?.update);
  const accepted = task ? isTaskAccepted(task) : false;
  const isAssignee = task ? isTaskAssignee(task, currentUser) : false;
  const needsAcceptance =
    Boolean(task) && !isCompleted && !accepted && (isAssignee || !isTaskAssigned(task));
  const canWork =
    Boolean(task) &&
    hasPermission &&
    !isCompleted &&
    accepted &&
    canUserWorkOnTask(task, currentUser);
  const canEditInspection = canWork && !isInReview;
  const canReviewSubmission = canWork && isInReview && canApproveThisIir;
  const isLocked =
    Boolean(task) &&
    (isTaskAssigned(task) || accepted) &&
    !canUserWorkOnTask(task, currentUser);
  const isMechanical = task?.subCategory === 'Mechanical components Inward';
  const isCheckpointsMode = CHECKPOINT_SUBCATEGORIES.includes(task?.subCategory);

  const rawReceivedLot = Number(task?.details?.receivedQty || task?.details?.sampleQty || 0);
  const hasReceivedLot = Number.isFinite(rawReceivedLot) && rawReceivedLot > 0;
  const hasSampledEntry = String(sampledQty ?? '').trim() !== '';
  const hasAcceptedEntry = String(acceptedQty ?? '').trim() !== '';
  const sampledNum = hasSampledEntry ? Number(sampledQty) : 0;
  const acceptedNum = hasAcceptedEntry ? Number(acceptedQty) : 0;
  const rejectedNum = hasAcceptedEntry
    ? hasReceivedLot
      ? Math.max(0, rawReceivedLot - acceptedNum)
      : Math.max(0, sampledNum - acceptedNum)
    : 0;
  const hasRejectionRows = rejections.length > 0;
  const itemizedRejectedTotal = rejections.reduce((sum, item) => {
    const val = Number(item?.qty || 0);
    return Number.isFinite(val) && val > 0 ? sum + val : sum;
  }, 0);
  const remainingRejectedToAllocate = Math.max(0, rejectedNum - itemizedRejectedTotal);
  const receivedQtyLabel = task?.details?.receivedQty || task?.details?.sampleQty || '—';
  const rateDenominator = hasReceivedLot ? rawReceivedLot : sampledNum;
  const passRatePct =
    rateDenominator > 0 && hasAcceptedEntry && acceptedNum >= 0
      ? Math.min(100, Math.max(0, Math.round((acceptedNum / rateDenominator) * 100)))
      : 0;
  const condSummary = getConditionalApprovalSummary({
    iirReport: task?.iirReport,
    ncr: linkedNcr,
  });
  const showInspectorBaseline = !canEditInspection && condSummary.hasConditionalApproval;
  const displayInspectorAccepted = showInspectorBaseline
    ? condSummary.inspectorAcceptedQty
    : acceptedNum;
  const displayInspectorRejected = showInspectorBaseline
    ? condSummary.inspectorRejectedQty
    : rejectedNum;
  const displayInspectorRatePct = showInspectorBaseline
    ? rateDenominator > 0
      ? Math.min(
          100,
          Math.max(0, Math.round((displayInspectorAccepted / rateDenominator) * 100))
        )
      : 0
    : passRatePct;
  const qtyMatched = hasReceivedLot
    ? hasAcceptedEntry &&
      acceptedNum >= 0 &&
      acceptedNum <= rawReceivedLot &&
      acceptedNum + rejectedNum === rawReceivedLot
    : hasSampledEntry &&
      sampledNum > 0 &&
      hasAcceptedEntry &&
      acceptedNum >= 0 &&
      acceptedNum <= sampledNum;
  const rowAnalyses = checks.map((row) => analyzeParameterRow(row, sampleCount));
  const incompleteRowIdx = checks.findIndex(
    (row, idx) => getFirstMissingParamField(row, idx, isMechanical, isCheckpointsMode) !== null
  );
  const canAddNextParam = canEditInspection && incompleteRowIdx === -1;
  const configuredChecks = checks
    .map((row, idx) => ({ row, idx, analysis: rowAnalyses[idx] }))
    .filter(({ row, analysis }) => {
      if (!row.parameter.trim()) return false;
      if (isCheckpointsMode) {
        return row.result === 'N/A' || Number(row.testedQty) > 0;
      }
      return analysis.hasSampleCount;
    });

  const overallCalc = configuredChecks.reduce(
    (acc, { row, analysis }) => {
      if (row.result === 'Fail') acc.failParams += 1;
      else if (row.result === 'N/A') acc.naParams += 1;
      else acc.passParams += 1;

      if (isCheckpointsMode) {
        const t = Number(row.testedQty || 0);
        const p = Number(row.passedQty || 0);
        const r = Number(row.rejectedQty || 0);
        if (Number.isFinite(t) && t > 0) acc.totalTestedQty += t;
        if (Number.isFinite(p) && p > 0) acc.totalPassedQty += p;
        if (Number.isFinite(r) && r > 0) acc.totalRejectedQty += r;
      } else {
        acc.evaluatedSamples += analysis.evaluatedCount;
        acc.inSpecSamples += analysis.inSpecCount;
        acc.outOfSpecSamples += analysis.outOfSpecCount;
      }
      return acc;
    },
    {
      passParams: 0,
      failParams: 0,
      naParams: 0,
      evaluatedSamples: 0,
      inSpecSamples: 0,
      outOfSpecSamples: 0,
      totalTestedQty: 0,
      totalPassedQty: 0,
      totalRejectedQty: 0,
    }
  );

  if (loading && !task) {
    return <IirSkeletonSheet />;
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

  function applyCalculatedResult(row) {
    if (row.result === 'N/A') return row;
    const analysis = analyzeParameterRow(row, sampleCount);
    if (!analysis.computedResult) return row;
    return { ...row, result: analysis.computedResult };
  }

  function openSampleModal(rowIndex) {
    if (rowIndex === null || rowIndex < 0 || rowIndex >= checks.length) return;
    clearSampleResizeTimer();
    setModalSkeletonCount(null);
    setDismissedFillKey('');
    setSampleModalIdx(rowIndex);
    requestAnimationFrame(() => {
      const firstInput = document.getElementById('modal-sample-0');
      firstInput?.focus({ preventScroll: true });
      firstInput?.select?.();
    });
  }

  function startEditingParam(rowIndex, focusFieldId) {
    if (!canEditInspection || rowIndex < 0 || rowIndex >= checks.length) return;
    setEditingParamIdx(rowIndex);
    requestAnimationFrame(() => {
      const target = document.getElementById(focusFieldId || `check-param-${rowIndex}`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      requestAnimationFrame(() => {
        target?.focus({ preventScroll: true });
        target?.select?.();
      });
    });
  }

  function finishEditingParam(rowIndex) {
    const row = checks[rowIndex];
    if (!row) {
      setEditingParamIdx(null);
      return;
    }
    const missing = getFirstMissingParamField(
      row,
      rowIndex,
      isMechanical,
      isCheckpointsMode
    );
    if (missing) {
      const missingEl = document.getElementById(missing.id);
      missingEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      requestAnimationFrame(() => missingEl?.focus({ preventScroll: true }));
      return;
    }
    setEditingParamIdx(null);
  }

  function closeSampleModal(focusAddButton = false) {
    clearSampleResizeTimer();
    setModalSkeletonCount(null);
    setSampleModalIdx(null);
    setDismissedFillKey('');
    if (focusAddButton) {
      requestAnimationFrame(() => {
        document.getElementById('iir-add-param-btn')?.focus({ preventScroll: true });
      });
    }
  }

  function handleModalSampleCountChange(rawValue, currentCount) {
    if (sampleModalIdx === null) return;
    updateCheckField(sampleModalIdx, 'sampleCount', rawValue);
    const parsed = parsePositiveSampleCount(rawValue);

    if (parsed && parsed === currentCount && modalSkeletonCount === null) {
      return;
    }

    const targetCount = parsed || modalSkeletonCount || currentCount;
    setModalSkeletonCount(targetCount);
    clearSampleResizeTimer();
    sampleResizeTimerRef.current = window.setTimeout(
      () => {
        sampleResizeTimerRef.current = null;
        setModalSkeletonCount(null);
      },
      rawValue === '' ? 450 : 280
    );
  }

  function fillRemainingSamples(rowIndex, fillValue) {
    const cleanVal = String(fillValue ?? '').trim();
    if (!cleanVal) return;
    const targetRow = checks[rowIndex];
    const rowCount = clampSampleCount(targetRow?.sampleCount || sampleCount);
    setChecks((prev) =>
      prev.map((row, idx) => {
        if (idx !== rowIndex) return row;
        const count = clampSampleCount(row.sampleCount || sampleCount);
        const nextSamples = Array.from({ length: count }, (_, i) => {
          const existing = String(row.samples?.[i] ?? '').trim();
          return existing || cleanVal;
        });
        return applyCalculatedResult({ ...row, samples: nextSamples });
      })
    );
    setDismissedFillKey('');
    if (sampleModalIdx === rowIndex) {
      clearSampleResizeTimer();
      setModalSkeletonCount(null);
      requestAnimationFrame(() => {
        const lastInput = document.getElementById(`modal-sample-${Math.max(0, rowCount - 1)}`);
        lastInput?.focus({ preventScroll: true });
        lastInput?.select?.();
      });
    }
  }

  function updateCheckField(index, field, value) {
    setChecks((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        if (field === 'sampleCount') {
          const parsed = parsePositiveSampleCount(value);
          const nextRow = {
            ...row,
            sampleCount: value === '' ? '' : parsed ?? value,
            hasCustomSampleCount: true,
            samples: parsed
              ? Array.from(
                  { length: Math.max(parsed, row.samples?.length || 0) },
                  (_, i) => row.samples?.[i] ?? ''
                )
              : row.samples || [],
          };
          return applyCalculatedResult(nextRow);
        }
        const nextRow = { ...row, [field]: value };
        if (field === 'result') return nextRow;
        return applyCalculatedResult(nextRow);
      })
    );
  }

  function updateCheckpointField(index, field, value) {
    setChecks((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;

        if (field === 'testedQty') {
          const tNum = Number(value);
          if (value === '') {
            return { ...row, testedQty: '', passedQty: '', rejectedQty: '' };
          }
          if (!Number.isFinite(tNum) || tNum < 0) {
            return { ...row, testedQty: value };
          }
          if (row.result === 'N/A') {
            return { ...row, testedQty: value, passedQty: '0', rejectedQty: '0' };
          }
          const prevTested = Number(row.testedQty || 0);
          const prevPassed = Number(row.passedQty || 0);
          const wasFullPass =
            String(row.passedQty ?? '').trim() === '' ||
            (row.result === 'Pass' && prevPassed === prevTested);
          if (wasFullPass || prevPassed > tNum) {
            return {
              ...row,
              testedQty: value,
              passedQty: String(tNum),
              rejectedQty: '0',
              result: 'Pass',
            };
          }
          const nextRejected = Math.max(0, tNum - prevPassed);
          return {
            ...row,
            testedQty: value,
            rejectedQty: String(nextRejected),
            result: nextRejected > 0 ? 'Fail' : 'Pass',
          };
        }

        if (field === 'result') {
          const tNum = Number(row.testedQty);
          const hasTested = String(row.testedQty ?? '').trim() !== '' && Number.isFinite(tNum) && tNum > 0;
          if (value === 'N/A') {
            return { ...row, result: 'N/A', passedQty: '0', rejectedQty: '0' };
          }
          if (value === 'Pass') {
            return {
              ...row,
              result: 'Pass',
              ...(hasTested ? { passedQty: String(tNum), rejectedQty: '0' } : {}),
            };
          }
          // Switching to Fail: keep split if already > 0 rejected, else prompt passedQty entry
          const curRej = Number(row.rejectedQty || 0);
          if (curRej > 0) {
            return { ...row, result: 'Fail' };
          }
          return { ...row, result: 'Fail' };
        }

        if (field === 'passedQty') {
          if (value === '') {
            return { ...row, passedQty: '', rejectedQty: '' };
          }
          const pNum = Number(value);
          const tNum = Number(row.testedQty);
          if (!Number.isFinite(pNum) || !Number.isFinite(tNum) || tNum <= 0) {
            return { ...row, passedQty: value };
          }
          if (pNum >= 0 && pNum <= tNum) {
            const rej = Math.max(0, tNum - pNum);
            return {
              ...row,
              passedQty: value,
              rejectedQty: String(rej),
              result: rej > 0 ? 'Fail' : 'Pass',
            };
          }
          return { ...row, passedQty: value };
        }

        if (field === 'rejectedQty') {
          if (value === '') {
            return { ...row, rejectedQty: '' };
          }
          const rNum = Number(value);
          const tNum = Number(row.testedQty);
          if (Number.isFinite(rNum) && Number.isFinite(tNum) && tNum > 0 && rNum >= 0 && rNum <= tNum) {
            const pass = Math.max(0, tNum - rNum);
            return {
              ...row,
              rejectedQty: value,
              passedQty: String(pass),
              result: rNum > 0 ? 'Fail' : 'Pass',
            };
          }
          return { ...row, rejectedQty: value };
        }

        return { ...row, [field]: value };
      })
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
        return applyCalculatedResult({ ...row, samples: nextSamples });
      })
    );
  }

  function addCheckRow() {
    if (!canEditInspection) return;
    if (incompleteRowIdx !== -1) {
      const missing = getFirstMissingParamField(
        checks[incompleteRowIdx],
        incompleteRowIdx,
        isMechanical,
        isCheckpointsMode
      );
      if (missing) {
        const missingEl = document.getElementById(missing.id);
        missingEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        requestAnimationFrame(() => missingEl?.focus({ preventScroll: true }));
      }
      return;
    }
    const nextIdx = checks.length;
    setChecks((prev) => [
      ...prev,
      {
        parameter: '',
        specification: '',
        tolerancePlus: '',
        toleranceMinus: '',
        instrument: '',
        uom: '',
        sampleCount: '',
        hasCustomSampleCount: true,
        modalAutoOpened: false,
        samples: [],
        testedQty: '',
        passedQty: '',
        rejectedQty: '',
        result: 'Pass',
      },
    ]);
    setEditingParamIdx(nextIdx);
    requestAnimationFrame(() => {
      const target = document.getElementById(`check-param-${nextIdx}`);
      target?.focus();
    });
  }

  function removeCheckRow(index) {
    setChecks((prev) => prev.filter((_, idx) => idx !== index));
    setEditingParamIdx((prev) => {
      if (prev === null) return null;
      if (prev === index) return null;
      return prev > index ? prev - 1 : prev;
    });
    setSampleModalIdx((prev) => {
      if (prev === null) return null;
      if (prev === index) return null;
      return prev > index ? prev - 1 : prev;
    });
  }

  function handleAcceptedQtyChange(rawVal) {
    setAcceptedQty(rawVal);
    if (String(rawVal ?? '').trim() === '') {
      setRejectedQty('0');
      return;
    }
    const accN = Number(rawVal);
    if (!Number.isFinite(accN) || accN < 0) return;
    const baseLot = hasReceivedLot ? rawReceivedLot : sampledNum;
    const nextRejected = Math.max(0, baseLot - accN);
    setRejectedQty(String(nextRejected));
    if (nextRejected > 0 && rejections.length === 0) {
      setRejections([{ qty: String(nextRejected), reason: '', observedMeasurement: '' }]);
    } else if (
      nextRejected === 0 &&
      rejections.length === 1 &&
      !String(rejections[0]?.reason || '').trim() &&
      !String(rejections[0]?.observedMeasurement || '').trim()
    ) {
      setRejections([]);
    }
  }

  function addRejectionRow() {
    if (!canEditInspection) return;
    const nextIdx = rejections.length;
    const seedQty = remainingRejectedToAllocate > 0 ? String(remainingRejectedToAllocate) : '';
    const nextRows = [...rejections, { qty: seedQty, reason: '', observedMeasurement: '' }];
    setRejections(nextRows);
    requestAnimationFrame(() => {
      const qtyEl = document.getElementById(`rejection-qty-${nextIdx}`);
      qtyEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      requestAnimationFrame(() => {
        qtyEl?.focus({ preventScroll: true });
        qtyEl?.select?.();
      });
    });
  }

  function updateRejectionRow(index, field, value) {
    setRejections((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        if (field === 'reason' && !isDimensionalRejectionReason(value)) {
          return { ...item, reason: value, observedMeasurement: '' };
        }
        return { ...item, [field]: value };
      })
    );
  }

  function removeRejectionRow(index) {
    setRejections((prev) => prev.filter((_, idx) => idx !== index));
  }

  function handleEnterAdvance(e) {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    focusAdjacentField(e.currentTarget, e.shiftKey ? -1 : 1, { skipOptional: true });
  }

  function jumpToSection(sectionKey) {
    const idMap = {
      params: checks.length > 0 ? 'check-param-0' : 'iir-add-param-btn',
      samples: configuredChecks.length > 0 ? 'iir-edit-sample-0' : null,
      lot: 'iir-sampled',
      remarks: 'iir-remarks',
    };
    const targetId = idMap[sectionKey];
    if (!targetId) return;
    const el = document.getElementById(targetId);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      if (typeof el.select === 'function' && el.tagName === 'INPUT') {
        el.select();
      }
    });
  }

  async function handleAction(action) {
    setFormError('');
    if (!canWork) return;
    if (isInReview && !['complete', 'return'].includes(action)) return;
    if (!isInReview && action === 'return') return;

    const cleanChecks = checks
      .map((c) => {
        const rowCount = clampSampleCount(c.sampleCount || sampleCount);
        const slicedSamples = Array.from({ length: rowCount }, (_, idx) =>
          String(c.samples?.[idx] ?? '').trim()
        );
        const testedQty = isCheckpointsMode ? Number(c.testedQty || 0) : 0;
        const passedQty = isCheckpointsMode ? Number(c.passedQty || 0) : 0;
        const rejectedQty = isCheckpointsMode ? Number(c.rejectedQty || 0) : 0;
        return {
          parameter: c.parameter.trim(),
          specification: c.specification.trim(),
          tolerancePlus: (c.tolerancePlus || '').trim(),
          toleranceMinus: (c.toleranceMinus || '').trim(),
          instrument: (c.instrument || '').trim(),
          uom: (c.uom || '').trim(),
          sampleCount: rowCount,
          samples: slicedSamples,
          testedQty,
          passedQty,
          rejectedQty,
          observed: isCheckpointsMode
            ? `${passedQty}/${testedQty} pass (${rejectedQty} rej)`
            : slicedSamples.filter(Boolean).join(', '),
          result: c.result || 'Pass',
        };
      })
      .filter(
        (c) =>
          c.parameter ||
          c.specification ||
          c.tolerancePlus ||
          c.toleranceMinus ||
          c.instrument ||
          c.uom ||
          c.testedQty > 0 ||
          c.passedQty > 0 ||
          c.rejectedQty > 0 ||
          c.samples.some(Boolean)
      );

    const cleanRejections = rejections
      .map((r) => {
        const reason = String(r?.reason || '').trim();
        return {
          qty: String(r?.qty ?? '').trim() === '' ? 0 : Number(r.qty),
          reason,
          observedMeasurement: isDimensionalRejectionReason(reason)
            ? String(r?.observedMeasurement || '').trim()
            : '',
        };
      })
      .filter((r) => r.qty > 0 || r.reason || r.observedMeasurement);

    const payloadAcceptedQty = hasAcceptedEntry && Number.isFinite(acceptedNum) ? acceptedNum : 0;
    const payloadRejectedQty = hasAcceptedEntry ? rejectedNum : 0;

    if (action === 'review' || action === 'complete') {
      if (!hasSampledEntry || !Number.isFinite(sampledNum) || sampledNum <= 0) {
        reportAlert(setFormError, 'Enter Sampled Qty manually (> 0).', 'Inspection Validation');
        return;
      }
      if (hasReceivedLot && sampledNum > rawReceivedLot) {
        reportAlert(
          setFormError,
          `Sampled Qty (${sampledNum}) cannot exceed Received Qty (${rawReceivedLot}).`,
          'Inspection Validation'
        );
        return;
      }
      if (!hasAcceptedEntry || !Number.isFinite(acceptedNum) || acceptedNum < 0) {
        reportAlert(setFormError, 'Enter Accepted Qty manually.', 'Inspection Validation');
        return;
      }
      if (hasReceivedLot && acceptedNum > rawReceivedLot) {
        reportAlert(
          setFormError,
          `Accepted Qty (${acceptedNum}) cannot exceed Received Qty (${rawReceivedLot}).`,
          'Inspection Validation'
        );
        return;
      }
      if (!hasReceivedLot && acceptedNum > sampledNum) {
        reportAlert(
          setFormError,
          `Accepted Qty (${acceptedNum}) cannot exceed Sampled Qty (${sampledNum}).`,
          'Inspection Validation'
        );
        return;
      }
      if (!String(disposition || '').trim()) {
        reportAlert(
          setFormError,
          'Select Disposition manually before submitting.',
          'Inspection Validation'
        );
        return;
      }
      for (let i = 0; i < cleanRejections.length; i += 1) {
        const rejRow = cleanRejections[i];
        if (!Number.isFinite(rejRow.qty) || rejRow.qty <= 0) {
          reportAlert(
            setFormError,
            `Enter Rejected Qty (> 0) for rejection row ${i + 1}.`,
            'Inspection Validation'
          );
          return;
        }
        if (!rejRow.reason) {
          reportAlert(
            setFormError,
            `Enter Reason for Rejection on rejection row ${i + 1} (Qty ${rejRow.qty}).`,
            'Inspection Validation'
          );
          return;
        }
        if (isDimensionalRejectionReason(rejRow.reason) && !rejRow.observedMeasurement) {
          reportAlert(
            setFormError,
            `Enter Observed Measurement for dimensional rejection on row ${i + 1} (${rejRow.reason}).`,
            'Inspection Validation'
          );
          return;
        }
      }
      const expectedRejectedBreakdown = showInspectorBaseline
        ? displayInspectorRejected
        : payloadRejectedQty;
      if (expectedRejectedBreakdown > 0) {
        if (cleanRejections.length === 0) {
          reportAlert(
            setFormError,
            `Enter the rejection reason(s) for the ${expectedRejectedBreakdown} rejected quantity in Summary.`,
            'Inspection Validation'
          );
          return;
        }
        if (itemizedRejectedTotal !== expectedRejectedBreakdown) {
          reportAlert(
            setFormError,
            `Rejection breakdown total (${itemizedRejectedTotal}) must match Rejected Qty (${expectedRejectedBreakdown}).`,
            'Inspection Validation'
          );
          return;
        }
      }
      if (isCheckpointsMode) {
        if (cleanChecks.length === 0) {
          reportAlert(
            setFormError,
            'Add at least one check point with Tested QTY, Result, and Passed/Rejected QTY.',
            'Inspection Validation'
          );
          return;
        }
        const invalidCheckpoint = cleanChecks.find((c) => {
          if (!c.parameter) return true;
          if (c.result === 'N/A') return false;
          if (!Number.isFinite(c.testedQty) || c.testedQty <= 0) return true;
          if (hasReceivedLot && c.testedQty > rawReceivedLot) return true;
          return (
            c.passedQty < 0 ||
            c.rejectedQty < 0 ||
            c.passedQty + c.rejectedQty !== c.testedQty
          );
        });
        if (invalidCheckpoint) {
          reportAlert(
            setFormError,
            hasReceivedLot && invalidCheckpoint.testedQty > rawReceivedLot
              ? `Tested QTY (${invalidCheckpoint.testedQty}) cannot exceed Received Qty (${rawReceivedLot}) on ${invalidCheckpoint.parameter || 'check point'}.`
              : `Enter Check point name, Tested QTY (> 0), Result, and ensure Passed QTY + Rejected QTY = Tested QTY for ${invalidCheckpoint.parameter || 'every row'}.`,
            'Inspection Validation'
          );
          return;
        }
      } else {
        if (cleanChecks.length === 0) {
          reportAlert(
            setFormError,
            'Add at least one inspection parameter with sample measurements before submitting IIR.',
            'Inspection Validation'
          );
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
          reportAlert(
            setFormError,
            isMechanical
              ? `Fill Parameter, Required Specification, Instrument, UOM, and all ${rowCount} sample reading(s) for ${paramLabel}.`
              : `Fill Parameter name and all ${rowCount} sample reading(s) for ${paramLabel}.`,
            'Inspection Validation'
          );
          return;
        }
      }
    }

    const cleanGrnNumber = String(grnNumber || '').trim();
    if (action === 'complete' && isInwardIir && !cleanGrnNumber) {
      reportAlert(
        setFormError,
        'Enter GRN Number before approving this IIR (mandatory when GRN is missing).',
        'GRN Required'
      );
      requestAnimationFrame(() => {
        document.getElementById('iir-approver-grn')?.focus();
      });
      return;
    }

    setBusyAction(action);
    try {
      await onSaveIir(task._id, {
        action,
        inspectionDate,
        sampleCount,
        sampledQty: hasSampledEntry && Number.isFinite(sampledNum) ? sampledNum : 0,
        acceptedQty: payloadAcceptedQty,
        rejectedQty: payloadRejectedQty,
        disposition,
        grnNumber: cleanGrnNumber,
        ncrNumber: ncrNumber.trim(),
        rejections: cleanRejections,
        checks: cleanChecks,
        remarks: remarks.trim(),
        managerReviewNotes: managerReviewNotes.trim(),
      });
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusyAction('');
    }
  }

  shortcutActionsRef.current = (e) => {
    if (!task) return;
    if (sampleModalIdx !== null) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === 'Enter') {
        e.preventDefault();
        closeSampleModal(true);
        return;
      }
      const isAltF =
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        (e.code === 'KeyF' || String(e.key || '').toLowerCase() === 'f');
      if (isAltF) {
        e.preventDefault();
        e.stopPropagation();
        const modalRow = checks[sampleModalIdx];
        if (!modalRow || !canEditInspection) return;
        const modalCount = clampSampleCount(modalRow.sampleCount || sampleCount);
        const fillValue = getMostUsedSampleValue(modalRow.samples, modalCount);
        if (fillValue) {
          fillRemainingSamples(sampleModalIdx, fillValue);
        } else {
          requestAnimationFrame(() => {
            const lastInput = document.getElementById(
              `modal-sample-${Math.max(0, modalCount - 1)}`
            );
            lastInput?.focus({ preventScroll: true });
            lastInput?.select?.();
          });
        }
      }
      return;
    }
    const target = e.target;
    const isEditable =
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);
    const keyLower = String(e.key || '').toLowerCase();

    if (e.key === 'Escape') {
      if (showShortcuts) {
        e.preventDefault();
        setShowShortcuts(false);
      } else if (isEditable && target.closest('.iir-page')) {
        target.blur();
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      if (keyLower === 's') {
        e.preventDefault();
        if (canEditInspection && !busyAction) handleAction('draft');
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!canWork || busyAction) return;
        if (!canApproveThisIir) {
          handleAction('review');
        } else if (e.shiftKey && task.status !== 'Review') {
          handleAction('review');
        } else if (!e.shiftKey) {
          handleAction('complete');
        }
        return;
      }
    }

    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if (keyLower === 'k') {
        e.preventDefault();
        setShowShortcuts((prev) => !prev);
      } else if (keyLower === 'b') {
        e.preventDefault();
        onBack?.();
      } else if (keyLower === 'a' && canEditInspection) {
        e.preventDefault();
        addCheckRow();
      } else if (e.key === '1') {
        e.preventDefault();
        jumpToSection('params');
      } else if (e.key === '2') {
        e.preventDefault();
        jumpToSection('samples');
      } else if (e.key === '3') {
        e.preventDefault();
        jumpToSection('lot');
      } else if (e.key === '4') {
        e.preventDefault();
        jumpToSection('remarks');
      }
      return;
    }

    if (!isEditable && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') {
      e.preventDefault();
      setShowShortcuts((prev) => !prev);
    }
  };

  return (
    <section className="iir-page" aria-label="Incoming Inspection Report Workspace">
      <div className="iir-topbar">
        <button
          type="button"
          className="btn btn-ghost tm-btn-icon"
          title="Back to Task Manager (Alt+B)"
          onClick={onBack}
        >
          <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
          <span>Task Manager</span>
        </button>

        <div className="iir-topbar-badges">
          {(accepted || isInReview || isCompleted || configuredChecks.length > 0) && (
            <button
              id="iir-download-pdf-btn"
              type="button"
              className="btn btn-ghost tm-btn-icon iir-pdf-btn"
              title="Download IIR Report in PDF format"
              onClick={() =>
                downloadIirPdfReport(task, {
                  inspectionDate,
                  sampledQty: hasSampledEntry ? sampledNum : 0,
                  acceptedQty: hasAcceptedEntry ? acceptedNum : 0,
                  rejectedQty: hasAcceptedEntry ? rejectedNum : 0,
                  disposition,
                  ncrNumber: ncrNumber.trim(),
                  rejections,
                  checks,
                  remarks,
                  managerReviewNotes,
                })
              }
            >
              <FileDown size={15} strokeWidth={1.85} aria-hidden="true" />
              <span>Download Report (PDF)</span>
            </button>
          )}
          <button
            type="button"
            className={`iir-shortcut-toggle ${showOverviewTimeline ? 'is-active' : ''}`}
            aria-expanded={showOverviewTimeline}
            title="Toggle current status overview and activity timeline"
            onClick={() => setShowOverviewTimeline((prev) => !prev)}
          >
            <Clock size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Overview &amp; Timeline</span>
          </button>
          <button
            type="button"
            className={`iir-shortcut-toggle ${showShortcuts ? 'is-active' : ''}`}
            aria-expanded={showShortcuts}
            title="Toggle keyboard shortcuts (Alt+K or ?)"
            onClick={() => setShowShortcuts((prev) => !prev)}
          >
            <Keyboard size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Shortcuts</span>
            <kbd>Alt+K</kbd>
          </button>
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

      {showShortcuts && (
        <div className="iir-shortcuts-panel" role="region" aria-label="IIR Keyboard Shortcuts">
          <div className="iir-shortcuts-head">
            <strong>IIR Keyboard Shortcuts</strong>
            <button
              type="button"
              className="iir-shortcuts-close"
              aria-label="Close shortcuts guide"
              onClick={() => setShowShortcuts(false)}
            >
              <X size={14} strokeWidth={2} />
            </button>
          </div>
          <div className="iir-shortcuts-grid">
            <div className="iir-shortcut-item">
              <span>Move next / previous field</span>
              <span className="iir-shortcut-keys">
                <kbd>Enter</kbd> / <kbd>Shift+Enter</kbd>
              </span>
            </div>
            <div className="iir-shortcut-item">
              <span>Add new parameter</span>
              <span className="iir-shortcut-keys">
                <kbd>Alt+A</kbd>
              </span>
            </div>
            <div className="iir-shortcut-item">
              <span>Jump: Parameters / Samples / Lot / Remarks</span>
              <span className="iir-shortcut-keys">
                <kbd>Alt+1</kbd>–<kbd>4</kbd>
              </span>
            </div>
            <div className="iir-shortcut-item">
              <span>Save Draft</span>
              <span className="iir-shortcut-keys">
                <kbd>Ctrl+S</kbd>
              </span>
            </div>
            <div className="iir-shortcut-item">
              <span>Send to Review / Complete IIR</span>
              <span className="iir-shortcut-keys">
                <kbd>Ctrl+Shift+Enter</kbd> / <kbd>Ctrl+Enter</kbd>
              </span>
            </div>
            <div className="iir-shortcut-item">
              <span>Back to Task Manager</span>
              <span className="iir-shortcut-keys">
                <kbd>Alt+B</kbd>
              </span>
            </div>
            <div className="iir-shortcut-item">
              <span>Toggle this guide</span>
              <span className="iir-shortcut-keys">
                <kbd>Alt+K</kbd> or <kbd>?</kbd>
              </span>
            </div>
          </div>
        </div>
      )}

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

        {(isCompleted ||
          isInReview ||
          (!isInReview && !isCompleted && accepted && Boolean(task.iirReport?.reviewedAt)) ||
          isLocked ||
          needsAcceptance ||
          (!accepted && !isCompleted) ||
          formError) && (
          <div className="iir-sheet-alerts">
            {isCompleted && (
              <div className="notice-info" role="status">
                <span className="tm-path-crumb">
                  <CheckCircle2 size={16} strokeWidth={1.85} aria-hidden="true" />
                  <span>
                    Accepted Lot IIR Approved &amp; Completed by{' '}
                    <strong>
                      {task.iirReport?.completedByName || task.iirReport?.completedBy || task.assignedTo}
                    </strong>
                    {task.iirReport?.completedAt
                      ? ` on ${new Date(task.iirReport.completedAt).toLocaleString()}`
                      : ''}
                    .
                  </span>
                </span>
                <button
                  type="button"
                  className="btn btn-primary iir-pdf-cta"
                  onClick={() => downloadIirPdfReport(task)}
                >
                  <FileDown size={14} strokeWidth={1.85} aria-hidden="true" />
                  <span>Download PDF Report</span>
                </button>
              </div>
            )}

            {isInReview && !isCompleted && (
              <div className="notice-info" role="status">
                <span>
                  {canApproveThisIir ? (
                    <>
                      <strong>Approver Review Required:</strong> Accepted-quantity IIR completed by{' '}
                      <strong>
                        {task.iirReport?.inspectorCompletedByName ||
                          task.iirReport?.submittedForReviewByName ||
                          task.assignedTo}
                      </strong>
                      {ncrNumber ? ` with NCR ${ncrNumber}` : ''}. Review, download PDF, or approve &amp; complete.
                    </>
                  ) : (
                    <>
                      <strong>Completed &amp; Awaiting Approver Review:</strong> IIR for Accepted
                      Qty ({hasAcceptedEntry ? acceptedNum : 0}) has been completed and assigned to{' '}
                      <strong>{approverDisplayLabel}</strong> for approval
                      {ncrNumber ? ` alongside NCR ${ncrNumber}` : ''}.
                    </>
                  )}
                </span>
                <div className="iir-banner-actions">
                  <button
                    type="button"
                    className="btn btn-primary iir-pdf-cta"
                    onClick={() => downloadIirPdfReport(task)}
                  >
                    <FileDown size={14} strokeWidth={1.85} aria-hidden="true" />
                    <span>Download PDF</span>
                  </button>
                  {ncrNumber && onOpenNcrs && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ height: '34px' }}
                      onClick={onOpenNcrs}
                    >
                      Open {ncrNumber}
                    </button>
                  )}
                </div>
              </div>
            )}

            {!isInReview && !isCompleted && accepted && task.iirReport?.reviewedAt && (
              <div className="iir-lock-banner" role="status">
                <span>
                  <strong>Returned for Revision</strong>
                  {task.iirReport?.reviewedByName ? ` by ${task.iirReport.reviewedByName}` : ''}
                  {task.iirReport?.managerReviewNotes
                    ? `: ${task.iirReport.managerReviewNotes}`
                    : ' — update inspection details and resubmit.'}
                </span>
              </div>
            )}

            {isLocked && !isCompleted && !isInReview && (
              <div className="iir-lock-banner" role="status">
                <Lock size={15} strokeWidth={1.85} aria-hidden="true" />
                <span>
                  Read-only — only <strong>{acceptedOwnerLabel}</strong>{' '}
                  {accepted ? '(who accepted this task) ' : ''}can edit or complete this inspection.
                </span>
              </div>
            )}

            {needsAcceptance && (
              <div className="notice-info" role="status">
                <span>
                  <strong>Acceptance Required:</strong> Accept this task
                  {task.iirNumber ? ` (${task.iirNumber})` : ' to assign a reference number'} and
                  unlock QC entry.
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

        {showOverviewTimeline && (
          <div className="iir-timeline-drawer">
            <TaskOverviewTimelineSection task={task} linkedNcr={linkedNcr} />
          </div>
        )}

        <div className="iir-ledger" aria-label="Inspection Specification Ledger">
          <div className={`iir-ledger-cell ${task.iirNumber ? 'is-ref' : 'is-pending'}`}>
            <span className="iir-ledger-label">
              {task.category === 'Device Inspection'
                ? 'FIR Reference'
                : task.category === 'Vendor-line Inspection'
                  ? 'VIR Reference'
                  : 'IIR Reference'}
            </span>
            <strong className="iir-ledger-value">
              {task.iirNumber || 'Pending acceptance'}
            </strong>
          </div>
          {(ncrNumber || rejectedNum > 0) && (
            <div className={`iir-ledger-cell ${ncrNumber ? 'is-ref' : 'is-pending'}`}>
              <span className="iir-ledger-label">NCR Reference</span>
              <strong className="iir-ledger-value">
                {ncrNumber || 'Auto-created on submit'}
              </strong>
            </div>
          )}
          {task.iirReport?.drnNumber && (
            <div className="iir-ledger-cell is-ref">
              <span className="iir-ledger-label">DRN Reference</span>
              <strong className="iir-ledger-value">{task.iirReport.drnNumber}</strong>
            </div>
          )}
          {task.iirReport?.grnClosed && (
            <div className="iir-ledger-cell is-ref">
              <span className="iir-ledger-label">GRN Status</span>
              <strong className="iir-ledger-value">Closed</strong>
            </div>
          )}
          {specEntries.map(([label, val]) => (
            <div key={label} className="iir-ledger-cell">
              <span className="iir-ledger-label">{label}</span>
              <strong className="iir-ledger-value">{val}</strong>
            </div>
          ))}
        </div>

        {/* Band 1: Parameter / Check Points Configuration */}
        <section className="iir-band" aria-label={isCheckpointsMode ? 'Check Points' : 'Parameters'}>
          <div className="iir-band-head">
            <div className="iir-band-title">
              <h2>{isCheckpointsMode ? 'Check Points' : 'Parameters'}</h2>
              <span className="iir-count-tag">{checks.length}</span>
            </div>

            <div className="iir-param-toolbar">
              {canEditInspection && (
                <button
                  id="iir-add-param-btn"
                  type="button"
                  className="btn btn-primary tm-btn-icon"
                  disabled={!canAddNextParam}
                  title={
                    canAddNextParam
                      ? `${isCheckpointsMode ? 'Add Check Point' : 'Add Parameter'} (Alt+A)`
                      : `Complete row ${String(incompleteRowIdx + 1).padStart(2, '0')} details first`
                  }
                  onClick={addCheckRow}
                >
                  <Plus size={15} strokeWidth={2} aria-hidden="true" />
                  <span>{isCheckpointsMode ? 'Add Check Point' : 'Add Parameter'}</span>
                </button>
              )}
            </div>
          </div>

          {checks.length === 0 ? (
            <div className="iir-empty-rule">
              {canEditInspection
                ? isCheckpointsMode
                  ? 'No check points added. Select Add Check Point to begin.'
                  : 'No inspection parameters added. Select Add Parameter to begin.'
                : isCheckpointsMode
                  ? 'No check points recorded.'
                  : 'No inspection parameters recorded.'}
            </div>
          ) : isCheckpointsMode ? (
            <>
              <div
                className={`iir-param-table is-checkpoints ${
                  canEditInspection ? '' : 'is-readonly'
                }`.trim()}
              >
                <div className="iir-param-table-head" aria-hidden="true">
                  <span>#</span>
                  <span>Check points *</span>
                  <span className="iir-head-center">Tested QTY *</span>
                  <span>Result *</span>
                  <span className="iir-head-center">Passed QTY *</span>
                  <span className="iir-head-center">Rejected QTY</span>
                  {canEditInspection && <span />}
                </div>

                {checks.map((row, idx) => {
                  const isRowComplete =
                    getFirstMissingParamField(row, idx, false, true) === null;
                  const isRowEditing =
                    canEditInspection && (editingParamIdx === idx || !isRowComplete);
                  const isNa = row.result === 'N/A';
                  const rejVal = isNa ? 0 : Number(row.rejectedQty || 0);
                  return (
                    <div
                      key={idx}
                      className={`iir-param-row-wrap ${isRowEditing ? 'is-editing' : ''}`}
                    >
                      <div className="iir-param-table-row">
                        <span className="iir-row-num">{String(idx + 1).padStart(2, '0')}</span>

                        <div className="iir-cell-field">
                          <label htmlFor={`check-param-${idx}`} className="iir-mobile-label">
                            Check points *
                          </label>
                          <CustomSelect
                            id={`check-param-${idx}`}
                            ariaLabel={`Check point ${idx + 1}`}
                            disabled={!isRowEditing}
                            value={row.parameter || ''}
                            placeholder="Select or type check point"
                            options={PREDEFINED_CHECKPOINTS}
                            allowCustom
                            inlineSearch
                            advanceOnEnter
                            onChange={(val) => updateCheckpointField(idx, 'parameter', val)}
                          />
                        </div>

                        <div className="iir-cell-field">
                          <label htmlFor={`check-tested-${idx}`} className="iir-mobile-label">
                            Tested QTY *
                          </label>
                          <input
                            id={`check-tested-${idx}`}
                            type="number"
                            min="1"
                            max={hasReceivedLot ? rawReceivedLot : undefined}
                            autoComplete="off"
                            className="iir-param-samples-input"
                            disabled={!isRowEditing}
                            placeholder={isRowEditing ? (hasReceivedLot ? String(rawReceivedLot) : 'Qty') : '—'}
                            value={row.testedQty ?? ''}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => updateCheckpointField(idx, 'testedQty', e.target.value)}
                            onKeyDown={handleEnterAdvance}
                          />
                        </div>

                        <div className="iir-cell-field">
                          <label htmlFor={`check-result-${idx}`} className="iir-mobile-label">
                            Result *
                          </label>
                          <CustomSelect
                            id={`check-result-${idx}`}
                            ariaLabel={`Result for check point ${idx + 1}`}
                            disabled={!isRowEditing}
                            value={row.result || 'Pass'}
                            placeholder="Result"
                            options={CHECKPOINT_RESULT_OPTIONS}
                            advanceOnEnter
                            onChange={(val) => {
                              updateCheckpointField(idx, 'result', val);
                              if (val === 'Fail') {
                                requestAnimationFrame(() => {
                                  const passedEl = document.getElementById(`check-passed-${idx}`);
                                  passedEl?.focus({ preventScroll: true });
                                  passedEl?.select?.();
                                });
                              }
                            }}
                          />
                        </div>

                        <div className="iir-cell-field">
                          <label htmlFor={`check-passed-${idx}`} className="iir-mobile-label">
                            Passed QTY *
                          </label>
                          <input
                            id={`check-passed-${idx}`}
                            type="number"
                            min="0"
                            max={Number(row.testedQty) > 0 ? Number(row.testedQty) : undefined}
                            autoComplete="off"
                            className="iir-param-samples-input"
                            disabled={!isRowEditing || isNa}
                            placeholder={isRowEditing && !isNa ? 'Qty' : '—'}
                            value={isNa ? '0' : row.passedQty ?? ''}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => updateCheckpointField(idx, 'passedQty', e.target.value)}
                            onKeyDown={handleEnterAdvance}
                          />
                        </div>

                        <div className="iir-cell-field">
                          <label htmlFor={`check-rejected-${idx}`} className="iir-mobile-label">
                            Rejected QTY
                          </label>
                          <input
                            id={`check-rejected-${idx}`}
                            type="number"
                            min="0"
                            max={Number(row.testedQty) > 0 ? Number(row.testedQty) : undefined}
                            autoComplete="off"
                            className={`iir-param-samples-input ${rejVal > 0 ? 'is-rej-fail' : ''}`}
                            disabled={!isRowEditing || isNa}
                            placeholder={isRowEditing && !isNa ? '0' : '—'}
                            value={isNa ? '0' : row.rejectedQty ?? ''}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => updateCheckpointField(idx, 'rejectedQty', e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey) return;
                              e.preventDefault();
                              if (e.shiftKey) {
                                focusAdjacentField(e.currentTarget, -1);
                                return;
                              }
                              if (isRowComplete) {
                                finishEditingParam(idx);
                              }
                            }}
                          />
                        </div>

                        {canEditInspection && (
                          <div className="iir-param-actions">
                            {isRowEditing ? (
                              <button
                                type="button"
                                className="iir-param-edit-btn is-done"
                                title="Save check point row"
                                onClick={() => finishEditingParam(idx)}
                              >
                                <Check size={13} strokeWidth={2.2} aria-hidden="true" />
                                <span>Done</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="iir-param-edit-btn"
                                title={`Edit check point ${idx + 1}`}
                                onClick={() => startEditingParam(idx)}
                              >
                                <Pencil size={13} strokeWidth={1.85} aria-hidden="true" />
                                <span>Edit</span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="iir-row-remove"
                              aria-label={`Remove check point ${idx + 1}`}
                              onClick={() => removeCheckRow(idx)}
                            >
                              <Trash2 size={14} strokeWidth={1.75} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {canEditInspection && incompleteRowIdx !== -1 && (
                <p className="iir-param-helper-note">
                  Complete{' '}
                  {getFirstMissingParamField(checks[incompleteRowIdx], incompleteRowIdx, false, true)?.label ||
                    'required details'}{' '}
                  on row {String(incompleteRowIdx + 1).padStart(2, '0')} before adding another check point.
                </p>
              )}
            </>
          ) : (
            <>
              <div
                className={`iir-param-table ${isMechanical ? 'is-mechanical' : ''} ${
                  canEditInspection ? '' : 'is-readonly'
                }`.trim()}
              >
                <div className="iir-param-table-head" aria-hidden="true">
                  <span>#</span>
                  <span>{isMechanical ? 'Parameter *' : 'Check Parameter *'}</span>
                  <span>{isMechanical ? 'Specification *' : 'Specification'}</span>
                  <span>Tol (-)</span>
                  <span>Tol (+)</span>
                  {isMechanical && <span>Instrument *</span>}
                  {isMechanical && <span>UOM *</span>}
                  <span className="iir-head-center">Samples *</span>
                  <span />
                </div>

                {checks.map((row, idx) => {
                  const rowAnalysis = rowAnalyses[idx];
                  const isRowComplete = getFirstMissingParamField(row, idx, isMechanical) === null;
                  const isRowEditing =
                    canEditInspection && (editingParamIdx === idx || !isRowComplete);
                  const showCalcBar = rowAnalysis.hasLimits;
                  return (
                    <div
                      key={idx}
                      className={`iir-param-row-wrap ${isRowEditing ? 'is-editing' : ''}`}
                    >
                      <div className="iir-param-table-row">
                        <span className="iir-row-num">{String(idx + 1).padStart(2, '0')}</span>

                        <div className="iir-cell-field">
                          <label htmlFor={`check-param-${idx}`} className="iir-mobile-label">
                            {isMechanical ? 'Parameter *' : 'Check Parameter *'}
                          </label>
                          <CustomSelect
                            id={`check-param-${idx}`}
                            ariaLabel={`Parameter ${idx + 1}`}
                            disabled={!isRowEditing}
                            value={row.parameter || ''}
                            placeholder="Select parameter"
                            options={PREDEFINED_PARAMETERS}
                            allowCustom
                            inlineSearch
                            advanceOnEnter
                            onChange={(val) => updateCheckField(idx, 'parameter', val)}
                          />
                        </div>

                        <div className="iir-cell-field">
                          <label htmlFor={`check-spec-${idx}`} className="iir-mobile-label">
                            {isMechanical ? 'Specification *' : 'Specification'}
                          </label>
                          <input
                            id={`check-spec-${idx}`}
                            type="text"
                            autoComplete="off"
                            disabled={!isRowEditing}
                            placeholder={isRowEditing ? (isMechanical ? '24.50' : 'Nominal') : '—'}
                            value={row.specification}
                            onChange={(e) => updateCheckField(idx, 'specification', e.target.value)}
                            onKeyDown={handleEnterAdvance}
                          />
                        </div>

                        <div className="iir-cell-field">
                          <label htmlFor={`check-tol-minus-${idx}`} className="iir-mobile-label">
                            Tol (-)
                          </label>
                          <input
                            id={`check-tol-minus-${idx}`}
                            type="text"
                            autoComplete="off"
                            disabled={!isRowEditing}
                            placeholder={isRowEditing ? '-0.05' : '—'}
                            value={row.toleranceMinus || ''}
                            onChange={(e) => updateCheckField(idx, 'toleranceMinus', e.target.value)}
                            onKeyDown={handleEnterAdvance}
                          />
                        </div>

                        <div className="iir-cell-field">
                          <label htmlFor={`check-tol-plus-${idx}`} className="iir-mobile-label">
                            Tol (+)
                          </label>
                          <input
                            id={`check-tol-plus-${idx}`}
                            type="text"
                            autoComplete="off"
                            disabled={!isRowEditing}
                            placeholder={isRowEditing ? '+0.05' : '—'}
                            value={row.tolerancePlus || ''}
                            onChange={(e) => updateCheckField(idx, 'tolerancePlus', e.target.value)}
                            onKeyDown={handleEnterAdvance}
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
                                disabled={!isRowEditing}
                                value={row.instrument || ''}
                                placeholder="Instrument"
                                options={PREDEFINED_INSTRUMENTS}
                                allowCustom
                                inlineSearch
                                advanceOnEnter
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
                                disabled={!isRowEditing}
                                value={row.uom || ''}
                                placeholder="UOM"
                                options={PREDEFINED_UOMS}
                                allowCustom
                                inlineSearch
                                advanceOnEnter
                                onChange={(val) => updateCheckField(idx, 'uom', val)}
                              />
                            </div>
                          </>
                        )}

                        <div className="iir-cell-field">
                          <label htmlFor={`check-samples-${idx}`} className="iir-mobile-label">
                            Samples *
                          </label>
                          <input
                            id={`check-samples-${idx}`}
                            type="number"
                            min="1"
                            max={MAX_SAMPLE_COLUMNS}
                            autoComplete="off"
                            className="iir-param-samples-input"
                            disabled={!isRowEditing}
                            placeholder={isRowEditing ? 'Qty' : '—'}
                            value={row.sampleCount ?? ''}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => updateCheckField(idx, 'sampleCount', e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey) return;
                              e.preventDefault();
                              if (e.shiftKey) {
                                focusAdjacentField(e.currentTarget, -1);
                                return;
                              }
                              if (isRowComplete) {
                                setEditingParamIdx(null);
                                openSampleModal(idx);
                              }
                            }}
                          />
                        </div>

                        {canEditInspection ? (
                          <div className="iir-param-actions">
                            {isRowEditing ? (
                              <button
                                type="button"
                                className="iir-param-edit-btn is-done"
                                title="Save parameter row"
                                onClick={() => finishEditingParam(idx)}
                              >
                                <Check size={13} strokeWidth={2.2} aria-hidden="true" />
                                <span>Done</span>
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="iir-param-samples-btn is-compact"
                                  title={`View / edit ${rowAnalysis.rowSampleCount} sample(s)`}
                                  onClick={() => openSampleModal(idx)}
                                >
                                  Samples ({rowAnalysis.rowSampleCount})
                                </button>
                                <button
                                  type="button"
                                  className="iir-param-edit-btn"
                                  title={`Edit parameter ${idx + 1}`}
                                  onClick={() => startEditingParam(idx)}
                                >
                                  <Pencil size={13} strokeWidth={1.85} aria-hidden="true" />
                                  <span>Edit</span>
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className="iir-row-remove"
                              aria-label={`Remove parameter ${idx + 1}`}
                              onClick={() => removeCheckRow(idx)}
                            >
                              <Trash2 size={14} strokeWidth={1.75} />
                            </button>
                          </div>
                        ) : (
                          <div className="iir-param-actions">
                            <button
                              type="button"
                              className="iir-param-samples-btn is-compact"
                              title={`View ${rowAnalysis.rowSampleCount} recorded sample(s)`}
                              onClick={() => openSampleModal(idx)}
                            >
                              View Samples ({rowAnalysis.rowSampleCount})
                            </button>
                          </div>
                        )}
                      </div>

                      {showCalcBar && (
                        <div className="iir-param-calc-row">
                          <span className="iir-calc-chip is-range">
                            Range:{' '}
                            <strong>
                              {formatCalcNumber(rowAnalysis.minLimit)} –{' '}
                              {formatCalcNumber(rowAnalysis.maxLimit)}
                              {row.uom ? ` ${row.uom}` : ''}
                            </strong>
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {canEditInspection && incompleteRowIdx !== -1 && (
                <p className="iir-param-helper-note">
                  {configuredChecks.length === 0
                    ? `Enter ${getFirstMissingParamField(checks[incompleteRowIdx], incompleteRowIdx, isMechanical)?.label || 'required details'} on row ${String(incompleteRowIdx + 1).padStart(2, '0')} to measure samples and add another parameter.`
                    : `Complete required details on row ${String(incompleteRowIdx + 1).padStart(2, '0')} before adding another parameter.`}
                </p>
              )}
            </>
          )}
        </section>

        {/* Band 2: Sample Measurements (Dimensional / Variable IIR) */}
        {!isCheckpointsMode && configuredChecks.length > 0 && (
          <section className="iir-band" aria-label="Sample Measurements">
            <div className="iir-band-head">
              <div className="iir-band-title">
                <h2>Sample Measurements</h2>
                <span className="iir-count-tag">{configuredChecks.length}</span>
              </div>
            </div>

            <div className="iir-measurements-list">
              {configuredChecks.map(({ row, idx: rowIdx, analysis }, displayIdx) => {
                const rowSampleCount = analysis.rowSampleCount;
                const rowSampleIndices = Array.from({ length: rowSampleCount }, (_, i) => i);
                const specUnit = row.uom?.trim() || '';
                const targetText = analysis.hasLimits
                  ? `${formatCalcNumber(analysis.minLimit)}–${formatCalcNumber(analysis.maxLimit)}${specUnit ? ` ${specUnit}` : ''}`
                  : row.specification?.trim()
                    ? `${row.specification.trim()}${specUnit ? ` ${specUnit}` : ''}`
                    : specUnit;

                return (
                  <div key={rowIdx} className="iir-measure-block">
                    <div className="iir-measure-head">
                      <div className="iir-measure-info">
                        <span className="iir-row-num">
                          {String(displayIdx + 1).padStart(2, '0')}
                        </span>
                        <div className="iir-measure-heading">
                          <strong>{row.parameter.trim()}</strong>
                          {targetText && (
                            <button
                              type="button"
                              className="iir-target-chip"
                              title="Edit specification or tolerances in Parameters"
                              onClick={() => {
                                if (canEditInspection) {
                                  startEditingParam(rowIdx, `check-spec-${rowIdx}`);
                                }
                              }}
                            >
                              {analysis.hasLimits ? `Target ${targetText}` : targetText}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="iir-samples-card-controls">
                        {analysis.numericCount > 0 && (
                          <div className="iir-measure-stats">
                            {analysis.hasLimits && analysis.evaluatedCount > 0 && (
                              <span
                                className={`iir-stat-fraction ${
                                  analysis.outOfSpecCount > 0 ? 'is-fail' : 'is-pass'
                                }`}
                              >
                                {analysis.inSpecCount}/{analysis.evaluatedCount} pass
                              </span>
                            )}
                            <span className="iir-stat-avg">
                              Avg {formatCalcNumber(analysis.avgReading)}
                              {specUnit ? ` ${specUnit}` : ''}
                            </span>
                          </div>
                        )}

                        <span className="iir-sample-count-note">
                          {rowSampleCount} {rowSampleCount === 1 ? 'Sample' : 'Samples'}
                        </span>

                        <span
                          className={`iir-result-chip tone-${row.result.toLowerCase().replace('/', '')}`}
                        >
                          {row.result}
                        </span>

                        {canEditInspection && (
                          <button
                            id={`iir-edit-sample-${displayIdx}`}
                            type="button"
                            className="iir-param-samples-btn is-compact"
                            onClick={() => openSampleModal(rowIdx)}
                          >
                            Edit Sample
                          </button>
                        )}
                      </div>
                    </div>

                    <div
                      className="iir-samples-strip is-readonly"
                      style={{ '--strip-cols': getBalancedStripCols(rowSampleCount) }}
                    >
                      {rowSampleIndices.map((sIdx) => {
                        const evalState = analysis.sampleEvals[sIdx] || {
                          status: 'empty',
                          deltaText: '',
                        };
                        const rawReading = String(row.samples?.[sIdx] ?? '').trim();
                        return (
                          <div
                            key={sIdx}
                            className={`iir-sample-cell ${
                              evalState.status === 'pass'
                                ? 'is-sample-pass'
                                : evalState.status === 'fail'
                                  ? 'is-sample-fail'
                                  : ''
                            }`}
                          >
                            <div className="iir-sample-cell-head">
                              <span className="iir-sample-cell-label">S{sIdx + 1}</span>
                              {evalState.status === 'fail' ? (
                                <span className="iir-cell-delta is-fail" title={evalState.deltaText}>
                                  {evalState.deltaText.replace(/\s*(over|under)$/i, '')}
                                </span>
                              ) : evalState.status === 'pass' ? (
                                <span className="iir-cell-dot-ok" aria-label="In tolerance" />
                              ) : null}
                            </div>
                            <span
                              className={`iir-sample-value ${rawReading ? '' : 'is-empty'}`}
                            >
                              {rawReading || '—'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Band 3: Summary & Lot Disposition */}
        <section className="iir-band" aria-label="Summary and Lot Disposition">
          <div className="iir-band-head">
            <div className="iir-band-title">
              <h2>Summary &amp; Lot Disposition</h2>
            </div>
            <div className="iir-band-badges">
              {configuredChecks.length > 0 && (
                <span
                  className={`iir-balance-pill ${
                    overallCalc.failParams > 0 ? 'is-fail' : 'is-valid'
                  }`}
                >
                  {isCheckpointsMode
                    ? overallCalc.failParams > 0
                      ? `${overallCalc.failParams} check point${overallCalc.failParams === 1 ? '' : 's'} failed · ${overallCalc.totalRejectedQty} rejected`
                      : `${overallCalc.passParams}/${configuredChecks.length} check points pass`
                    : overallCalc.failParams > 0
                      ? `${overallCalc.failParams} parameter${overallCalc.failParams === 1 ? '' : 's'} failed${
                          overallCalc.outOfSpecSamples > 0
                            ? ` · ${overallCalc.outOfSpecSamples} out of spec`
                            : ''
                        }`
                      : overallCalc.evaluatedSamples > 0
                        ? `${overallCalc.passParams}/${configuredChecks.length} parameters pass · ${overallCalc.inSpecSamples}/${overallCalc.evaluatedSamples} in spec`
                        : `${overallCalc.passParams}/${configuredChecks.length} parameters pass`}
                </span>
              )}
              <span className={`iir-balance-pill ${qtyMatched ? 'is-valid' : 'is-warn'}`}>
                {hasReceivedLot
                  ? `${displayInspectorAccepted} acc + ${displayInspectorRejected} rej / ${rawReceivedLot} received`
                  : `${displayInspectorAccepted} acc + ${displayInspectorRejected} rej / ${sampledNum || 0} sampled`}
              </span>
              {condSummary.hasConditionalApproval && (
                <span className="iir-balance-pill is-valid">
                  +{condSummary.conditionallyApprovedQty} Conditionally Approved · Total{' '}
                  {condSummary.finalAcceptedQty} acc
                </span>
              )}
            </div>
          </div>

          <div className="iir-summary-strip" aria-label="Inspection Quantity Summary">
            <div className="iir-summary-card">
              <span className="iir-summary-label">Received Qty</span>
              <strong className="iir-summary-value">{receivedQtyLabel}</strong>
            </div>
            <div className="iir-summary-card">
              <span className="iir-summary-label">Sampled Qty</span>
              <strong className="iir-summary-value">{hasSampledEntry ? sampledNum : '—'}</strong>
            </div>
            <div className="iir-summary-card is-pass">
              <span className="iir-summary-label">
                {showInspectorBaseline ? 'Inspector Accepted' : 'Accepted Qty'}
              </span>
              <strong className="iir-summary-value">
                {hasAcceptedEntry || showInspectorBaseline ? displayInspectorAccepted : '—'}
              </strong>
            </div>
            <div className={`iir-summary-card ${displayInspectorRejected > 0 ? 'is-fail' : ''}`}>
              <span className="iir-summary-label">
                {showInspectorBaseline ? 'Inspector Rejected' : 'Rejected Qty'}
              </span>
              <strong className="iir-summary-value">
                {hasAcceptedEntry || showInspectorBaseline ? displayInspectorRejected : '0'}
              </strong>
            </div>
            <div className={`iir-summary-card ${displayInspectorRejected > 0 ? 'is-warn' : 'is-pass'}`}>
              <span className="iir-summary-label">
                {showInspectorBaseline ? 'Inspector Acceptance' : 'Lot Acceptance'}
              </span>
              <strong className="iir-summary-value">
                {hasAcceptedEntry || showInspectorBaseline ? `${displayInspectorRatePct}%` : '—'}
              </strong>
            </div>
          </div>

          <div className="iir-qty-grid">
            <div className="iir-cell-field">
              <label htmlFor="iir-date">Inspection Date</label>
              <input
                id="iir-date"
                type="date"
                autoComplete="off"
                disabled={!canEditInspection}
                value={inspectionDate}
                onChange={(e) => setInspectionDate(e.target.value)}
                onKeyDown={handleEnterAdvance}
              />
            </div>

            <div className="iir-cell-field">
              <label htmlFor="iir-sampled">Sampled Qty * (Manual)</label>
              <input
                id="iir-sampled"
                type="number"
                min="1"
                max={hasReceivedLot ? rawReceivedLot : undefined}
                autoComplete="off"
                disabled={!canEditInspection}
                placeholder={hasReceivedLot ? `Max ${rawReceivedLot}` : 'Enter sampled qty'}
                value={sampledQty}
                onKeyDown={handleEnterAdvance}
                onChange={(e) => setSampledQty(e.target.value)}
              />
            </div>

            <div className="iir-cell-field">
              <label htmlFor="iir-accepted">
                {showInspectorBaseline ? 'Inspector Accepted Qty' : 'Accepted Qty * (Manual)'}
              </label>
              <input
                id="iir-accepted"
                type="number"
                min="0"
                max={hasReceivedLot ? rawReceivedLot : undefined}
                autoComplete="off"
                disabled={!canEditInspection}
                placeholder={hasReceivedLot ? `Out of ${rawReceivedLot}` : 'Enter accepted qty'}
                value={showInspectorBaseline ? String(displayInspectorAccepted) : acceptedQty}
                onKeyDown={handleEnterAdvance}
                onChange={(e) => handleAcceptedQtyChange(e.target.value)}
              />
            </div>

            <div className="iir-cell-field">
              <label htmlFor="iir-rejected">
                {showInspectorBaseline
                  ? 'Inspector Rejected Qty'
                  : `Rejected Qty (${hasReceivedLot ? 'Received − Accepted' : 'Sampled − Accepted'})`}
              </label>
              <input
                id="iir-rejected"
                type="number"
                min="0"
                autoComplete="off"
                disabled
                value={
                  showInspectorBaseline
                    ? String(displayInspectorRejected)
                    : hasAcceptedEntry
                      ? String(rejectedNum)
                      : '0'
                }
              />
            </div>

            <div className="iir-cell-field">
              <label htmlFor="iir-disposition">Disposition * (Manual)</label>
              <CustomSelect
                id="iir-disposition"
                ariaLabel="Overall Disposition"
                disabled={!canEditInspection}
                value={disposition}
                placeholder="Select disposition"
                options={
                  disposition && !DISPOSITION_OPTIONS.includes(disposition)
                    ? [...DISPOSITION_OPTIONS, disposition]
                    : DISPOSITION_OPTIONS
                }
                advanceOnEnter
                onChange={(val) => setDisposition(val)}
              />
            </div>
          </div>

          <div className="iir-rejection-panel">
            <div className="iir-rejection-head">
              <div className="iir-rejection-title">
                <h3>Rejection Summary &amp; Reasons</h3>
                <span className="iir-count-tag">{rejections.length}</span>
                {displayInspectorRejected > 0 && (
                  <span
                    className={`iir-balance-pill ${
                      itemizedRejectedTotal === displayInspectorRejected ? 'is-valid' : 'is-warn'
                    }`}
                  >
                    Allocated: {itemizedRejectedTotal} / {displayInspectorRejected} rejected
                    {!showInspectorBaseline && remainingRejectedToAllocate > 0
                      ? ` (${remainingRejectedToAllocate} remaining)`
                      : ''}
                  </span>
                )}
                {displayInspectorRejected > 0 && (
                  <span className="iir-balance-pill is-fail">
                    {ncrNumber
                      ? `NCR Linked: ${ncrNumber}`
                      : 'Auto-creates NCR for QC Manager Review'}
                  </span>
                )}
              </div>

              {canEditInspection && (
                <button
                  type="button"
                  className="btn btn-ghost iir-add-rejection-btn"
                  onClick={addRejectionRow}
                >
                  <Plus size={14} strokeWidth={2} aria-hidden="true" />
                  <span>Add Rejection</span>
                </button>
              )}
            </div>

            {hasRejectionRows ? (
              <div className="iir-rejection-list">
                {rejections.map((rej, rIdx) => {
                  const needsObservedMeasurement = isDimensionalRejectionReason(rej.reason);
                  return (
                    <div
                      key={rIdx}
                      className={`iir-rejection-row ${needsObservedMeasurement ? 'has-measurement' : ''} ${
                        !canEditInspection ? 'is-readonly' : ''
                      }`.trim()}
                    >
                      <span className="iir-row-num">{String(rIdx + 1).padStart(2, '0')}</span>

                      <div className="iir-cell-field">
                        <label htmlFor={`rejection-qty-${rIdx}`}>Rejected Qty *</label>
                        <input
                          id={`rejection-qty-${rIdx}`}
                          type="number"
                          min="1"
                          autoComplete="off"
                          disabled={!canEditInspection}
                          placeholder="Qty"
                          value={rej.qty}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => updateRejectionRow(rIdx, 'qty', e.target.value)}
                          onKeyDown={handleEnterAdvance}
                        />
                      </div>

                      <div className="iir-cell-field">
                        <label htmlFor={`rejection-reason-${rIdx}`}>Reason for Rejection *</label>
                        <CustomSelect
                          id={`rejection-reason-${rIdx}`}
                          ariaLabel={`Reason for rejection ${rIdx + 1}`}
                          disabled={!canEditInspection}
                          value={rej.reason || ''}
                          placeholder="Select or type rejection reason"
                          options={PREDEFINED_REJECTION_REASONS}
                          allowCustom
                          inlineSearch
                          advanceOnEnter
                          onChange={(val) => updateRejectionRow(rIdx, 'reason', val)}
                        />
                      </div>

                      {needsObservedMeasurement && (
                        <div className="iir-cell-field">
                          <label htmlFor={`rejection-observed-${rIdx}`}>
                            Observed Measurement *
                          </label>
                          <input
                            id={`rejection-observed-${rIdx}`}
                            type="text"
                            autoComplete="off"
                            disabled={!canEditInspection}
                            placeholder="e.g. 24.85 mm (Spec 25.0 ± 0.1)"
                            value={rej.observedMeasurement || ''}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) =>
                              updateRejectionRow(rIdx, 'observedMeasurement', e.target.value)
                            }
                            onKeyDown={handleEnterAdvance}
                          />
                        </div>
                      )}

                      {canEditInspection && (
                        <button
                          type="button"
                          className="iir-row-remove iir-rejection-remove"
                          aria-label={`Remove rejection row ${rIdx + 1}`}
                          onClick={() => removeRejectionRow(rIdx)}
                        >
                          <Trash2 size={14} strokeWidth={1.75} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="iir-rejection-empty">
                {rejectedNum > 0
                  ? `Enter reasons explaining the ${rejectedNum} rejected units. Click "Add Rejection" to assign quantities and defect reasons.`
                  : canEditInspection
                    ? '0 rejected quantities (Accepted Qty matches Received Qty). Submitting routes the accepted IIR to QC Manager review.'
                    : 'No rejections recorded for this inspection.'}
              </p>
            )}
          </div>

          <div className="iir-remarks-block">
            <label htmlFor="iir-remarks">Inspector Remarks</label>
            <textarea
              id="iir-remarks"
              rows={3}
              disabled={!canEditInspection}
              placeholder="Deviations, NCR reference, calibration IDs, or release notes..."
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
          </div>
        </section>

        {/* Post-Inspection Band: QC Manager Conditional Approval (Reflected from NCR) */}
        {condSummary.hasConditionalApproval && (
          <section className="iir-band iir-conditional-band" aria-label="QC Manager Conditional Approval">
            <ConditionalApprovalSection
              iirReport={{ ...task?.iirReport, iirNumber: task?.iirNumber }}
              ncr={linkedNcr}
              context="iir"
              onOpenLinkedDoc={linkedNcr && onOpenNcrs ? () => onOpenNcrs(linkedNcr) : undefined}
            />
          </section>
        )}

        {(isInReview || isCompleted || managerReviewNotes || (canApproveThisIir && isInwardIir && !hasInitialGrn)) && (
          <section className="iir-band" aria-label="Approver Verification and Review">
            <div className="iir-manager-review-panel" style={{ marginTop: 0 }}>
              <div className="iir-manager-review-head">
                <ShieldCheck size={16} strokeWidth={1.85} aria-hidden="true" />
                <h3>Approver Verification &amp; Review</h3>
                {task.iirReport?.reviewedByName && (
                  <span className="iir-reviewed-meta">
                    Reviewed by <strong>{task.iirReport.reviewedByName}</strong>
                    {task.iirReport?.reviewedAt
                      ? ` · ${new Date(task.iirReport.reviewedAt).toLocaleString()}`
                      : ''}
                  </span>
                )}
              </div>
              {isInwardIir && (!hasInitialGrn || isInReview || isCompleted) && (
                <div className="iir-cell-field" style={{ marginBottom: 12 }}>
                  <label htmlFor="iir-approver-grn">
                    GRN Number
                    {!hasInitialGrn && !isCompleted ? ' * (Mandatory to Approve IIR)' : ''}
                  </label>
                  <input
                    id="iir-approver-grn"
                    type="text"
                    autoComplete="off"
                    disabled={!canWork || !canApproveThisIir || (hasInitialGrn && !isInReview)}
                    placeholder="Enter GRN Number before approving IIR (e.g. GRN-2026-041)"
                    value={grnNumber}
                    onChange={(e) => {
                      setGrnNumber(e.target.value);
                      if (formError) setFormError('');
                    }}
                  />
                </div>
              )}
              <div className="iir-remarks-block">
                <label htmlFor="iir-manager-notes">Approver Comments / Sign-off Notes</label>
                <textarea
                  id="iir-manager-notes"
                  rows={2}
                  disabled={!canWork || !canApproveThisIir}
                  placeholder={
                    canApproveThisIir
                      ? 'Enter verification comments, disposition approval, or return feedback...'
                      : 'Awaiting approver review comments...'
                  }
                  value={managerReviewNotes}
                  onChange={(e) => setManagerReviewNotes(e.target.value)}
                />
              </div>
            </div>
          </section>
        )}

        <footer className="iir-sheet-footer">
          <div className="iir-footer-left">
            <button
              type="button"
              className="btn btn-ghost tm-btn-icon"
              title="Back to Task Manager (Alt+B)"
              onClick={onBack}
            >
              <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
              <span>Back to Tasks</span>
            </button>
            <span className="iir-footer-kbd-hint">
              <kbd>Enter</kbd> next · <kbd>Shift+Enter</kbd> prev · <kbd>Alt+A</kbd> add param ·{' '}
              <kbd>Alt+K</kbd> shortcuts
            </span>
          </div>

          {canWork && (
            <div className="iir-footer-right">
              {canEditInspection && (
                <button
                  type="button"
                  className="btn btn-ghost tm-btn-icon"
                  disabled={Boolean(busyAction)}
                  title="Save Draft (Ctrl+S)"
                  onClick={() => handleAction('draft')}
                >
                  <Save size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span>{busyAction === 'draft' ? 'Saving...' : 'Save Draft'}</span>
                </button>
              )}

              {canApproveThisIir ? (
                <>
                  {task.status === 'Review' ? (
                    <button
                      type="button"
                      className="btn btn-ghost tm-btn-icon"
                      disabled={Boolean(busyAction)}
                      title="Return to inspector for corrections"
                      onClick={() => handleAction('return')}
                    >
                      <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>{busyAction === 'return' ? 'Returning...' : 'Return to Inspector'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost tm-btn-icon"
                      disabled={Boolean(busyAction)}
                      title="Send to Review (Ctrl+Shift+Enter)"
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
                    title="Approve IIR for Accepted Qty only (Ctrl+Enter)"
                    onClick={() => handleAction('complete')}
                  >
                    <CheckCircle2 size={15} strokeWidth={1.85} aria-hidden="true" />
                    <span>
                      {busyAction === 'complete'
                        ? 'Approving...'
                        : rejectedNum > 0
                          ? `Approve IIR (${acceptedNum} Accepted pcs)`
                          : 'Approve & Complete IIR'}
                    </span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary tm-btn-icon"
                  disabled={Boolean(busyAction)}
                  title="Submit IIR & any NCR for Assigned Approver Review (Ctrl+Enter)"
                  onClick={() => handleAction('review')}
                >
                  <Send size={15} strokeWidth={1.85} aria-hidden="true" />
                  <span>
                    {busyAction === 'review'
                      ? 'Submitting for Review...'
                      : rejectedNum > 0
                        ? 'Create NCR & Send for Approval'
                        : 'Submit for Approval'}
                  </span>
                </button>
              )}
            </div>
          )}
        </footer>
      </article>

      {sampleModalIdx !== null && checks[sampleModalIdx] && (() => {
        const modalRow = checks[sampleModalIdx];
        const modalAnalysis = rowAnalyses[sampleModalIdx] || analyzeParameterRow(modalRow, sampleCount);
        const modalSampleCount = modalAnalysis.rowSampleCount;
        const isModalGridLoading = modalSkeletonCount !== null;
        const displaySampleCount = isModalGridLoading ? modalSkeletonCount : modalSampleCount;
        const modalSampleIndices = Array.from({ length: displaySampleCount }, (_, i) => i);
        const specUnit = modalRow.uom?.trim() || '';
        const targetLabel = modalAnalysis.hasLimits
          ? `Target ${formatCalcNumber(modalAnalysis.minLimit)}–${formatCalcNumber(modalAnalysis.maxLimit)}${specUnit ? ` ${specUnit}` : ''}`
          : modalRow.specification?.trim()
            ? `${modalRow.specification.trim()}${specUnit ? ` ${specUnit}` : ''}`
            : specUnit;
        const repeatSuggestion = canEditInspection
          ? getRepeatedSampleSuggestion(modalRow.samples, modalSampleCount)
          : null;
        const fillKey = repeatSuggestion
          ? `${sampleModalIdx}:${repeatSuggestion.value}:${modalSampleCount}`
          : '';
        const showFillPrompt = Boolean(
          !isModalGridLoading && repeatSuggestion && dismissedFillKey !== fillKey
        );

        return (
          <Modal
            open
            label={`Sample Measurements for ${modalRow.parameter.trim() || `Parameter ${sampleModalIdx + 1}`}`}
            cardClassName="tm-modal-landscape"
            onClose={() => closeSampleModal(true)}
          >
            <div className="modal-header">
              <div>
                <div className="iir-sample-modal-kicker">
                  Parameter {String(sampleModalIdx + 1).padStart(2, '0')}
                  {modalRow.instrument ? ` · ${modalRow.instrument}` : ''}
                </div>
                <h3>{modalRow.parameter.trim() || 'Sample Measurements'}</h3>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Close sample entry modal"
                onClick={() => closeSampleModal(true)}
              >
                <X size={16} strokeWidth={2} />
              </button>
            </div>

            <div className="iir-sample-modal-body">
              <div className="iir-sample-modal-toolbar">
                <div className="iir-sample-modal-meta">
                  {targetLabel && <span className="iir-target-chip">{targetLabel}</span>}
                  {modalAnalysis.numericCount > 0 && (
                    <div className="iir-measure-stats">
                      {modalAnalysis.hasLimits && modalAnalysis.evaluatedCount > 0 && (
                        <span
                          className={`iir-stat-fraction ${
                            modalAnalysis.outOfSpecCount > 0 ? 'is-fail' : 'is-pass'
                          }`}
                        >
                          {modalAnalysis.inSpecCount}/{modalAnalysis.evaluatedCount} pass
                        </span>
                      )}
                      <span className="iir-stat-avg">
                        Avg {formatCalcNumber(modalAnalysis.avgReading)}
                        {specUnit ? ` ${specUnit}` : ''}
                      </span>
                    </div>
                  )}
                </div>

                <div className="iir-samples-card-controls">
                  <div className="iir-modal-samples-field">
                    <label htmlFor="modal-sample-count">Samples</label>
                    <input
                      id="modal-sample-count"
                      type="number"
                      min="1"
                      max={MAX_SAMPLE_COLUMNS}
                      autoComplete="off"
                      aria-label={`Number of samples for ${modalRow.parameter.trim() || sampleModalIdx + 1}`}
                      disabled={!canEditInspection}
                      value={modalRow.sampleCount ?? ''}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => handleModalSampleCountChange(e.target.value, modalSampleCount)}
                      onBlur={() => {
                        clearSampleResizeTimer();
                        setModalSkeletonCount(null);
                        if (!parsePositiveSampleCount(modalRow.sampleCount)) {
                          updateCheckField(sampleModalIdx, 'sampleCount', modalSampleCount);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                          e.preventDefault();
                          clearSampleResizeTimer();
                          setModalSkeletonCount(null);
                          if (!parsePositiveSampleCount(modalRow.sampleCount)) {
                            updateCheckField(sampleModalIdx, 'sampleCount', modalSampleCount);
                          }
                          requestAnimationFrame(() => {
                            const firstSample = document.getElementById('modal-sample-0');
                            firstSample?.focus();
                            firstSample?.select?.();
                          });
                        }
                      }}
                    />
                  </div>
                </div>
              </div>

              <div
                className={`iir-samples-strip ${
                  isModalGridLoading ? 'is-skeleton-loading' : 'is-settled'
                }`}
                style={{ '--strip-cols': getBalancedStripCols(displaySampleCount) }}
                aria-busy={isModalGridLoading}
              >
                {modalSampleIndices.map((sIdx) => {
                  if (isModalGridLoading) {
                    return (
                      <div
                        key={`skeleton-${sIdx}`}
                        className="iir-sample-cell is-skeleton skeleton-card"
                        aria-hidden="true"
                      >
                        <div className="iir-sample-cell-head">
                          <span className="skeleton-block iir-sample-skel-label" />
                          <span className="skeleton-block iir-sample-skel-dot" />
                        </div>
                        <div className="iir-sample-skel-value-wrap">
                          <span className="skeleton-block iir-sample-skel-value" />
                        </div>
                      </div>
                    );
                  }
                  const evalState = modalAnalysis.sampleEvals[sIdx] || {
                    status: 'empty',
                    deltaText: '',
                  };
                  return (
                    <div
                      key={sIdx}
                      className={`iir-sample-cell ${
                        evalState.status === 'pass'
                          ? 'is-sample-pass'
                          : evalState.status === 'fail'
                            ? 'is-sample-fail'
                            : ''
                      }`}
                    >
                      <div className="iir-sample-cell-head">
                        <label htmlFor={`modal-sample-${sIdx}`}>S{sIdx + 1}</label>
                        {evalState.status === 'fail' ? (
                          <span className="iir-cell-delta is-fail" title={evalState.deltaText}>
                            {evalState.deltaText.replace(/\s*(over|under)$/i, '')}
                          </span>
                        ) : evalState.status === 'pass' ? (
                          <span className="iir-cell-dot-ok" aria-label="In tolerance" />
                        ) : null}
                      </div>
                      <input
                        id={`modal-sample-${sIdx}`}
                        type="text"
                        autoComplete="off"
                        className="iir-sample-input"
                        disabled={!canEditInspection}
                        placeholder={modalRow.specification || modalRow.uom || '—'}
                        value={modalRow.samples?.[sIdx] ?? ''}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => updateSampleReading(sampleModalIdx, sIdx, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey) return;
                          e.preventDefault();
                          if (e.shiftKey) {
                            if (sIdx > 0) {
                              const prevEl = document.getElementById(`modal-sample-${sIdx - 1}`);
                              prevEl?.focus();
                              prevEl?.select?.();
                            }
                            return;
                          }
                          if (sIdx + 1 < modalSampleCount) {
                            const nextEl = document.getElementById(`modal-sample-${sIdx + 1}`);
                            nextEl?.focus();
                            nextEl?.select?.();
                          } else {
                            closeSampleModal(true);
                          }
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="iir-sample-modal-footer">
              <div className="iir-footer-right">
                {canEditInspection ? (
                  <>
                    {canAddNextParam && (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => {
                          closeSampleModal(false);
                          addCheckRow();
                        }}
                      >
                        Done &amp; Add Next Parameter
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => closeSampleModal(true)}
                    >
                      Save Samples
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => closeSampleModal(false)}
                  >
                    Close
                  </button>
                )}
              </div>
            </div>

            {showFillPrompt &&
              createPortal(
                <div className="iir-center-toast-wrap" role="status" aria-live="polite">
                  <div className="iir-center-toast">
                    <span className="iir-center-toast-icon" aria-hidden="true">
                      <CheckCircle2 size={16} strokeWidth={2} />
                    </span>
                    <div className="iir-center-toast-body">
                      <div className="iir-center-toast-title">
                        Fill remaining <strong>{repeatSuggestion.emptyCount}</strong>{' '}
                        {repeatSuggestion.emptyCount === 1 ? 'sample' : 'samples'} with{' '}
                        <strong>
                          {repeatSuggestion.value}
                          {specUnit ? ` ${specUnit}` : ''}
                        </strong>
                        ?
                      </div>
                      <div className="iir-center-toast-sub">
                        Repeated reading detected · <kbd>Alt+F</kbd> to fill
                      </div>
                    </div>
                    <div className="iir-center-toast-actions">
                      <button
                        type="button"
                        className="btn btn-primary iir-fill-btn"
                        title="Fill remaining samples (Alt+F)"
                        onClick={() => fillRemainingSamples(sampleModalIdx, repeatSuggestion.value)}
                      >
                        Fill Balance ({repeatSuggestion.emptyCount})
                      </button>
                      <button
                        type="button"
                        className="toast-close"
                        aria-label="Dismiss fill balance suggestion"
                        title="Dismiss"
                        onClick={() => setDismissedFillKey(fillKey)}
                      >
                        <X size={14} strokeWidth={2} />
                      </button>
                    </div>
                  </div>
                </div>,
                document.body
              )}
          </Modal>
        );
      })()}
    </section>
  );
}
