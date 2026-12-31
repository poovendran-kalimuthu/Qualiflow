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
  RotateCcw,
  Save,
  ScanBarcode,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import CustomSelect, { focusAdjacentField } from './CustomSelect.jsx';
import { qmsApi } from '../api/client.js';
import Modal from './Modal.jsx';
import BarcodeScannerModal, { normalizeScannedProductId } from './BarcodeScannerModal.jsx';
import { IirSkeletonSheet } from './SkeletonLoaders.jsx';
import { TaskOverviewTimelineSection } from './TaskTimelineOverview.jsx';
import ConditionalApprovalSection from './ConditionalApprovalSection.jsx';
import { getConditionalApprovalSummary } from '../utils/conditionalApprovalHelpers.js';
import { isValidGrnNumber, normalizeGrnNumber } from '../utils/releaseLabelHelpers.js';
import { downloadIirPdfReport } from '../utils/iirPdfReport.js';
import { reportAlert } from '../utils/toastBus.js';
import { confirmAction } from '../utils/confirmBus.js';
import { buildDraftKey, clearDraft, readDraft, writeDraft } from '../utils/draftStorage.js';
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

const PREDEFINED_DEVICE_FAIL_REASONS = [
  'Power / Boot Failure',
  'Sensor / Output Drift',
  'Communication / Interface Fault',
  'Display / LED Defect',
  'Enclosure / Cosmetic Damage',
  'Calibration Out of Spec',
  'Wiring / Solder Defect',
  'Missing Accessory / Label',
  'Other Functional Failure',
];

const MAX_SAMPLE_COLUMNS = 20;
const MAX_DEVICE_ROWS = 100;
const DEVICES_PER_PAGE = 10;

function getTaskVersionKey(t) {
  if (!t) return '';
  return [
    t._id,
    t.updatedAt || '',
    t.status || '',
    t.iirNumber || '',
    t.details?.grnNumber || t.details?.poOrGrnNumber || '',
    t.details?.workOrderNumber || '',
    t.details?.productionOrderNumber || '',
    t.iirReport?.updatedAt || '',
    t.iirReport?.grnClosed ? '1' : '0',
  ].join('|');
}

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

function findDeviceProductIdViolation(rows = []) {
  const passedRowByPid = new Map();
  for (let i = 0; i < rows.length; i += 1) {
    const rawPid = String(rows[i]?.productId ?? rows[i]?.parameter ?? '');
    if (rawPid && /\s/.test(rawPid)) {
      const displayPid = rawPid.trim() || rawPid;
      return {
        index: i,
        type: 'spaces',
        productId: displayPid,
        message: `Product ID on Device #${String(i + 1).padStart(2, '0')} ("${displayPid}") cannot contain spaces.`,
      };
    }
    const trimmedPid = rawPid.trim();
    if (!trimmedPid) continue;
    const pidKey = trimmedPid.toLowerCase();
    if (passedRowByPid.has(pidKey)) {
      const passedIdx = passedRowByPid.get(pidKey);
      return {
        index: i,
        passedIndex: passedIdx,
        type: 'duplicate-after-pass',
        productId: trimmedPid,
        message: `Product ID "${trimmedPid}" already Passed on Device #${String(passedIdx + 1).padStart(2, '0')} and cannot be repeated on Device #${String(i + 1).padStart(2, '0')}.`,
      };
    }
    if (rows[i]?.result === 'Pass') {
      passedRowByPid.set(pidKey, i);
    }
  }
  return null;
}

function getDeviceProductIdErrors(rows = []) {
  const passedRowByPid = new Map();
  const errorMap = new Map();
  for (let i = 0; i < rows.length; i += 1) {
    const rawPid = String(rows[i]?.productId ?? rows[i]?.parameter ?? '');
    if (rawPid && /\s/.test(rawPid)) {
      errorMap.set(i, 'Spaces are not allowed in Product ID.');
      continue;
    }
    const trimmedPid = rawPid.trim();
    if (!trimmedPid) continue;
    const pidKey = trimmedPid.toLowerCase();
    if (passedRowByPid.has(pidKey)) {
      const passedIdx = passedRowByPid.get(pidKey);
      errorMap.set(
        i,
        `Already Passed on #${String(passedIdx + 1).padStart(2, '0')} — cannot repeat.`
      );
      continue;
    }
    if (rows[i]?.result === 'Pass') {
      passedRowByPid.set(pidKey, i);
    }
  }
  return errorMap;
}

function getFirstMissingParamField(
  row,
  idx,
  isMechanical,
  isCheckpointsMode = false,
  isDeviceFir = false,
  isVendorVir = false
) {
  if (isDeviceFir) {
    if (!String(row?.productId ?? row?.parameter ?? '').trim()) {
      return { id: `device-product-id-${idx}`, label: 'Product ID' };
    }
    if (!CHECKPOINT_RESULT_OPTIONS.includes(row?.result)) {
      return { id: `device-result-${idx}`, label: 'Result' };
    }
    if (row?.result === 'Fail' && !String(row?.reason || '').trim()) {
      return { id: `device-reason-${idx}`, label: 'Reason (if Fail)' };
    }
    return null;
  }
  if (isCheckpointsMode) {
    if (!String(row?.parameter || '').trim()) {
      return { id: `check-param-${idx}`, label: 'Check point' };
    }
    if (!CHECKPOINT_RESULT_OPTIONS.includes(row?.result)) {
      return { id: `check-result-${idx}`, label: 'Result' };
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
  if ((isMechanical || isVendorVir) && !String(row?.instrument || '').trim()) {
    return { id: `check-inst-${idx}`, label: 'Instrument' };
  }
  if ((isMechanical || isVendorVir) && !String(row?.uom || '').trim()) {
    return { id: `check-uom-${idx}`, label: 'UOM' };
  }
  if (!parsePositiveSampleCount(row?.sampleCount)) {
    return { id: `check-samples-${idx}`, label: 'No. of Samples' };
  }
  if (isVendorVir && !String(row?.remarks || '').trim()) {
    return { id: `check-remarks-${idx}`, label: 'Remarks' };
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
    const isDeviceTask = task?.category === 'Device Inspection';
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
      const savedProductId = isDeviceTask
        ? String(c.productId || c.parameter || '')
          .replace(/\s+/g, '')
          .toUpperCase()
        : c.productId || '';
      return {
        partKey: c.partKey || '',
        partName: c.partName || '',
        deviceName: c.deviceName || '',
        parameter: isDeviceTask ? savedProductId : c.parameter || '',
        productId: savedProductId,
        reason: c.reason || '',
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
        result: c.result || '',
        remarks: c.remarks || '',
      };
    });
  }
  return [];
}

function getSavedVirParts(task, savedChecks = []) {
  if (task?.category !== 'Vendor-line Inspection') return [];
  const rawParts = Array.isArray(task?.iirReport?.virParts) ? task.iirReport.virParts : [];
  if (rawParts.length > 0) {
    return rawParts.map((p, idx) => {
      const pRec = Number(p?.receivedQty || 0);
      const pSampled = Number(p?.sampledQty || 0);
      const pAccepted = Number(p?.acceptedQty ?? 0);
      const hasSampled = pSampled > 0 || pAccepted > 0 || pRec > 0;
      const pRej = pRec > 0 ? Math.max(0, pRec - pAccepted) : Math.max(0, pSampled - pAccepted);
      return {
        partKey: String(p?.partKey || `part-${idx + 1}`).trim(),
        partName: String(p?.partName || '').trim(),
        deviceName: String(p?.deviceName || '').trim(),
        poNumber: String(p?.poNumber || '').trim(),
        receivedQty: Number(p?.receivedQty || 0) > 0 ? String(Number(p.receivedQty)) : '',
        drawingNumber: String(p?.drawingNumber || '').trim(),
        revNumber: String(p?.revNumber || '').trim(),
        sampledQty: pSampled > 0 ? String(pSampled) : '',
        acceptedQty: hasSampled ? String(Math.max(0, pAccepted)) : '',
        rejectedQty: String(pRej),
        disposition: String(p?.disposition || '').trim(),
        rejectionReason: String(p?.rejectionReason || '').trim(),
        approvedForDispatch: Boolean(p?.approvedForDispatch),
        dispatchedAt: p?.dispatchedAt || null,
        returnedToVendor: Boolean(p?.returnedToVendor),
        returnedToVendorAt: p?.returnedToVendorAt || null,
        dispatchApproved: Boolean(p?.dispatchApproved),
        dispatchUpdatedAt: p?.dispatchUpdatedAt || null,
        dispatchUpdatedBy: String(p?.dispatchUpdatedBy || '').trim(),
        dispatchUpdatedByName: String(p?.dispatchUpdatedByName || '').trim(),
        dispatchNotes: String(p?.dispatchNotes || '').trim(),
      };
    });
  }
  const map = new Map();
  savedChecks.forEach((c, idx) => {
    const key = String(c?.partKey || '').trim() || `part-legacy-${idx + 1}`;
    const pName = String(c?.partName || '').trim();
    const dName = String(c?.deviceName || '').trim();
    if (c?.partKey && map.has(key)) return;
    if (!c?.partKey && map.size > 0 && !pName && !dName) return;
    const dedupeKey = c?.partKey
      ? key
      : pName || dName
        ? `${pName.toLowerCase()}::${dName.toLowerCase()}`
        : 'part-default';
    if (!map.has(dedupeKey)) {
      map.set(dedupeKey, {
        partKey: c?.partKey ? key : dedupeKey,
        partName: pName,
        deviceName: dName,
        poNumber: '',
        receivedQty: '',
        drawingNumber: '',
        revNumber: '',
        sampledQty: '',
        acceptedQty: '',
        rejectedQty: '0',
        disposition: '',
        rejectionReason: '',
        approvedForDispatch: false,
        dispatchedAt: null,
        returnedToVendor: false,
        returnedToVendorAt: null,
      });
    }
  });
  return Array.from(map.values());
}

function getVirPartGateIssue(part, pIdx, checksList = [], defaultSampleCount = 1, { requireDispatch = true } = {}) {
  if (!part) return null;
  const tag = `Part #${String(pIdx + 1).padStart(2, '0')}`;
  const partName = String(part.partName || '').trim();
  const deviceName = String(part.deviceName || '').trim();
  if (!partName) {
    return {
      fieldId: `vir-part-name-${pIdx}`,
      message: `Enter Part Name for ${tag}.`,
    };
  }
  if (!deviceName) {
    return {
      fieldId: `vir-device-name-${pIdx}`,
      message: `Enter Device Name for "${partName}".`,
    };
  }
  const poNumber = String(part.poNumber || '').trim();
  if (!poNumber) {
    return {
      fieldId: `vir-part-po-${pIdx}`,
      message: `Enter PO Number for "${partName}".`,
    };
  }
  const rRaw = String(part.receivedQty ?? '').trim();
  const rNum = Number(part.receivedQty);
  if (!rRaw || !Number.isFinite(rNum) || rNum <= 0) {
    return {
      fieldId: `vir-part-received-${pIdx}`,
      message: `Enter Received Qty (> 0) for "${partName}".`,
    };
  }
  const drawingNumber = String(part.drawingNumber || '').trim();
  if (!drawingNumber) {
    return {
      fieldId: `vir-part-drawing-${pIdx}`,
      message: `Enter Drawing Number for "${partName}".`,
    };
  }
  const revNumber = String(part.revNumber || '').trim();
  if (!revNumber) {
    return {
      fieldId: `vir-part-rev-${pIdx}`,
      message: `Enter Rev Number for "${partName}".`,
    };
  }
  const partEntries = checksList
    .map((row, idx) => ({ row, idx }))
    .filter(({ row }) => row.partKey === part.partKey);
  if (partEntries.length === 0) {
    return {
      fieldId: `vir-add-param-${pIdx}`,
      message: `Add at least one Parameter under "${partName}" (${deviceName}).`,
    };
  }
  for (const { row, idx } of partEntries) {
    const missing = getFirstMissingParamField(row, idx, false, false, false, true);
    if (missing) {
      return {
        fieldId: missing.id,
        message: `Complete ${missing.label} on "${partName}" parameter row before moving to Approved for Dispatch.`,
      };
    }
    const rowCount = clampSampleCount(row.sampleCount || defaultSampleCount);
    const allFilled =
      Array.isArray(row.samples) &&
      row.samples.length >= rowCount &&
      row.samples.slice(0, rowCount).every((s) => String(s ?? '').trim().length > 0);
    if (!allFilled) {
      return {
        fieldId: `check-samples-${idx}`,
        message: `Fill all ${rowCount} sample reading(s) for parameter "${row.parameter}" under "${partName}".`,
      };
    }
  }
  const sRaw = String(part.sampledQty ?? '').trim();
  const aRaw = String(part.acceptedQty ?? '').trim();
  const sNum = Number(part.sampledQty);
  const aNum = Number(part.acceptedQty);
  if (!sRaw || !Number.isFinite(sNum) || sNum <= 0) {
    return {
      fieldId: `vir-part-sampled-${pIdx}`,
      message: `Enter Sampled Qty (> 0) in Partwise Summary for "${partName}".`,
    };
  }
  if (sNum > rNum) {
    return {
      fieldId: `vir-part-sampled-${pIdx}`,
      message: `Sampled Qty (${sNum}) cannot exceed Received Qty (${rNum}) for "${partName}".`,
    };
  }
  if (!aRaw || !Number.isFinite(aNum) || aNum < 0 || aNum > rNum) {
    return {
      fieldId: `vir-part-accepted-${pIdx}`,
      message: `Enter valid Accepted Qty (0–${rNum}) in Partwise Summary for "${partName}".`,
    };
  }
  const rejNum = Math.max(0, rNum - aNum);
  if (!String(part.disposition || '').trim()) {
    return {
      fieldId: `vir-part-disposition-${pIdx}`,
      message: `Select Disposition in Partwise Summary for "${partName}".`,
    };
  }
  if (rejNum > 0 && !String(part.rejectionReason || '').trim()) {
    return {
      fieldId: `vir-part-reason-${pIdx}`,
      message: `Enter Rejection Reason for the ${rejNum} rejected unit(s) on "${partName}".`,
    };
  }
  if (requireDispatch && !part.approvedForDispatch && !part.returnedToVendor) {
    return {
      fieldId: `vir-part-dispatch-btn-${pIdx}`,
      message: `Move "${partName}" to Approved for Dispatch or mark as Returned to Vendor before adding another Part or submitting.`,
    };
  }
  return null;
}

function getTaskSpecEntries(task) {
  const d = task?.details || {};
  const entries = [];
  if (d.partName) entries.push(['Part Name', d.partName]);
  if (d.assemblyName) entries.push(['Assembly Name', d.assemblyName]);
  if (d.deviceName) entries.push(['Device Name', d.deviceName]);
  if (d.deviceModel) entries.push(['Device / Model', d.deviceModel]);
  if (d.deviceCategory) entries.push(['Device Category', d.deviceCategory]);
  if (d.inspectionDescription) entries.push(['Inspection Description', d.inspectionDescription]);
  if (d.vendorName || d.supplierName) entries.push(['Vendor Name', d.vendorName || d.supplierName]);
  if (d.partNumber) entries.push(['Part Number', d.partNumber]);
  if (d.drawingNumber) entries.push(['Drawing Number', d.drawingNumber]);
  if (d.revNumber) entries.push(['Rev Number', d.revNumber]);
  if (d.mpnNumber) entries.push(['MPN Number', d.mpnNumber]);
  if (d.serialNumber) entries.push(['Serial / Unit #', d.serialNumber]);
  if (d.grnNumber || d.poOrGrnNumber) entries.push(['GRN / PO', d.grnNumber || d.poOrGrnNumber]);
  if (d.workOrderNumber) entries.push(['Prod / Work Order No', d.workOrderNumber]);
  if (d.productionOrderNumber) entries.push(['Production Order No', d.productionOrderNumber]);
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
  tasks = [],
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
  const [workOrderNumber, setWorkOrderNumber] = useState('');
  const [productionOrderNumber, setProductionOrderNumber] = useState('');
  const [deviceCountInput, setDeviceCountInput] = useState('');
  const [devicePage, setDevicePage] = useState(1);
  const [rejections, setRejections] = useState([]);
  const [virParts, setVirParts] = useState([]);
  const [dbMasterParts, setDbMasterParts] = useState([]);
  const [dbMasterDevices, setDbMasterDevices] = useState([]);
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
  const [barcodeScanTarget, setBarcodeScanTarget] = useState(null); // null | { mode: 'row' | 'continuous', index: number }
  const [editingMasterData, setEditingMasterData] = useState(false);
  const [masterDataDraft, setMasterDataDraft] = useState({
    vendorName: '',
    partName: '',
    partNumber: '',
    grnNumber: '',
    drawingNumber: '',
    revNumber: '',
    mpnNumber: '',
    workOrderNumber: '',
    productionOrderNumber: '',
    receivedQty: '',
    deviceCategory: 'New',
    lineContact: '',
  });
  const [masterDataError, setMasterDataError] = useState('');
  const [savingMasterData, setSavingMasterData] = useState(false);
  const [localDraftSavedAt, setLocalDraftSavedAt] = useState(0);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const shortcutActionsRef = useRef(null);
  const sampleResizeTimerRef = useRef(null);
  const loadedTaskVersionRef = useRef('');
  const preserveLocalStateRef = useRef('');
  const skipNextAutoSaveRef = useRef(false);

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
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('keydown', onWindowKeyDown, { capture: true });
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('keydown', onWindowKeyDown, { capture: true });
      clearSampleResizeTimer();
    };
  }, []);

  useEffect(() => {
    if (!task) {
      loadedTaskVersionRef.current = '';
      preserveLocalStateRef.current = '';
      return;
    }
    const versionKey = getTaskVersionKey(task);
    if (preserveLocalStateRef.current && preserveLocalStateRef.current === task._id) {
      preserveLocalStateRef.current = '';
      loadedTaskVersionRef.current = versionKey;
      return;
    }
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
    setDisposition(
      task.category === 'Device Inspection'
        ? 'Accepted'
        : report.inspectorDisposition || report.disposition || ''
    );
    setNcrNumber(report.ncrNumber || '');
    const inheritedSplitGrn = (() => {
      const own = String(task.details?.grnNumber || task.details?.poOrGrnNumber || '').trim();
      if (own) return own;
      const bId = String(task.splitGroup?.batchId || '').trim();
      if (!bId || !Array.isArray(tasks)) return '';
      const sib = tasks.find(
        (t) =>
          String(t.splitGroup?.batchId || '').trim() === bId &&
          String(t.details?.grnNumber || t.details?.poOrGrnNumber || '').trim()
      );
      return sib ? String(sib.details?.grnNumber || sib.details?.poOrGrnNumber || '').trim() : '';
    })();
    setGrnNumber(inheritedSplitGrn);
    setWorkOrderNumber(String(task.details?.workOrderNumber || '').trim());
    setProductionOrderNumber(String(task.details?.productionOrderNumber || '').trim());
    setEditingMasterData(false);
    setMasterDataError('');
    setMasterDataDraft({
      vendorName: String(task.details?.vendorName || task.details?.supplierName || '').trim(),
      partName: String(
        task.details?.deviceModel || task.details?.partName || task.details?.assemblyName || ''
      ).trim(),
      partNumber: String(task.details?.serialNumber || task.details?.partNumber || '').trim(),
      grnNumber: inheritedSplitGrn,
      drawingNumber: String(task.details?.drawingNumber || '').trim(),
      revNumber: String(task.details?.revNumber || '').trim(),
      mpnNumber: String(task.details?.mpnNumber || '').trim(),
      workOrderNumber: String(task.details?.workOrderNumber || '').trim(),
      productionOrderNumber: String(task.details?.productionOrderNumber || '').trim(),
      receivedQty: String(task.details?.receivedQty ?? task.details?.sampleQty ?? '').trim(),
      deviceCategory: String(task.details?.deviceCategory || 'New').trim() || 'New',
      lineContact: String(task.details?.lineContact || '').trim(),
    });
    setRejections(
      Array.isArray(report.rejections)
        ? report.rejections.map((r) => ({
          qty: r?.qty !== undefined && r?.qty !== null ? String(r.qty) : '',
          reason: String(r?.reason || ''),
          observedMeasurement: String(r?.observedMeasurement || ''),
        }))
        : []
    );
    const restoredVirParts = getSavedVirParts(task, savedChecks);
    const normalizedVirChecks =
      task.category === 'Vendor-line Inspection'
        ? savedChecks.map((row) => {
          if (row.partKey) return row;
          const matchPart =
            restoredVirParts.find(
              (p) =>
                p.partName === String(row.partName || '').trim() &&
                p.deviceName === String(row.deviceName || '').trim()
            ) || restoredVirParts[0];
          return matchPart
            ? {
              ...row,
              partKey: matchPart.partKey,
              partName: row.partName || matchPart.partName,
              deviceName: row.deviceName || matchPart.deviceName,
            }
            : row;
        })
        : savedChecks;
    setVirParts(restoredVirParts);
    setChecks(normalizedVirChecks);
    setDevicePage(1);
    setDeviceCountInput(
      task.category === 'Device Inspection'
        ? savedChecks.length > 0
          ? String(savedChecks.length)
          : String(report.sampledQty > 0 ? report.sampledQty : '')
        : ''
    );
    setRemarks(report.remarks || '');
    setManagerReviewNotes(report.managerReviewNotes || '');
    setFormError('');
    setSampleModalIdx(null);
    setEditingParamIdx(null);
    setDismissedFillKey('');
    setBarcodeScanTarget(null);

    skipNextAutoSaveRef.current = true;
    const serverUpdatedMs = task.updatedAt ? new Date(task.updatedAt).getTime() : 0;
    const isEditableStatus = task.status !== 'Complete' && task.status !== 'Review';
    const localDraft = isEditableStatus ? readDraft(buildDraftKey('iir', task._id)) : null;
    if (localDraft?.data && (!serverUpdatedMs || localDraft.savedAt >= serverUpdatedMs)) {
      const d = localDraft.data;
      if (d.inspectionDate !== undefined) setInspectionDate(d.inspectionDate);
      if (d.sampleCount !== undefined) setSampleCount(d.sampleCount);
      if (d.sampledQty !== undefined) setSampledQty(d.sampledQty);
      if (d.acceptedQty !== undefined) setAcceptedQty(d.acceptedQty);
      if (d.rejectedQty !== undefined) setRejectedQty(d.rejectedQty);
      if (d.disposition !== undefined) setDisposition(d.disposition);
      if (d.ncrNumber !== undefined) setNcrNumber(d.ncrNumber);
      if (d.grnNumber !== undefined) setGrnNumber(d.grnNumber);
      if (d.workOrderNumber !== undefined) setWorkOrderNumber(d.workOrderNumber);
      if (d.productionOrderNumber !== undefined) setProductionOrderNumber(d.productionOrderNumber);
      if (d.deviceCountInput !== undefined) setDeviceCountInput(d.deviceCountInput);
      if (Array.isArray(d.rejections)) setRejections(d.rejections);
      if (Array.isArray(d.virParts)) setVirParts(d.virParts);
      if (Array.isArray(d.checks)) setChecks(d.checks);
      if (d.remarks !== undefined) setRemarks(d.remarks);
      setLocalDraftSavedAt(localDraft.savedAt || Date.now());
    } else {
      setLocalDraftSavedAt(0);
    }
  }, [task]);

  const specEntries = useMemo(() => getTaskSpecEntries(task), [task]);
  const linkedNcr = useMemo(
    () =>
      task && task.category !== 'Device Inspection'
        ? ncrs.find((n) => n.taskId === task._id) || null
        : null,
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
    ? task.category === 'Device Inspection'
      ? 'QC Manager'
      : (task.assignedByRole === 'QC Inspector'
        ? task.taskApprovedByName || task.taskApprovedBy
        : task.assignedByName || task.assignedBy || task.createdBy) || 'the assigned Manager/Engineer'
    : 'the assigned Manager/Engineer';
  const acceptedOwnerLabel = task
    ? task.acceptedByName || task.acceptedBy || task.assignedTo || 'the assigned inspector'
    : 'the assigned inspector';
  const isSubAssemblyIir = task?.subCategory === 'Sub - Assembly QC';
  const isDeviceFir = task?.category === 'Device Inspection';
  const isVendorVir = task?.category === 'Vendor-line Inspection';

  useEffect(() => {
    if (!isVendorVir) return undefined;
    let active = true;
    qmsApi
      .listMasterReferences()
      .then((res) => {
        if (!active || !res?.data) return;
        setDbMasterParts(Array.isArray(res.data.parts) ? res.data.parts : []);
        setDbMasterDevices(Array.isArray(res.data.devices) ? res.data.devices : []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isVendorVir]);

  const virPartNameSuggestions = useMemo(() => {
    const seen = new Map();
    for (const raw of dbMasterParts) {
      const clean = String(raw || '').trim();
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (!seen.has(lower)) seen.set(lower, clean);
    }
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  }, [dbMasterParts]);

  const virDeviceNameSuggestions = useMemo(() => {
    const seen = new Map();
    for (const raw of dbMasterDevices) {
      const clean = String(raw || '').trim();
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (!seen.has(lower)) seen.set(lower, clean);
    }
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  }, [dbMasterDevices]);
  const isNcrEligible = !isDeviceFir && !isVendorVir;
  const reportDocCode = isDeviceFir
    ? 'FIR'
    : isVendorVir
      ? 'VIR'
      : 'IIR';
  const isInwardIir =
    task?.category === 'Inward Inspection' && !isSubAssemblyIir;
  const splitBatchGrn = useMemo(() => {
    const own = String(task?.details?.grnNumber || task?.details?.poOrGrnNumber || '').trim();
    if (own) return own;
    const bId = String(task?.splitGroup?.batchId || '').trim();
    if (!bId || !Array.isArray(tasks)) return '';
    const sib = tasks.find(
      (t) =>
        String(t.splitGroup?.batchId || '').trim() === bId &&
        String(t.details?.grnNumber || t.details?.poOrGrnNumber || '').trim()
    );
    return sib ? String(sib.details?.grnNumber || sib.details?.poOrGrnNumber || '').trim() : '';
  }, [task, tasks]);
  const hasInitialGrn = Boolean(splitBatchGrn);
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

  async function handleResetLocalDraft() {
    if (!task?._id || !canEditInspection) return;
    const confirmed = await confirmAction({
      title: 'Reset & Empty Inspection Draft',
      message: `Clear all unsaved entries and reset this ${reportDocCode} form to empty?`,
      confirmLabel: 'Reset / Empty',
      tone: 'danger',
    });
    if (!confirmed) return;
    skipNextAutoSaveRef.current = true;
    clearDraft(buildDraftKey('iir', task._id));
    setLocalDraftSavedAt(0);
    setInspectionDate(new Date().toISOString().slice(0, 10));
    setSampleCount(3);
    setSampledQty('');
    setAcceptedQty('');
    setRejectedQty('0');
    setDisposition(isDeviceFir ? 'Accepted' : '');
    setNcrNumber('');
    setRejections([]);
    setVirParts([]);
    setChecks([]);
    setDeviceCountInput('');
    setDevicePage(1);
    setRemarks('');
    setFormError('');
  }

  useEffect(() => {
    if (!task?._id || !canEditInspection) return;
    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      const ok = writeDraft(buildDraftKey('iir', task._id), {
        inspectionDate,
        sampleCount,
        sampledQty,
        acceptedQty,
        rejectedQty,
        disposition,
        ncrNumber,
        grnNumber,
        workOrderNumber,
        productionOrderNumber,
        deviceCountInput,
        rejections,
        virParts,
        checks,
        remarks,
      });
      if (ok) setLocalDraftSavedAt(Date.now());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    task?._id,
    canEditInspection,
    inspectionDate,
    sampleCount,
    sampledQty,
    acceptedQty,
    rejectedQty,
    disposition,
    ncrNumber,
    grnNumber,
    workOrderNumber,
    productionOrderNumber,
    deviceCountInput,
    rejections,
    virParts,
    checks,
    remarks,
  ]);
  const canEditMasterData = Boolean(
    onSaveIir &&
      (canApproveThisIir ||
        ['QC Manager', 'Administration', 'QC Engineer', 'QC Engineer Vendor Line'].includes(
          currentUser?.role
        ))
  );

  async function handleSaveMasterData(e) {
    e.preventDefault();
    if (!onSaveIir || savingMasterData) return;
    setMasterDataError('');

    const payload = {
      action: 'update_master_data',
      vendorName: String(masterDataDraft.vendorName || '').trim(),
      partName: String(masterDataDraft.partName || '').trim(),
      partNumber: String(masterDataDraft.partNumber || '').trim(),
      grnNumber: normalizeGrnNumber(masterDataDraft.grnNumber || ''),
      ...(task?.subCategory === 'Mechanical components Inward' ||
      masterDataDraft.drawingNumber ||
      masterDataDraft.revNumber
        ? {
            drawingNumber: String(masterDataDraft.drawingNumber || '').trim(),
            revNumber: String(masterDataDraft.revNumber || '').trim(),
          }
        : {}),
      ...(task?.subCategory === 'Electrical & Electronics components Inward' ||
      masterDataDraft.mpnNumber
        ? { mpnNumber: String(masterDataDraft.mpnNumber || '').trim() }
        : {}),
      workOrderNumber: String(masterDataDraft.workOrderNumber || '').trim(),
      productionOrderNumber: String(masterDataDraft.productionOrderNumber || '').trim(),
      receivedQty: String(masterDataDraft.receivedQty || '').trim(),
      ...(isDeviceFir ? { deviceCategory: masterDataDraft.deviceCategory || 'New' } : {}),
      ...(isVendorVir ? { lineContact: String(masterDataDraft.lineContact || '').trim() } : {}),
    };

    if (payload.grnNumber && !isValidGrnNumber(payload.grnNumber)) {
      reportAlert(
        setMasterDataError,
        'GRN Number must match format GRN- followed by 1 to 10 digits (e.g. GRN-000472).',
        'Master Data'
      );
      return;
    }

    if (payload.receivedQty !== '') {
      const q = Number(payload.receivedQty);
      if (!Number.isFinite(q) || q < 0) {
        reportAlert(setMasterDataError, 'Quantity must be a valid non-negative number.', 'Master Data');
        return;
      }
    }

    setSavingMasterData(true);
    try {
      await onSaveIir(task._id, payload);
      setGrnNumber(payload.grnNumber);
      setWorkOrderNumber(payload.workOrderNumber);
      setProductionOrderNumber(payload.productionOrderNumber);
      setEditingMasterData(false);
    } catch (err) {
      reportAlert(
        setMasterDataError,
        err.message || 'Failed to update master data.',
        'Master Data'
      );
    } finally {
      setSavingMasterData(false);
    }
  }
  const isLocked =
    Boolean(task) &&
    (isTaskAssigned(task) || accepted) &&
    !canUserWorkOnTask(task, currentUser);
  const isMechanical = task?.subCategory === 'Mechanical components Inward';
  const isCheckpointsMode = CHECKPOINT_SUBCATEGORIES.includes(task?.subCategory);

  const virTotalReceivedQty = isVendorVir
    ? virParts.reduce((sum, p) => {
        const n = Number(p?.receivedQty || 0);
        return Number.isFinite(n) && n > 0 ? sum + n : sum;
      }, 0)
    : 0;
  const rawReceivedLot =
    isVendorVir && virTotalReceivedQty > 0
      ? virTotalReceivedQty
      : Number(task?.details?.receivedQty || task?.details?.sampleQty || 0);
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
  const receivedQtyLabel =
    isVendorVir && virTotalReceivedQty > 0
      ? virTotalReceivedQty
      : task?.details?.receivedQty || task?.details?.sampleQty || '—';
  const rateDenominator = hasReceivedLot ? rawReceivedLot : sampledNum;
  const passRatePct =
    rateDenominator > 0 && hasAcceptedEntry && acceptedNum >= 0
      ? Math.min(100, Math.max(0, Math.round((acceptedNum / rateDenominator) * 100)))
      : 0;
  const condSummary = getConditionalApprovalSummary({
    iirReport: task?.iirReport,
    ncr: linkedNcr,
  });
  const showInspectorBaseline = !canEditInspection && condSummary.hasPostNcrDecision;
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
    (row, idx) =>
      getFirstMissingParamField(
        row,
        idx,
        isMechanical,
        isCheckpointsMode,
        isDeviceFir,
        isVendorVir
      ) !== null
  );
  const canAddNextParam = canEditInspection && incompleteRowIdx === -1;
  const devicePidViolation = isDeviceFir ? findDeviceProductIdViolation(checks) : null;
  const isDeviceCountLocked = isDeviceFir && checks.length > 0;
  const configuredChecks = checks
    .map((row, idx) => ({ row, idx, analysis: rowAnalyses[idx] }))
    .filter(({ row, analysis }) => {
      if (isDeviceFir) {
        return Boolean(String(row.productId || row.parameter || '').trim());
      }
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
      else if (row.result === 'Pass') acc.passParams += 1;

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
      const target = document.getElementById(
        focusFieldId ||
        (isDeviceFir ? `device-product-id-${rowIndex}` : `check-param-${rowIndex}`)
      );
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
      isCheckpointsMode,
      isDeviceFir,
      isVendorVir
    );
    if (missing) {
      const missingEl = document.getElementById(missing.id);
      missingEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      requestAnimationFrame(() => missingEl?.focus({ preventScroll: true }));
      return;
    }
    if (isDeviceFir) {
      const pidViolation = findDeviceProductIdViolation(checks);
      if (
        pidViolation &&
        (pidViolation.index === rowIndex || pidViolation.passedIndex === rowIndex)
      ) {
        setDevicePage(Math.floor(pidViolation.index / DEVICES_PER_PAGE) + 1);
        setEditingParamIdx(pidViolation.index);
        reportAlert(setFormError, pidViolation.message, 'Product ID Validation');
        requestAnimationFrame(() => {
          const badEl = document.getElementById(`device-product-id-${pidViolation.index}`);
          badEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          badEl?.focus({ preventScroll: true });
        });
        return;
      }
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

  function createEmptyDeviceRow() {
    return {
      parameter: '',
      productId: '',
      reason: '',
      specification: '',
      tolerancePlus: '',
      toleranceMinus: '',
      instrument: '',
      uom: '',
      sampleCount: 1,
      hasCustomSampleCount: false,
      modalAutoOpened: false,
      samples: [],
      testedQty: '',
      passedQty: '',
      rejectedQty: '',
      result: '',
      remarks: '',
    };
  }

  function syncDeviceSummary(nextRows) {
    if (!isDeviceFir || !canEditInspection) return;
    const totalCount = nextRows.length;
    setSampledQty(totalCount > 0 ? String(totalCount) : '');
    setRejections([]);
    if (totalCount === 0) {
      setAcceptedQty('');
      setRejectedQty('0');
      return;
    }
    const failRows = nextRows.filter((r) => r.result === 'Fail');
    const accCount = Math.max(0, totalCount - failRows.length);
    setAcceptedQty(String(accCount));
    setRejectedQty(String(failRows.length));
  }

  function applyDeviceRowsCount(targetCount, { forceTrim = false } = {}) {
    if (!isDeviceFir || !canEditInspection) return;
    const rawStr = String(targetCount ?? '').trim();
    if (!rawStr) {
      reportAlert(setFormError, 'Enter No. of Devices Inspected (1 to 100).', 'Device Count');
      return;
    }
    const parsed = Math.floor(Number(rawStr));
    if (!Number.isFinite(parsed) || parsed < 1) {
      reportAlert(setFormError, 'Enter at least 1 inspected device.', 'Device Count');
      return;
    }
    if (parsed > MAX_DEVICE_ROWS) {
      setDeviceCountInput(String(MAX_DEVICE_ROWS));
      reportAlert(
        setFormError,
        `Maximum ${MAX_DEVICE_ROWS} devices allowed per inspection report.`,
        'Device Rate Limit'
      );
      return;
    }
    setFormError('');
    const capped = Math.min(MAX_DEVICE_ROWS, parsed);
    const wasEmpty = checks.length === 0;
    setChecks((prev) => {
      let nextRows;
      if (capped > prev.length) {
        nextRows = [
          ...prev,
          ...Array.from({ length: capped - prev.length }, () => createEmptyDeviceRow()),
        ];
      } else if (capped < prev.length) {
        const trailingBlank = prev
          .slice(capped)
          .every(
            (r) =>
              !String(r.productId || r.parameter || '').trim() &&
              !String(r.result || '').trim() &&
              !String(r.reason || '').trim() &&
              !String(r.remarks || '').trim()
          );
        if (!forceTrim && !trailingBlank) {
          return prev;
        }
        nextRows = prev.slice(0, capped);
      } else {
        return prev;
      }
      const maxPage = Math.max(1, Math.ceil(nextRows.length / DEVICES_PER_PAGE));
      setDevicePage((p) => (wasEmpty ? 1 : Math.min(p, maxPage)));
      syncDeviceSummary(nextRows);
      return nextRows;
    });
    if (wasEmpty && capped > 0) {
      requestAnimationFrame(() => {
        document.getElementById('device-product-id-0')?.focus();
      });
    }
  }

  function updateDeviceField(index, field, value) {
    const normalizedValue =
      field === 'productId' ? String(value ?? '').replace(/\s+/g, '').toUpperCase() : value;
    setFormError('');
    setChecks((prev) => {
      const next = prev.map((row, idx) => {
        if (idx !== index) return row;
        if (field === 'productId') {
          return { ...row, productId: normalizedValue, parameter: normalizedValue };
        }
        if (field === 'result') {
          return {
            ...row,
            result: value,
            reason: value === 'Fail' ? row.reason || '' : '',
          };
        }
        return { ...row, [field]: normalizedValue };
      });
      if (field === 'result' || field === 'reason') {
        syncDeviceSummary(next);
      }
      return next;
    });
  }

  function openDeviceBarcodeScanner(mode = 'continuous', explicitIndex = null) {
    if (!isDeviceFir || !canEditInspection || checks.length === 0) return;
    let targetIdx = explicitIndex;
    if (targetIdx === null || targetIdx === undefined || targetIdx < 0 || targetIdx >= checks.length) {
      const firstEmptyIdx = checks.findIndex(
        (r) => !String(r?.productId ?? r?.parameter ?? '').trim()
      );
      targetIdx = firstEmptyIdx !== -1 ? firstEmptyIdx : 0;
    }
    setDevicePage(Math.floor(targetIdx / DEVICES_PER_PAGE) + 1);
    setEditingParamIdx(targetIdx);
    setBarcodeScanTarget({ mode, index: targetIdx });
  }

  function handleBarcodeDetected(rawCode) {
    if (!barcodeScanTarget) return { ok: false, message: 'No active target device row.' };
    const normalized = normalizeScannedProductId(rawCode);
    if (!normalized) return { ok: false, message: 'Empty barcode scanned.' };
    const targetIdx = barcodeScanTarget.index;
    const simulatedRows = checks.map((row, idx) =>
      idx === targetIdx ? { ...row, productId: normalized, parameter: normalized } : row
    );
    const violation = findDeviceProductIdViolation(simulatedRows);
    if (violation && violation.index === targetIdx) {
      return { ok: false, message: violation.message };
    }

    updateDeviceField(targetIdx, 'productId', normalized);
    setDevicePage(Math.floor(targetIdx / DEVICES_PER_PAGE) + 1);

    if (barcodeScanTarget.mode === 'continuous') {
      const nextEmptyIdx = simulatedRows.findIndex(
        (r, i) => i > targetIdx && !String(r?.productId ?? r?.parameter ?? '').trim()
      );
      const wrapEmptyIdx =
        nextEmptyIdx !== -1
          ? nextEmptyIdx
          : simulatedRows.findIndex(
            (r, i) => i !== targetIdx && !String(r?.productId ?? r?.parameter ?? '').trim()
          );
      if (wrapEmptyIdx !== -1) {
        setBarcodeScanTarget({ mode: 'continuous', index: wrapEmptyIdx });
        setDevicePage(Math.floor(wrapEmptyIdx / DEVICES_PER_PAGE) + 1);
        setEditingParamIdx(wrapEmptyIdx);
        return {
          ok: true,
          done: false,
          message: `Device #${String(targetIdx + 1).padStart(2, '0')} -> ${normalized}. Ready for Device #${String(wrapEmptyIdx + 1).padStart(2, '0')}.`,
        };
      }
      requestAnimationFrame(() => {
        document.getElementById(`device-result-${targetIdx}`)?.focus();
      });
      return {
        ok: true,
        done: true,
        message: `Device #${String(targetIdx + 1).padStart(2, '0')} -> ${normalized}. All devices scanned!`,
      };
    }

    requestAnimationFrame(() => {
      document.getElementById(`device-result-${targetIdx}`)?.focus();
    });
    return {
      ok: true,
      done: true,
      message: `Device #${String(targetIdx + 1).padStart(2, '0')} -> ${normalized}`,
    };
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
          const hasPassed = String(row.passedQty ?? '').trim() !== '';
          const prevPassed = Number(row.passedQty || 0);
          if (!hasPassed || prevPassed > tNum) {
            return {
              ...row,
              testedQty: value,
              passedQty: '',
              rejectedQty: '',
            };
          }
          const nextRejected = Math.max(0, tNum - prevPassed);
          return {
            ...row,
            testedQty: value,
            rejectedQty: String(nextRejected),
          };
        }

        if (field === 'result') {
          const tNum = Number(row.testedQty);
          const hasTested = String(row.testedQty ?? '').trim() !== '' && Number.isFinite(tNum) && tNum > 0;
          if (value === 'N/A') {
            return { ...row, result: 'N/A', passedQty: '0', rejectedQty: '0' };
          }
          if (value === 'Pass') {
            const hasPassed = String(row.passedQty ?? '').trim() !== '';
            return {
              ...row,
              result: 'Pass',
              ...(!hasPassed && hasTested ? { passedQty: String(tNum), rejectedQty: '0' } : {}),
            };
          }
          return { ...row, result: value };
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

  function computeVirOverallSummary(nextParts) {
    if (!Array.isArray(nextParts) || nextParts.length === 0) {
      return {
        sampledQty: '',
        acceptedQty: '',
        rejectedQty: '0',
        disposition: '',
        rejections: [],
      };
    }
    let totalRec = 0;
    let totalS = 0;
    let totalA = 0;
    let anyReceived = false;
    let anySampled = false;
    let anyAccepted = false;
    const nextRej = [];
    const disps = [];
    for (const part of nextParts) {
      const rRaw = String(part?.receivedQty ?? '').trim();
      const sRaw = String(part?.sampledQty ?? '').trim();
      const aRaw = String(part?.acceptedQty ?? '').trim();
      const r = rRaw !== '' && Number.isFinite(Number(part.receivedQty)) ? Math.max(0, Number(part.receivedQty)) : 0;
      const s = sRaw !== '' && Number.isFinite(Number(part.sampledQty)) ? Math.max(0, Number(part.sampledQty)) : 0;
      const a = aRaw !== '' && Number.isFinite(Number(part.acceptedQty)) ? Math.max(0, Number(part.acceptedQty)) : 0;
      if (rRaw !== '') anyReceived = true;
      if (sRaw !== '') anySampled = true;
      if (aRaw !== '') anyAccepted = true;
      totalRec += r;
      totalS += s;
      const baseQty = rRaw !== '' ? r : s;
      totalA += Math.min(baseQty, a);
      const partRej = (rRaw !== '' || sRaw !== '') && aRaw !== '' ? Math.max(0, baseQty - a) : 0;
      if (partRej > 0) {
        nextRej.push({
          qty: String(partRej),
          reason: String(part?.rejectionReason || 'Vendor-line Rejection').trim(),
          observedMeasurement: '',
        });
      }
      if (String(part?.disposition || '').trim()) {
        disps.push(part.disposition.trim());
      }
    }
    const totalR = (anyReceived || anySampled) && anyAccepted ? Math.max(0, (anyReceived ? totalRec : totalS) - totalA) : 0;
    let nextDisposition = null;
    if (disps.length === nextParts.length && nextParts.length > 0) {
      if (disps.includes('Rejected / Hold')) nextDisposition = 'Rejected / Hold';
      else if (disps.includes('Accepted with Deviation')) nextDisposition = 'Accepted with Deviation';
      else nextDisposition = 'Accepted';
    } else if (disps.length === 0) {
      nextDisposition = '';
    }
    return {
      sampledQty: anySampled ? String(totalS) : '',
      acceptedQty: anyAccepted ? String(totalA) : '',
      rejectedQty: String(totalR),
      disposition: nextDisposition,
      rejections: nextRej,
    };
  }

  function syncVirOverallSummary(nextParts) {
    if (!isVendorVir || !canEditInspection) return;
    const summary = computeVirOverallSummary(nextParts);
    setSampledQty(summary.sampledQty);
    setAcceptedQty(summary.acceptedQty);
    setRejectedQty(summary.rejectedQty);
    setRejections(summary.rejections);
    if (summary.disposition !== null) {
      setDisposition(summary.disposition);
    }
  }

  function addVirPart() {
    if (!canEditInspection || !isVendorVir) return;
    setFormError('');
    if (virParts.length > 0) {
      const prevIdx = virParts.length - 1;
      const issue = getVirPartGateIssue(virParts[prevIdx], prevIdx, checks, sampleCount, {
        requireDispatch: true,
      });
      if (issue) {
        reportAlert(setFormError, issue.message, 'Complete Previous Part');
        requestAnimationFrame(() => {
          document.getElementById(issue.fieldId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          document.getElementById(issue.fieldId)?.focus?.({ preventScroll: true });
        });
        return;
      }
    }
    const nextIdx = virParts.length;
    const newPart = {
      partKey: `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      partName: '',
      deviceName: '',
      poNumber: '',
      receivedQty: '',
      drawingNumber: '',
      revNumber: '',
      sampledQty: '',
      acceptedQty: '',
      rejectedQty: '0',
      disposition: '',
      rejectionReason: '',
      approvedForDispatch: false,
      dispatchedAt: null,
      returnedToVendor: false,
      returnedToVendorAt: null,
    };
    setVirParts((prev) => {
      const next = [...prev, newPart];
      syncVirOverallSummary(next);
      return next;
    });
    requestAnimationFrame(() => {
      document.getElementById(`vir-part-name-${nextIdx}`)?.focus();
    });
  }

  function updateVirPartField(partKey, field, value) {
    setFormError('');
    setVirParts((prev) => {
      const next = prev.map((part) => {
        if (part.partKey !== partKey) return part;
        const updated = {
          ...part,
          [field]: value,
          approvedForDispatch: false,
          dispatchedAt: null,
          returnedToVendor: false,
          returnedToVendorAt: null,
        };
        if (field === 'receivedQty' || field === 'sampledQty' || field === 'acceptedQty') {
          const rRaw = String(updated.receivedQty ?? '').trim();
          const sRaw = String(updated.sampledQty ?? '').trim();
          const aRaw = String(updated.acceptedQty ?? '').trim();
          const rNum = rRaw !== '' ? Number(updated.receivedQty) : 0;
          const sNum = sRaw !== '' ? Number(updated.sampledQty) : 0;
          const aNum = aRaw !== '' ? Number(updated.acceptedQty) : 0;
          const hasBase = rRaw !== '' ? Number.isFinite(rNum) : sRaw !== '' && Number.isFinite(sNum);
          const baseNum = rRaw !== '' ? rNum : sNum;
          updated.rejectedQty =
            hasBase && aRaw !== '' && Number.isFinite(aNum)
              ? String(Math.max(0, baseNum - aNum))
              : '0';
          if (Number(updated.rejectedQty) === 0) {
            updated.rejectionReason = '';
          }
        }
        return updated;
      });
      syncVirOverallSummary(next);
      return next;
    });
    if (field === 'partName' || field === 'deviceName') {
      setChecks((prev) =>
        prev.map((row) => (row.partKey === partKey ? { ...row, [field]: value } : row))
      );
    }
  }

  function approveVirPartForDispatch(partKey, pIdx) {
    if (!canEditInspection || !isVendorVir) return;
    const targetPart = virParts.find((p) => p.partKey === partKey);
    if (!targetPart) return;
    const issue = getVirPartGateIssue(targetPart, pIdx, checks, sampleCount, {
      requireDispatch: false,
    });
    if (issue) {
      reportAlert(setFormError, issue.message, 'Part Summary & Disposition');
      requestAnimationFrame(() => {
        document.getElementById(issue.fieldId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        document.getElementById(issue.fieldId)?.focus?.({ preventScroll: true });
      });
      return;
    }
    setFormError('');
    const nowIso = new Date().toISOString();
    const nextParts = virParts.map((part) =>
      part.partKey === partKey
        ? {
            ...part,
            approvedForDispatch: true,
            dispatchedAt: nowIso,
            returnedToVendor: false,
            returnedToVendorAt: null,
          }
        : part
    );
    setVirParts(nextParts);
    syncVirOverallSummary(nextParts);
    handleAction('draft', {
      virPartsOverride: nextParts,
      summaryOverride: computeVirOverallSummary(nextParts),
    });
  }

  function returnVirPartToVendor(partKey, pIdx) {
    if (!canEditInspection || !isVendorVir) return;
    const targetPart = virParts.find((p) => p.partKey === partKey);
    if (!targetPart) return;
    const issue = getVirPartGateIssue(targetPart, pIdx, checks, sampleCount, {
      requireDispatch: false,
    });
    if (issue) {
      reportAlert(setFormError, issue.message, 'Part Summary & Disposition');
      requestAnimationFrame(() => {
        document.getElementById(issue.fieldId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        document.getElementById(issue.fieldId)?.focus?.({ preventScroll: true });
      });
      return;
    }
    setFormError('');
    const nowIso = new Date().toISOString();
    const nextParts = virParts.map((part) =>
      part.partKey === partKey
        ? {
            ...part,
            approvedForDispatch: false,
            dispatchedAt: null,
            returnedToVendor: true,
            returnedToVendorAt: nowIso,
          }
        : part
    );
    setVirParts(nextParts);
    syncVirOverallSummary(nextParts);
    handleAction('draft', {
      virPartsOverride: nextParts,
      summaryOverride: computeVirOverallSummary(nextParts),
    });
  }

  function unlockVirPartForEdit(partKey) {
    if (!canEditInspection || !isVendorVir) return;
    setFormError('');
    setVirParts((prev) =>
      prev.map((part) =>
        part.partKey === partKey
          ? {
              ...part,
              approvedForDispatch: false,
              dispatchedAt: null,
              returnedToVendor: false,
              returnedToVendorAt: null,
            }
          : part
      )
    );
  }

  function removeVirPart(partKey) {
    if (!canEditInspection || !isVendorVir) return;
    setFormError('');
    setVirParts((prev) => {
      const next = prev.filter((p) => p.partKey !== partKey);
      syncVirOverallSummary(next);
      return next;
    });
    setChecks((prev) => prev.filter((row) => row.partKey !== partKey));
    setEditingParamIdx(null);
    setSampleModalIdx(null);
  }

  function addParameterForVirPart(part, partIdx) {
    if (!canEditInspection || !isVendorVir || !part) return;
    const cleanPartName = String(part.partName || '').trim();
    const cleanDeviceName = String(part.deviceName || '').trim();
    if (!cleanPartName) {
      reportAlert(
        setFormError,
        `Enter Part Name for Part #${String(partIdx + 1).padStart(2, '0')} before adding parameters.`,
        'Part Details Required'
      );
      requestAnimationFrame(() => {
        document.getElementById(`vir-part-name-${partIdx}`)?.focus();
      });
      return;
    }
    if (!cleanDeviceName) {
      reportAlert(
        setFormError,
        `Enter Device Name for Part #${String(partIdx + 1).padStart(2, '0')} before adding parameters.`,
        'Device Details Required'
      );
      requestAnimationFrame(() => {
        document.getElementById(`vir-device-name-${partIdx}`)?.focus();
      });
      return;
    }

    const incompletePartParamIdx = checks.findIndex(
      (row, idx) =>
        row.partKey === part.partKey &&
        getFirstMissingParamField(row, idx, false, false, false, true) !== null
    );
    if (incompletePartParamIdx !== -1) {
      const missing = getFirstMissingParamField(
        checks[incompletePartParamIdx],
        incompletePartParamIdx,
        false,
        false,
        false,
        true
      );
      if (missing) {
        requestAnimationFrame(() => {
          const el = document.getElementById(missing.id);
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el?.focus({ preventScroll: true });
        });
      }
      return;
    }

    const nextIdx = checks.length;
    setChecks((prev) => [
      ...prev,
      {
        partKey: part.partKey,
        partName: cleanPartName,
        deviceName: cleanDeviceName,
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
        remarks: '',
      },
    ]);
    setEditingParamIdx(nextIdx);
    requestAnimationFrame(() => {
      document.getElementById(`check-param-${nextIdx}`)?.focus();
    });
  }

  function addCheckRow() {
    if (!canEditInspection) return;
    if (isDeviceFir && checks.length === 0) {
      if (!String(deviceCountInput ?? '').trim()) {
        reportAlert(
          setFormError,
          `Enter No. of Devices (1–${MAX_DEVICE_ROWS}) before clicking Add Devices.`,
          'Device Count'
        );
        requestAnimationFrame(() => {
          document.getElementById('device-inspected-count')?.focus();
        });
        return;
      }
      applyDeviceRowsCount(deviceCountInput, { forceTrim: false });
      return;
    }
    if (isDeviceFir && checks.length >= MAX_DEVICE_ROWS) {
      reportAlert(
        setFormError,
        `Maximum ${MAX_DEVICE_ROWS} devices allowed per inspection report.`,
        'Device Rate Limit'
      );
      return;
    }
    if (incompleteRowIdx !== -1) {
      if (isDeviceFir) {
        setDevicePage(Math.floor(incompleteRowIdx / DEVICES_PER_PAGE) + 1);
      }
      const missing = getFirstMissingParamField(
        checks[incompleteRowIdx],
        incompleteRowIdx,
        isMechanical,
        isCheckpointsMode,
        isDeviceFir,
        isVendorVir
      );
      if (missing) {
        requestAnimationFrame(() => {
          const missingEl = document.getElementById(missing.id);
          missingEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          missingEl?.focus({ preventScroll: true });
        });
      }
      return;
    }
    if (isDeviceFir) {
      const pidViolation = findDeviceProductIdViolation(checks);
      if (pidViolation) {
        setDevicePage(Math.floor(pidViolation.index / DEVICES_PER_PAGE) + 1);
        setEditingParamIdx(pidViolation.index);
        reportAlert(setFormError, pidViolation.message, 'Product ID Validation');
        requestAnimationFrame(() => {
          const badEl = document.getElementById(`device-product-id-${pidViolation.index}`);
          badEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          badEl?.focus({ preventScroll: true });
        });
        return;
      }
    }
    const nextIdx = checks.length;
    if (isDeviceFir) {
      setChecks((prev) => {
        const next = [...prev, createEmptyDeviceRow()];
        setDeviceCountInput(String(next.length));
        syncDeviceSummary(next);
        return next;
      });
      setDevicePage(Math.floor(nextIdx / DEVICES_PER_PAGE) + 1);
      setEditingParamIdx(nextIdx);
      requestAnimationFrame(() => {
        document.getElementById(`device-product-id-${nextIdx}`)?.focus();
      });
      return;
    }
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
        result: isCheckpointsMode ? '' : 'Pass',
        remarks: '',
      },
    ]);
    setEditingParamIdx(nextIdx);
    requestAnimationFrame(() => {
      const target = document.getElementById(`check-param-${nextIdx}`);
      target?.focus();
    });
  }

  function removeCheckRow(index) {
    setChecks((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      if (isDeviceFir) {
        setDeviceCountInput(next.length > 0 ? String(next.length) : '');
        syncDeviceSummary(next);
      }
      return next;
    });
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

  function syncSingleRejectionRow(nextRejected) {
    setRejections((prev) => {
      if (nextRejected > 0) {
        if (prev.length === 0) {
          return [{ qty: String(nextRejected), reason: '', observedMeasurement: '' }];
        }
        if (prev.length === 1) {
          return [{ ...prev[0], qty: String(nextRejected) }];
        }
        return prev;
      }
      if (
        prev.length === 1 &&
        !String(prev[0]?.reason || '').trim() &&
        !String(prev[0]?.observedMeasurement || '').trim()
      ) {
        return [];
      }
      return prev;
    });
  }

  function handleSampledQtyChange(rawVal) {
    setSampledQty(rawVal);
    if (hasReceivedLot || !hasAcceptedEntry) return;
    const sampN = Number(rawVal);
    if (!Number.isFinite(sampN) || sampN < 0) return;
    const nextRejected = Math.max(0, sampN - acceptedNum);
    setRejectedQty(String(nextRejected));
    syncSingleRejectionRow(nextRejected);
  }

  function handleAcceptedQtyChange(rawVal) {
    setAcceptedQty(rawVal);
    if (String(rawVal ?? '').trim() === '') {
      setRejectedQty('0');
      syncSingleRejectionRow(0);
      return;
    }
    const accN = Number(rawVal);
    if (!Number.isFinite(accN) || accN < 0) return;
    const baseLot = hasReceivedLot ? rawReceivedLot : sampledNum;
    const nextRejected = Math.max(0, baseLot - accN);
    setRejectedQty(String(nextRejected));
    syncSingleRejectionRow(nextRejected);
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

  async function handleAction(action, options = {}) {
    setFormError('');
    if (!canWork) return;
    if (isInReview && !['complete', 'return'].includes(action)) return;
    if (!isInReview && action === 'return') return;

    const activeVirParts = Array.isArray(options?.virPartsOverride)
      ? options.virPartsOverride
      : virParts;
    const activeSummary = options?.summaryOverride || null;

    const mappedChecks = checks.map((c) => {
      const rowCount = clampSampleCount(c.sampleCount || sampleCount);
      const slicedSamples = Array.from({ length: rowCount }, (_, idx) =>
        String(c.samples?.[idx] ?? '').trim()
      );
      const testedQty = isCheckpointsMode ? Number(c.testedQty || 0) : 0;
      const passedQty = isCheckpointsMode ? Number(c.passedQty || 0) : 0;
      const rejectedQty = isCheckpointsMode ? Number(c.rejectedQty || 0) : 0;
      const cleanProductId = isDeviceFir
        ? String(c.productId || c.parameter || '')
          .replace(/\s+/g, '')
          .toUpperCase()
        : String(c.productId || '').trim();
      const cleanReason = String(c.reason || '').trim();
      const cleanResult =
        isDeviceFir || isCheckpointsMode ? c.result || '' : c.result || 'Pass';
      const matchedVirPart =
        isVendorVir && c.partKey ? activeVirParts.find((p) => p.partKey === c.partKey) : null;
      const cleanPartName = isVendorVir
        ? String(matchedVirPart?.partName ?? c.partName ?? '').trim()
        : '';
      const cleanDeviceName = isVendorVir
        ? String(matchedVirPart?.deviceName ?? c.deviceName ?? '').trim()
        : '';
      return {
        partKey: isVendorVir ? String(c.partKey || '').trim() : '',
        partName: cleanPartName,
        deviceName: cleanDeviceName,
        parameter: isDeviceFir ? cleanProductId : c.parameter.trim(),
        productId: cleanProductId,
        reason: cleanReason,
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
        observed: isDeviceFir
          ? [cleanResult, cleanReason].filter(Boolean).join(' - ')
          : isCheckpointsMode
            ? `${passedQty}/${testedQty} pass (${rejectedQty} rej)`
            : slicedSamples.filter(Boolean).join(', '),
        result: cleanResult,
        remarks: String(c.remarks || '').trim(),
      };
    });
    const cleanChecks =
      isDeviceFir && action === 'draft'
        ? mappedChecks.slice(0, MAX_DEVICE_ROWS)
        : mappedChecks.filter(
          (c) =>
            c.parameter ||
            c.productId ||
            c.reason ||
            c.specification ||
            c.tolerancePlus ||
            c.toleranceMinus ||
            c.instrument ||
            c.uom ||
            c.testedQty > 0 ||
            c.passedQty > 0 ||
            c.rejectedQty > 0 ||
            ((isCheckpointsMode || isDeviceFir) && (Boolean(c.result) || Boolean(c.remarks))) ||
            c.samples.some(Boolean)
        );

    const activeRejectionsSource = activeSummary ? activeSummary.rejections : rejections;
    const cleanRejections = activeRejectionsSource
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

    const effHasSampled = activeSummary ? String(activeSummary.sampledQty || '').trim() !== '' : hasSampledEntry;
    const effSampledNum = activeSummary ? Number(activeSummary.sampledQty || 0) : sampledNum;
    const effHasAccepted = activeSummary ? String(activeSummary.acceptedQty || '').trim() !== '' : hasAcceptedEntry;
    const effAcceptedNum = activeSummary ? Number(activeSummary.acceptedQty || 0) : acceptedNum;
    const effRejectedNum = activeSummary ? Number(activeSummary.rejectedQty || 0) : rejectedNum;
    const effDisposition =
      activeSummary && activeSummary.disposition !== null ? activeSummary.disposition : disposition;
    const payloadAcceptedQty = effHasAccepted && Number.isFinite(effAcceptedNum) ? effAcceptedNum : 0;
    const payloadRejectedQty = effHasAccepted ? effRejectedNum : 0;

    if (isDeviceFir && action === 'draft') {
      const draftPidViolation = findDeviceProductIdViolation(cleanChecks);
      if (draftPidViolation) {
        setDevicePage(Math.floor(draftPidViolation.index / DEVICES_PER_PAGE) + 1);
        reportAlert(setFormError, draftPidViolation.message, 'Product ID Validation');
        requestAnimationFrame(() => {
          document.getElementById(`device-product-id-${draftPidViolation.index}`)?.focus();
        });
        return;
      }
    }

    if (action === 'review' || action === 'complete') {
      const inspectedLabel = isDeviceFir ? 'Inspected Quantity' : 'Sampled Qty';
      const passedLabel = isDeviceFir ? 'Passed Quantity' : 'Accepted Qty';
      if (!hasSampledEntry || !Number.isFinite(sampledNum) || sampledNum <= 0) {
        reportAlert(setFormError, `Enter ${inspectedLabel} manually (> 0).`, 'Inspection Validation');
        return;
      }
      if (hasReceivedLot && sampledNum > rawReceivedLot) {
        reportAlert(
          setFormError,
          `${inspectedLabel} (${sampledNum}) cannot exceed Received Qty (${rawReceivedLot}).`,
          'Inspection Validation'
        );
        return;
      }
      if (!hasAcceptedEntry || !Number.isFinite(acceptedNum) || acceptedNum < 0) {
        reportAlert(setFormError, `Enter ${passedLabel} manually.`, 'Inspection Validation');
        return;
      }
      if (hasReceivedLot && acceptedNum > rawReceivedLot) {
        reportAlert(
          setFormError,
          `${passedLabel} (${acceptedNum}) cannot exceed Received Qty (${rawReceivedLot}).`,
          'Inspection Validation'
        );
        return;
      }
      if (!hasReceivedLot && acceptedNum > sampledNum) {
        reportAlert(
          setFormError,
          `${passedLabel} (${acceptedNum}) cannot exceed ${inspectedLabel} (${sampledNum}).`,
          'Inspection Validation'
        );
        return;
      }
      if (!isDeviceFir && !String(disposition || '').trim()) {
        reportAlert(
          setFormError,
          'Select Disposition manually before submitting.',
          'Inspection Validation'
        );
        return;
      }
      if (!isDeviceFir) {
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
      }
      if (isDeviceFir) {
        if (cleanChecks.length === 0) {
          reportAlert(
            setFormError,
            'Enter No. of Devices Inspected and fill Product ID, Result, and Reason (if Fail).',
            'Inspection Validation'
          );
          requestAnimationFrame(() => {
            document.getElementById('device-inspected-count')?.focus();
          });
          return;
        }
        for (let i = 0; i < cleanChecks.length; i += 1) {
          const dev = cleanChecks[i];
          const rowLabel = `Device #${String(i + 1).padStart(2, '0')}`;
          if (!dev.productId) {
            setDevicePage(Math.floor(i / DEVICES_PER_PAGE) + 1);
            reportAlert(
              setFormError,
              `Enter Product ID for ${rowLabel}.`,
              'Inspection Validation'
            );
            requestAnimationFrame(() => {
              document.getElementById(`device-product-id-${i}`)?.focus();
            });
            return;
          }
          if (!CHECKPOINT_RESULT_OPTIONS.includes(dev.result)) {
            setDevicePage(Math.floor(i / DEVICES_PER_PAGE) + 1);
            reportAlert(
              setFormError,
              `Select Result manually (Pass, Fail, or N/A) for Product ID "${dev.productId}".`,
              'Inspection Validation'
            );
            requestAnimationFrame(() => {
              document.getElementById(`device-result-${i}`)?.focus();
            });
            return;
          }
        }
        const pidViolation = findDeviceProductIdViolation(cleanChecks);
        if (pidViolation) {
          setDevicePage(Math.floor(pidViolation.index / DEVICES_PER_PAGE) + 1);
          reportAlert(setFormError, pidViolation.message, 'Product ID Validation');
          requestAnimationFrame(() => {
            document.getElementById(`device-product-id-${pidViolation.index}`)?.focus();
          });
          return;
        }
        for (let i = 0; i < cleanChecks.length; i += 1) {
          const dev = cleanChecks[i];
          if (dev.result === 'Fail' && !dev.reason) {
            setDevicePage(Math.floor(i / DEVICES_PER_PAGE) + 1);
            reportAlert(
              setFormError,
              `Enter Failure Reason for failed Product ID "${dev.productId}".`,
              'Inspection Validation'
            );
            requestAnimationFrame(() => {
              document.getElementById(`device-reason-${i}`)?.focus();
            });
            return;
          }
        }
      } else if (isCheckpointsMode) {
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
          if (!CHECKPOINT_RESULT_OPTIONS.includes(c.result)) return true;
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
            !CHECKPOINT_RESULT_OPTIONS.includes(invalidCheckpoint.result)
              ? `Select Result manually (Pass, Fail, or N/A) for ${invalidCheckpoint.parameter || 'every check point row'}.`
              : hasReceivedLot && invalidCheckpoint.testedQty > rawReceivedLot
                ? `Tested QTY (${invalidCheckpoint.testedQty}) cannot exceed Received Qty (${rawReceivedLot}) on ${invalidCheckpoint.parameter || 'check point'}.`
                : `Enter Check point name, Tested QTY (> 0), Result, and ensure Passed QTY + Rejected QTY = Tested QTY for ${invalidCheckpoint.parameter || 'every row'}.`,
            'Inspection Validation'
          );
          return;
        }
      } else {
        if (isVendorVir) {
          if (virParts.length === 0) {
            reportAlert(
              setFormError,
              'Click Add Part to enter Part Name, Device Name, and add parameters before submitting VIR.',
              'Inspection Validation'
            );
            return;
          }
          for (let p = 0; p < virParts.length; p += 1) {
            const partIssue = getVirPartGateIssue(virParts[p], p, cleanChecks, sampleCount, {
              requireDispatch: true,
            });
            if (partIssue) {
              reportAlert(setFormError, partIssue.message, 'Partwise Summary Validation');
              requestAnimationFrame(() => {
                document.getElementById(partIssue.fieldId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                document.getElementById(partIssue.fieldId)?.focus?.({ preventScroll: true });
              });
              return;
            }
          }
        }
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
    const cleanProdOrderNumber = String(productionOrderNumber || '').trim();
    const cleanWorkOrderNumber = String(workOrderNumber || '').trim();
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
    const normalizedGrn = normalizeGrnNumber(cleanGrnNumber);
    if (
      action !== 'draft' &&
      action !== 'return' &&
      normalizedGrn &&
      !isValidGrnNumber(normalizedGrn)
    ) {
      reportAlert(
        setFormError,
        'GRN Number must match format GRN- followed by 1 to 10 digits (e.g. GRN-000472).',
        'Invalid GRN Number'
      );
      requestAnimationFrame(() => {
        document.getElementById('iir-approver-grn')?.focus();
      });
      return;
    }
    if (action === 'complete' && isDeviceFir && !cleanProdOrderNumber) {
      reportAlert(
        setFormError,
        'Enter Production Order / Work Order No before approving this FIR (mandatory).',
        'Production Order Required'
      );
      requestAnimationFrame(() => {
        document.getElementById('iir-approver-prod-order')?.focus();
      });
      return;
    }
    if (action === 'complete' && isSubAssemblyIir && !cleanWorkOrderNumber) {
      reportAlert(
        setFormError,
        'Enter Production Order / Work Order No before approving this Work Order inspection.',
        'Work Order Required'
      );
      requestAnimationFrame(() => {
        document.getElementById('iir-approver-work-order')?.focus();
      });
      return;
    }

    if (action === 'complete' || action === 'return' || action === 'review') {
      const confirmCfg =
        action === 'return'
          ? {
              title: `Return ${reportDocCode} to Inspector`,
              message: `Return this ${reportDocCode} to the Inspector for corrections?`,
              confirmLabel: 'Return to Inspector',
              tone: 'warn',
            }
          : action === 'review'
            ? {
                title: isVendorVir ? 'Submit VIR for Review' : `Send ${reportDocCode} to Review`,
                message: `Submit this ${reportDocCode} for QC Manager review and approval?`,
                confirmLabel: isVendorVir ? 'Submit VIR' : 'Send to Review',
                tone: 'primary',
              }
            : {
                title: `Approve & Complete ${reportDocCode}`,
                message: `Approve and complete this ${reportDocCode}?`,
                confirmLabel: `Approve ${reportDocCode}`,
                tone: 'primary',
              };
      const confirmed = await confirmAction(confirmCfg);
      if (!confirmed) return;
    }

    setBusyAction(action);
    if (action === 'draft') {
      preserveLocalStateRef.current = task._id;
    }
    try {
      const saveRes = await onSaveIir(task._id, {
        action,
        inspectionDate,
        sampleCount,
        sampledQty: effHasSampled && Number.isFinite(effSampledNum) ? effSampledNum : 0,
        acceptedQty: payloadAcceptedQty,
        rejectedQty: payloadRejectedQty,
        disposition: isDeviceFir ? 'Accepted' : effDisposition,
        grnNumber: cleanGrnNumber,
        ...(isSubAssemblyIir ? { workOrderNumber: String(workOrderNumber || '').trim() } : {}),
        ...(isDeviceFir ? { productionOrderNumber: String(productionOrderNumber || '').trim() } : {}),
        ncrNumber: isNcrEligible ? ncrNumber.trim() : '',
        rejections: isDeviceFir ? [] : cleanRejections,
        virParts: isVendorVir
          ? activeVirParts.map((p) => {
            const pRec = String(p.receivedQty ?? '').trim() !== '' ? Math.max(0, Number(p.receivedQty || 0)) : 0;
            const pS = String(p.sampledQty ?? '').trim() !== '' ? Math.max(0, Number(p.sampledQty || 0)) : 0;
            const pA = String(p.acceptedQty ?? '').trim() !== '' ? Math.max(0, Number(p.acceptedQty || 0)) : 0;
            return {
              partKey: p.partKey,
              partName: String(p.partName || '').trim(),
              deviceName: String(p.deviceName || '').trim(),
              poNumber: String(p.poNumber || '').trim(),
              receivedQty: pRec,
              drawingNumber: String(p.drawingNumber || '').trim(),
              revNumber: String(p.revNumber || '').trim(),
              sampledQty: pS,
              acceptedQty: pA,
              rejectedQty: pRec > 0 ? Math.max(0, pRec - pA) : Math.max(0, pS - pA),
              disposition: String(p.disposition || '').trim(),
              rejectionReason: String(p.rejectionReason || '').trim(),
              approvedForDispatch: Boolean(p.approvedForDispatch),
              dispatchedAt: p.approvedForDispatch ? p.dispatchedAt || new Date().toISOString() : null,
              returnedToVendor: Boolean(p.returnedToVendor && !p.approvedForDispatch),
              returnedToVendorAt:
                p.returnedToVendor && !p.approvedForDispatch
                  ? p.returnedToVendorAt || new Date().toISOString()
                  : null,
              dispatchApproved: Boolean(p.approvedForDispatch && p.dispatchApproved),
              dispatchUpdatedAt:
                p.approvedForDispatch && p.dispatchApproved ? p.dispatchUpdatedAt || null : null,
              dispatchUpdatedBy:
                p.approvedForDispatch && p.dispatchApproved ? p.dispatchUpdatedBy || '' : '',
              dispatchUpdatedByName:
                p.approvedForDispatch && p.dispatchApproved ? p.dispatchUpdatedByName || '' : '',
              dispatchNotes: p.approvedForDispatch ? String(p.dispatchNotes || '').trim() : '',
            };
          })
          : [],
        checks: cleanChecks,
        remarks: remarks.trim(),
        managerReviewNotes: managerReviewNotes.trim(),
      });
      if (action === 'draft' && saveRes?.data?._id) {
        loadedTaskVersionRef.current = getTaskVersionKey(saveRes.data);
      }
      clearDraft(buildDraftKey('iir', task._id));
      setLocalDraftSavedAt(0);
    } catch (err) {
      preserveLocalStateRef.current = '';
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
          {canEditInspection && (localDraftSavedAt > 0 || !isOnline) && (
            <span
              className={`kb-status-pill ${!isOnline ? 'kb-count-review' : 'kb-count-complete'}`}
              title="Your inspection entries are automatically saved locally so no data is lost on reload or disconnect."
            >
              <span>
                {!isOnline
                  ? 'Offline · Draft saved locally'
                  : `Draft auto-saved ${new Date(localDraftSavedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`}
              </span>
            </span>
          )}
          {(accepted || isInReview || isCompleted || configuredChecks.length > 0) && (
            <button
              id="iir-download-pdf-btn"
              type="button"
              className="btn btn-ghost tm-btn-icon iir-pdf-btn"
              title={`Download ${reportDocCode} Report in PDF format`}
              onClick={() =>
                downloadIirPdfReport(task, {
                  inspectionDate,
                  sampledQty: hasSampledEntry ? sampledNum : 0,
                  acceptedQty: hasAcceptedEntry ? acceptedNum : 0,
                  rejectedQty: hasAcceptedEntry ? rejectedNum : 0,
                  disposition: isDeviceFir ? 'Accepted' : disposition,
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
            className={`kb-status-pill ${task.status === 'Complete'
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
        <div
          className="iir-shortcuts-panel"
          role="region"
          aria-label={`${reportDocCode} Keyboard Shortcuts`}
        >
          <div className="iir-shortcuts-head">
            <strong>{reportDocCode} Keyboard Shortcuts</strong>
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
              <span>Send to Review / Complete {reportDocCode}</span>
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
            {canEditMasterData && !editingMasterData && (
              <button
                id="iir-edit-master-btn"
                type="button"
                className="btn btn-ghost tm-btn-icon"
                style={{ height: '36px', alignSelf: 'center' }}
                onClick={() => {
                  setMasterDataError('');
                  setEditingMasterData(true);
                }}
              >
                <Pencil size={13} strokeWidth={1.85} aria-hidden="true" />
                <span>Edit Master Data</span>
              </button>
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
                      {isDeviceFir ? 'FIR Approved' : 'Accepted Lot IIR Approved'} &amp; Completed by{' '}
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
                        <strong>Approver Review Required:</strong>{' '}
                        {isDeviceFir ? 'FIR' : 'Accepted-quantity IIR'} completed by{' '}
                        <strong>
                          {task.iirReport?.inspectorCompletedByName ||
                            task.iirReport?.submittedForReviewByName ||
                            task.assignedTo}
                        </strong>
                        {isNcrEligible && ncrNumber ? ` with NCR ${ncrNumber}` : ''}. Review, download PDF, or approve &amp; complete.
                      </>
                    ) : (
                      <>
                        <strong>Completed &amp; Awaiting Approver Review:</strong> {reportDocCode} for{' '}
                        {isDeviceFir ? 'Passed Quantity' : 'Accepted Qty'} (
                        {hasAcceptedEntry ? acceptedNum : 0}) has been completed and assigned to{' '}
                        <strong>{approverDisplayLabel}</strong> for approval
                        {isNcrEligible && ncrNumber ? ` alongside NCR ${ncrNumber}` : ''}.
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
          {isNcrEligible && (ncrNumber || rejectedNum > 0) && (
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

        {editingMasterData && (
          <section className="iir-band" aria-label="Edit Master Data">
            <form
              className="ncr-edit-details-card"
              noValidate
              style={{ padding: '16px 18px' }}
              onSubmit={handleSaveMasterData}
            >
              <div className="ncr-capa-head" style={{ marginBottom: 10 }}>
                <div className="iir-manager-review-head">
                  <Pencil size={15} strokeWidth={1.85} aria-hidden="true" />
                  <h3>Edit {reportDocCode} Master Data</h3>
                </div>
                <span className="panel-subtitle" style={{ margin: 0, fontSize: '0.8rem' }}>
                  Parameters &amp; specifications can only be edited after clicking Return to Inspector.
                </span>
              </div>

              {masterDataError && (
                <div className="auth-error" role="alert" style={{ marginBottom: 10 }}>
                  {masterDataError}
                </div>
              )}

              <div
                className="ncr-edit-details-grid"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 12,
                  marginBottom: 12,
                }}
              >
                {!isDeviceFir && (
                  <div className="iir-cell-field">
                    <label htmlFor="master-vendor-name">Vendor Name</label>
                    <input
                      id="master-vendor-name"
                      type="text"
                      autoComplete="off"
                      disabled={savingMasterData}
                      value={masterDataDraft.vendorName}
                      onChange={(e) =>
                        setMasterDataDraft((prev) => ({ ...prev, vendorName: e.target.value }))
                      }
                      placeholder="Vendor Name"
                    />
                  </div>
                )}

                <div className="iir-cell-field">
                  <label htmlFor="master-part-name">
                    {isDeviceFir ? 'Device Model / Part Name' : 'Part Name'}
                  </label>
                  <input
                    id="master-part-name"
                    type="text"
                    autoComplete="off"
                    disabled={savingMasterData}
                    value={masterDataDraft.partName}
                    onChange={(e) =>
                      setMasterDataDraft((prev) => ({ ...prev, partName: e.target.value }))
                    }
                    placeholder={isDeviceFir ? 'Device Model' : 'Part Name'}
                  />
                </div>

                <div className="iir-cell-field">
                  <label htmlFor="master-part-number">
                    {isDeviceFir ? 'Serial / Part Number' : 'Part Number'}
                  </label>
                  <input
                    id="master-part-number"
                    type="text"
                    autoComplete="off"
                    disabled={savingMasterData || (!isDeviceFir && Boolean(masterDataDraft.partNumber))}
                    title={
                      !isDeviceFir && masterDataDraft.partNumber
                        ? 'Part No is locked once mapped to a Part Name'
                        : undefined
                    }
                    value={masterDataDraft.partNumber}
                    onChange={(e) =>
                      setMasterDataDraft((prev) => ({ ...prev, partNumber: e.target.value }))
                    }
                    placeholder={isDeviceFir ? 'Serial / Part No' : 'Part Number'}
                  />
                </div>

                {isDeviceFir ? (
                  <>
                    <div className="iir-cell-field">
                      <label htmlFor="master-prod-order">Production Order / Work Order No</label>
                      <input
                        id="master-prod-order"
                        type="text"
                        autoComplete="off"
                        disabled={savingMasterData}
                        value={masterDataDraft.productionOrderNumber}
                        onChange={(e) =>
                          setMasterDataDraft((prev) => ({
                            ...prev,
                            productionOrderNumber: e.target.value,
                          }))
                        }
                        placeholder="PO / WO Number"
                      />
                    </div>
                    <div className="iir-cell-field">
                      <label htmlFor="master-device-category">Device Category</label>
                      <CustomSelect
                        id="master-device-category"
                        disabled={savingMasterData}
                        value={masterDataDraft.deviceCategory}
                        options={[
                          { value: 'New', label: 'New' },
                          { value: 'Refurbished', label: 'Refurbished' },
                        ]}
                        onChange={(val) =>
                          setMasterDataDraft((prev) => ({ ...prev, deviceCategory: val }))
                        }
                      />
                    </div>
                  </>
                ) : isSubAssemblyIir ? (
                  <div className="iir-cell-field">
                    <label htmlFor="master-work-order">Production Order / Work Order No</label>
                    <input
                      id="master-work-order"
                      type="text"
                      autoComplete="off"
                      disabled={savingMasterData}
                      value={masterDataDraft.workOrderNumber}
                      onChange={(e) =>
                        setMasterDataDraft((prev) => ({ ...prev, workOrderNumber: e.target.value }))
                      }
                      placeholder="Work Order No"
                    />
                  </div>
                ) : (
                  <div className="iir-cell-field">
                    <label htmlFor="master-grn-number">GRN No</label>
                    <input
                      id="master-grn-number"
                      type="text"
                      autoComplete="off"
                      disabled={savingMasterData}
                      value={masterDataDraft.grnNumber}
                      onChange={(e) =>
                        setMasterDataDraft((prev) => ({ ...prev, grnNumber: e.target.value }))
                      }
                      placeholder="GRN Number"
                    />
                  </div>
                )}

                {isVendorVir && (
                  <div className="iir-cell-field">
                    <label htmlFor="master-line-contact">Contact Person</label>
                    <input
                      id="master-line-contact"
                      type="text"
                      autoComplete="off"
                      disabled={savingMasterData}
                      value={masterDataDraft.lineContact}
                      onChange={(e) =>
                        setMasterDataDraft((prev) => ({ ...prev, lineContact: e.target.value }))
                      }
                      placeholder="Contact Person"
                    />
                  </div>
                )}

                {(task?.subCategory === 'Mechanical components Inward' ||
                  masterDataDraft.drawingNumber ||
                  masterDataDraft.revNumber) && (
                  <>
                    <div className="iir-cell-field">
                      <label htmlFor="master-drawing-number">Drawing Number (Optional)</label>
                      <input
                        id="master-drawing-number"
                        type="text"
                        autoComplete="off"
                        disabled={savingMasterData}
                        value={masterDataDraft.drawingNumber}
                        onChange={(e) =>
                          setMasterDataDraft((prev) => ({
                            ...prev,
                            drawingNumber: e.target.value,
                          }))
                        }
                        placeholder="e.g. DWG-2026-101"
                      />
                    </div>
                    <div className="iir-cell-field">
                      <label htmlFor="master-rev-number">Rev Number (Optional)</label>
                      <input
                        id="master-rev-number"
                        type="text"
                        autoComplete="off"
                        disabled={savingMasterData}
                        value={masterDataDraft.revNumber}
                        onChange={(e) =>
                          setMasterDataDraft((prev) => ({ ...prev, revNumber: e.target.value }))
                        }
                        placeholder="e.g. Rev-02"
                      />
                    </div>
                  </>
                )}

                {(task?.subCategory === 'Electrical & Electronics components Inward' ||
                  masterDataDraft.mpnNumber) && (
                  <div className="iir-cell-field">
                    <label htmlFor="master-mpn-number">MPN Number (Optional)</label>
                    <input
                      id="master-mpn-number"
                      type="text"
                      autoComplete="off"
                      disabled={savingMasterData}
                      value={masterDataDraft.mpnNumber}
                      onChange={(e) =>
                        setMasterDataDraft((prev) => ({ ...prev, mpnNumber: e.target.value }))
                      }
                      placeholder="e.g. MPN-88412-X"
                    />
                  </div>
                )}

                <div className="iir-cell-field">
                  <label htmlFor="master-received-qty">QTY</label>
                  <input
                    id="master-received-qty"
                    type="number"
                    min="0"
                    disabled={savingMasterData}
                    value={masterDataDraft.receivedQty}
                    onChange={(e) =>
                      setMasterDataDraft((prev) => ({ ...prev, receivedQty: e.target.value }))
                    }
                    placeholder="Quantity"
                  />
                </div>
              </div>

              <div className="ncr-review-bar" style={{ justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={savingMasterData}
                  onClick={() => {
                    setEditingMasterData(false);
                    setMasterDataError('');
                  }}
                >
                  Cancel
                </button>
                <button
                  id="iir-save-master-btn"
                  type="submit"
                  className="btn btn-primary tm-btn-icon"
                  disabled={savingMasterData}
                >
                  <Save size={14} strokeWidth={1.85} aria-hidden="true" />
                  <span>{savingMasterData ? 'Saving...' : 'Save Master Data'}</span>
                </button>
              </div>
            </form>
          </section>
        )}

        {/* Band 1: Devices Inspected (FIR) / Check Points / Parameters */}
        <section
          className="iir-band"
          aria-label={
            isDeviceFir
              ? 'Devices Inspected'
              : isCheckpointsMode
                ? 'Check Points'
                : 'Parameters'
          }
        >
          <div className="iir-band-head">
            <div className="iir-band-title">
              <h2>
                {isDeviceFir
                  ? 'Devices Inspected'
                  : isVendorVir
                    ? 'Parts & Parameters'
                    : isCheckpointsMode
                      ? 'Check Points'
                      : 'Parameters'}
              </h2>
              <span className="iir-count-tag">
                {isVendorVir ? virParts.length : checks.length}
              </span>
            </div>

            <div className="iir-param-toolbar">
              {isDeviceFir && canEditInspection && (
                <div className="iir-device-count-bar">
                  <label htmlFor="device-inspected-count">
                    No. of Devices (Max {MAX_DEVICE_ROWS}) *
                  </label>
                  <input
                    id="device-inspected-count"
                    type="number"
                    min="1"
                    max={MAX_DEVICE_ROWS}
                    autoComplete="off"
                    disabled={isDeviceCountLocked}
                    title={
                      isDeviceCountLocked
                        ? 'No. of Devices is locked after adding devices.'
                        : `Enter No. of Devices (1–${MAX_DEVICE_ROWS}) and click Add Devices`
                    }
                    placeholder={`1-${MAX_DEVICE_ROWS}`}
                    value={deviceCountInput}
                    onChange={(e) => {
                      if (isDeviceCountLocked) return;
                      setDeviceCountInput(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (!isDeviceCountLocked) {
                          addCheckRow();
                        }
                      }
                    }}
                  />
                </div>
              )}
              {canEditInspection && isVendorVir ? (() => {
                const lastPartIssue =
                  virParts.length > 0
                    ? getVirPartGateIssue(
                        virParts[virParts.length - 1],
                        virParts.length - 1,
                        checks,
                        sampleCount,
                        { requireDispatch: true }
                      )
                    : null;
                return (
                  <button
                    id="vir-add-part-btn"
                    type="button"
                    className="btn btn-primary tm-btn-icon"
                    disabled={Boolean(lastPartIssue)}
                    title={
                      lastPartIssue
                        ? lastPartIssue.message
                        : 'Add Part with Part Name & Device Name'
                    }
                    onClick={addVirPart}
                  >
                    <Plus size={15} strokeWidth={2} aria-hidden="true" />
                    <span>Add Part</span>
                  </button>
                );
              })() : (
                canEditInspection && (
                  <button
                    id="iir-add-param-btn"
                    type="button"
                    className="btn btn-primary tm-btn-icon"
                    disabled={
                      isDeviceFir
                        ? checks.length >= MAX_DEVICE_ROWS ||
                        (checks.length > 0 && (!canAddNextParam || Boolean(devicePidViolation)))
                        : !canAddNextParam
                    }
                    title={
                      isDeviceFir
                        ? checks.length >= MAX_DEVICE_ROWS
                          ? `Maximum ${MAX_DEVICE_ROWS} devices limit reached`
                          : checks.length === 0
                            ? `Enter No. of Devices and click Add Devices`
                            : devicePidViolation
                              ? devicePidViolation.message
                              : canAddNextParam
                                ? 'Add another device entry (Alt+A)'
                                : `Complete row ${String(incompleteRowIdx + 1).padStart(2, '0')} details first`
                        : canAddNextParam
                          ? `${isCheckpointsMode ? 'Add Check Point' : 'Add Parameter'} (Alt+A)`
                          : `Complete row ${String(incompleteRowIdx + 1).padStart(2, '0')} details first`
                    }
                    onClick={addCheckRow}
                  >
                    <Plus size={15} strokeWidth={2} aria-hidden="true" />
                    <span>
                      {isDeviceFir
                        ? 'Add Devices'
                        : isCheckpointsMode
                          ? 'Add Check Point'
                          : 'Add Parameter'}
                    </span>
                  </button>
                )
              )}
              {isDeviceFir && canEditInspection && checks.length > 0 && (
                <button
                  id="iir-barcode-scan-btn"
                  type="button"
                  className="btn btn-ghost tm-btn-icon"
                  title="Open Barcode Reader to scan Product IDs into Devices Inspected"
                  onClick={() => openDeviceBarcodeScanner('continuous')}
                >
                  <ScanBarcode size={15} strokeWidth={1.85} aria-hidden="true" />
                  <span>Barcode Reader</span>
                </button>
              )}
            </div>
          </div>

          {isVendorVir && virParts.length === 0 ? (
            <div className="iir-empty-rule">
              {canEditInspection
                ? 'No parts added. Select Add Part above to enter Part Name, Device Name, and add parameters.'
                : 'No parts or parameters recorded.'}
            </div>
          ) : !isVendorVir && checks.length === 0 ? (
            <div className="iir-empty-rule">
              {canEditInspection
                ? isDeviceFir
                  ? 'Enter No. of Devices above and click Add Devices to record unit Product IDs.'
                  : isCheckpointsMode
                    ? 'No check points added. Select Add Check Point to begin.'
                    : 'No inspection parameters added. Select Add Parameter to begin.'
                : isDeviceFir
                  ? 'No inspected devices recorded.'
                  : isCheckpointsMode
                    ? 'No check points recorded.'
                    : 'No inspection parameters recorded.'}
            </div>
          ) : isDeviceFir ? (
            (() => {
              const deviceTotalPages = Math.max(1, Math.ceil(checks.length / DEVICES_PER_PAGE));
              const safeDevicePage = Math.min(Math.max(1, devicePage), deviceTotalPages);
              const deviceStartIdx = (safeDevicePage - 1) * DEVICES_PER_PAGE;
              const deviceEndIdx = Math.min(checks.length, deviceStartIdx + DEVICES_PER_PAGE);
              const visibleDeviceEntries = checks
                .slice(deviceStartIdx, deviceEndIdx)
                .map((row, localIdx) => ({ row, idx: deviceStartIdx + localIdx }));

              const devicePidErrors = getDeviceProductIdErrors(checks);

              return (
                <>
                  <div
                    className={`iir-param-table is-device-fir ${canEditInspection ? '' : 'is-readonly'
                      }`.trim()}
                  >
                    <div className="iir-param-table-head" aria-hidden="true">
                      <span>#</span>
                      <span>Product ID *</span>
                      <span>Result *</span>
                      <span>Reason (if Fail)</span>
                      <span>Remarks</span>
                      {canEditInspection && <span />}
                    </div>

                    {visibleDeviceEntries.map(({ row, idx }) => {
                      const isRowComplete =
                        getFirstMissingParamField(row, idx, false, false, true) === null;
                      const isFail = row.result === 'Fail';
                      const rowPidError = devicePidErrors.get(idx) || '';
                      const isRowEditing =
                        canEditInspection &&
                        (editingParamIdx === idx || !isRowComplete || Boolean(rowPidError));
                      return (
                        <div
                          key={idx}
                          className={`iir-param-row-wrap ${isRowEditing ? 'is-editing' : ''}`}
                        >
                          <div className="iir-param-table-row">
                            <span className="iir-row-num">{String(idx + 1).padStart(2, '0')}</span>

                            <div className="iir-cell-field">
                              <label htmlFor={`device-product-id-${idx}`} className="iir-mobile-label">
                                Product ID *
                              </label>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <input
                                  id={`device-product-id-${idx}`}
                                  type="text"
                                  autoComplete="off"
                                  disabled={!isRowEditing}
                                  aria-invalid={rowPidError ? 'true' : undefined}
                                  style={{
                                    flex: 1,
                                    minWidth: 0,
                                    textTransform: 'uppercase',
                                    ...(rowPidError
                                      ? { borderColor: '#dc2626', backgroundColor: '#fef2f2' }
                                      : {}),
                                  }}
                                  placeholder={isRowEditing ? 'e.g. QF-SN-001' : '—'}
                                  value={row.productId ?? row.parameter ?? ''}
                                  onChange={(e) =>
                                    updateDeviceField(idx, 'productId', e.target.value)
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === ' ') {
                                      e.preventDefault();
                                      return;
                                    }
                                    handleEnterAdvance(e);
                                  }}
                                />
                                {canEditInspection && (
                                  <button
                                    id={`device-scan-pid-${idx}`}
                                    type="button"
                                    className="btn btn-ghost"
                                    disabled={!isRowEditing}
                                    title={`Scan barcode / QR into Device #${String(idx + 1).padStart(2, '0')}`}
                                    aria-label={`Scan barcode for Device #${String(idx + 1).padStart(2, '0')}`}
                                    style={{
                                      height: 36,
                                      width: 36,
                                      minWidth: 36,
                                      padding: 0,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      flexShrink: 0,
                                    }}
                                    onClick={() => openDeviceBarcodeScanner('row', idx)}
                                  >
                                    <ScanBarcode size={15} strokeWidth={1.85} aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                              {rowPidError && (
                                <div
                                  role="alert"
                                  style={{
                                    fontSize: '0.72rem',
                                    color: '#dc2626',
                                    marginTop: 4,
                                    lineHeight: 1.25,
                                  }}
                                >
                                  {rowPidError}
                                </div>
                              )}
                            </div>

                            <div className="iir-cell-field">
                              <label htmlFor={`device-result-${idx}`} className="iir-mobile-label">
                                Result *
                              </label>
                              <CustomSelect
                                id={`device-result-${idx}`}
                                ariaLabel={`Result for device ${idx + 1}`}
                                disabled={!isRowEditing}
                                value={row.result || ''}
                                placeholder="Select result"
                                options={CHECKPOINT_RESULT_OPTIONS}
                                advanceOnEnter
                                onChange={(val) => {
                                  updateDeviceField(idx, 'result', val);
                                  if (val === 'Fail') {
                                    requestAnimationFrame(() => {
                                      document
                                        .getElementById(`device-reason-${idx}`)
                                        ?.focus({ preventScroll: true });
                                    });
                                  }
                                }}
                              />
                            </div>

                            <div className="iir-cell-field">
                              <label htmlFor={`device-reason-${idx}`} className="iir-mobile-label">
                                Reason (if Fail)
                              </label>
                              {isFail ? (
                                <CustomSelect
                                  id={`device-reason-${idx}`}
                                  ariaLabel={`Failure reason for device ${idx + 1}`}
                                  disabled={!isRowEditing}
                                  value={row.reason || ''}
                                  placeholder="Select or type fail reason"
                                  options={PREDEFINED_DEVICE_FAIL_REASONS}
                                  allowCustom
                                  inlineSearch
                                  advanceOnEnter
                                  onChange={(val) =>
                                    updateDeviceField(idx, 'reason', val)
                                  }
                                />
                              ) : (
                                <input
                                  id={`device-reason-${idx}`}
                                  type="text"
                                  autoComplete="off"
                                  disabled
                                  placeholder="Only required if Fail"
                                  value=""
                                />
                              )}
                            </div>

                            <div className="iir-cell-field">
                              <label htmlFor={`device-remarks-${idx}`} className="iir-mobile-label">
                                Remarks
                              </label>
                              <input
                                id={`device-remarks-${idx}`}
                                type="text"
                                autoComplete="off"
                                data-optional="true"
                                disabled={!isRowEditing}
                                placeholder={isRowEditing ? 'Notes / remarks (optional)' : '—'}
                                value={row.remarks ?? ''}
                                onChange={(e) =>
                                  updateDeviceField(idx, 'remarks', e.target.value)
                                }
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
                                    title="Save device row"
                                    onClick={() => finishEditingParam(idx)}
                                  >
                                    <Check size={13} strokeWidth={2.2} aria-hidden="true" />
                                    <span>Done</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="iir-param-edit-btn"
                                    title={`Edit device ${idx + 1}`}
                                    onClick={() => startEditingParam(idx)}
                                  >
                                    <Pencil size={13} strokeWidth={1.85} aria-hidden="true" />
                                    <span>Edit</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="iir-row-remove"
                                  aria-label={`Remove device ${idx + 1}`}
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

                  {deviceTotalPages > 1 && (
                    <div className="iir-device-pagination" aria-label="Devices pagination">
                      <span className="iir-device-page-meta">
                        Showing {deviceStartIdx + 1}–{deviceEndIdx} of {checks.length} devices · Page{' '}
                        {safeDevicePage} of {deviceTotalPages}
                      </span>
                      <div className="iir-device-page-controls">
                        <button
                          type="button"
                          className="iir-page-btn"
                          disabled={safeDevicePage <= 1}
                          onClick={() => setDevicePage(Math.max(1, safeDevicePage - 1))}
                        >
                          Prev
                        </button>
                        {Array.from({ length: deviceTotalPages }, (_, pIdx) => pIdx + 1).map((pageNum) => (
                          <button
                            key={pageNum}
                            type="button"
                            className={`iir-page-btn ${safeDevicePage === pageNum ? 'is-active' : ''}`}
                            onClick={() => setDevicePage(pageNum)}
                          >
                            {pageNum}
                          </button>
                        ))}
                        <button
                          type="button"
                          className="iir-page-btn"
                          disabled={safeDevicePage >= deviceTotalPages}
                          onClick={() => setDevicePage(Math.min(deviceTotalPages, safeDevicePage + 1))}
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}

                  {canEditInspection && incompleteRowIdx !== -1 && (
                    <p className="iir-param-helper-note">
                      Complete{' '}
                      {getFirstMissingParamField(
                        checks[incompleteRowIdx],
                        incompleteRowIdx,
                        false,
                        false,
                        true
                      )?.label || 'required details'}{' '}
                      on device row {String(incompleteRowIdx + 1).padStart(2, '0')} before adding another device.
                    </p>
                  )}
                </>
              );
            })()
          ) : isCheckpointsMode ? (
            <>
              <div
                className={`iir-param-table is-checkpoints ${canEditInspection ? '' : 'is-readonly'
                  }`.trim()}
              >
                <div className="iir-param-table-head" aria-hidden="true">
                  <span>#</span>
                  <span>Check points *</span>
                  <span className="iir-head-center">Tested QTY *</span>
                  <span>Result *</span>
                  <span className="iir-head-center">Passed QTY *</span>
                  <span className="iir-head-center">Rejected QTY</span>
                  <span>Remarks</span>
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
                            value={row.result || ''}
                            placeholder="Select result"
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
                            onKeyDown={handleEnterAdvance}
                          />
                        </div>

                        <div className="iir-cell-field">
                          <label htmlFor={`check-remarks-${idx}`} className="iir-mobile-label">
                            Remarks
                          </label>
                          <input
                            id={`check-remarks-${idx}`}
                            type="text"
                            autoComplete="off"
                            data-optional="true"
                            disabled={!isRowEditing}
                            placeholder={isRowEditing ? 'Notes / remarks (optional)' : '—'}
                            value={row.remarks ?? ''}
                            onChange={(e) => updateCheckpointField(idx, 'remarks', e.target.value)}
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
          ) : isVendorVir ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {virParts.map((part, pIdx) => {
                const partRowEntries = checks
                  .map((row, idx) => ({ row, idx }))
                  .filter(({ row }) => row.partKey === part.partKey);
                const partIncompleteIdx = partRowEntries.findIndex(
                  ({ row, idx }) => getFirstMissingParamField(row, idx, false, false, false, true) !== null
                );
                return (
                  <div
                    key={part.partKey}
                    style={{
                      border: '1px solid #dbe2ea',
                      borderRadius: 10,
                      padding: 14,
                      background: '#f8fafc',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 12,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'flex-end',
                        gap: 12,
                      }}
                    >
                      <span className="tm-cat-pill tm-cat-vendor" style={{ alignSelf: 'center' }}>
                        Part #{String(pIdx + 1).padStart(2, '0')}
                      </span>

                      <div className="iir-cell-field" style={{ flex: '1 1 200px' }}>
                        <label htmlFor={`vir-part-name-${pIdx}`}>Part Name *</label>
                        <CustomSelect
                          id={`vir-part-name-${pIdx}`}
                          ariaLabel={`Part Name for Part ${pIdx + 1}`}
                          disabled={!canEditInspection}
                          value={part.partName || ''}
                          placeholder="Select part name"
                          options={virPartNameSuggestions}
                          inlineSearch
                          searchable
                          advanceOnEnter
                          onChange={(val) =>
                            updateVirPartField(part.partKey, 'partName', val)
                          }
                        />
                      </div>

                      <div className="iir-cell-field" style={{ flex: '1 1 200px' }}>
                        <label htmlFor={`vir-device-name-${pIdx}`}>Device Name *</label>
                        <CustomSelect
                          id={`vir-device-name-${pIdx}`}
                          ariaLabel={`Device Name for Part ${pIdx + 1}`}
                          disabled={!canEditInspection}
                          value={part.deviceName || ''}
                          placeholder="Select device name"
                          options={virDeviceNameSuggestions}
                          inlineSearch
                          searchable
                          advanceOnEnter
                          onChange={(val) =>
                            updateVirPartField(part.partKey, 'deviceName', val)
                          }
                        />
                      </div>

                      {canEditInspection && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <button
                            id={`vir-add-param-${pIdx}`}
                            type="button"
                            className="btn btn-primary tm-btn-icon"
                            disabled={partIncompleteIdx !== -1}
                            title={
                              partIncompleteIdx !== -1
                                ? 'Complete the current parameter row first'
                                : `Add Parameter for ${part.partName || `Part #${pIdx + 1}`}`
                            }
                            onClick={() => addParameterForVirPart(part, pIdx)}
                          >
                            <Plus size={14} strokeWidth={2} aria-hidden="true" />
                            <span>Add Parameter</span>
                          </button>

                          <button
                            id={`vir-remove-part-${pIdx}`}
                            type="button"
                            className="iir-row-remove"
                            aria-label={`Remove Part ${pIdx + 1}`}
                            title="Remove this Part and its parameters"
                            onClick={() => removeVirPart(part.partKey)}
                          >
                            <Trash2 size={14} strokeWidth={1.75} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                        gap: 10,
                      }}
                    >
                      <div className="iir-cell-field">
                        <label htmlFor={`vir-part-po-${pIdx}`}>PO Number *</label>
                        <input
                          id={`vir-part-po-${pIdx}`}
                          type="text"
                          autoComplete="off"
                          disabled={!canEditInspection}
                          placeholder="e.g. PO-2026-041"
                          value={part.poNumber || ''}
                          onChange={(e) =>
                            updateVirPartField(part.partKey, 'poNumber', e.target.value)
                          }
                        />
                      </div>

                      <div className="iir-cell-field">
                        <label htmlFor={`vir-part-received-${pIdx}`}>Received Qty *</label>
                        <input
                          id={`vir-part-received-${pIdx}`}
                          type="number"
                          min="1"
                          autoComplete="off"
                          disabled={!canEditInspection}
                          placeholder="Received qty"
                          value={part.receivedQty ?? ''}
                          onChange={(e) =>
                            updateVirPartField(part.partKey, 'receivedQty', e.target.value)
                          }
                        />
                      </div>

                      <div className="iir-cell-field">
                        <label htmlFor={`vir-part-drawing-${pIdx}`}>Drawing Number *</label>
                        <input
                          id={`vir-part-drawing-${pIdx}`}
                          type="text"
                          autoComplete="off"
                          disabled={!canEditInspection}
                          placeholder="e.g. DWG-1042"
                          value={part.drawingNumber || ''}
                          onChange={(e) =>
                            updateVirPartField(part.partKey, 'drawingNumber', e.target.value)
                          }
                        />
                      </div>

                      <div className="iir-cell-field">
                        <label htmlFor={`vir-part-rev-${pIdx}`}>Rev Number *</label>
                        <input
                          id={`vir-part-rev-${pIdx}`}
                          type="text"
                          autoComplete="off"
                          disabled={!canEditInspection}
                          placeholder="e.g. Rev A"
                          value={part.revNumber || ''}
                          onChange={(e) =>
                            updateVirPartField(part.partKey, 'revNumber', e.target.value)
                          }
                        />
                      </div>
                    </div>

                    {partRowEntries.length === 0 ? (
                      <div className="iir-empty-rule" style={{ background: '#ffffff' }}>
                        {canEditInspection
                          ? 'Enter Part Name & Device Name above, then click Add Parameter for this part.'
                          : 'No parameters added for this part.'}
                      </div>
                    ) : (
                      <div
                        className={`iir-param-table is-vendor-vir ${canEditInspection ? '' : 'is-readonly'}`.trim()}
                        style={{ background: '#ffffff', borderRadius: 8 }}
                      >
                        <div className="iir-param-table-head" aria-hidden="true">
                          <span>#</span>
                          <span>Check Parameter *</span>
                          <span>Specification</span>
                          <span>Tol (-)</span>
                          <span>Tol (+)</span>
                          <span>Instrument *</span>
                          <span>UOM *</span>
                          <span className="iir-head-center">Samples *</span>
                          <span>Remarks *</span>
                          <span />
                        </div>

                        {partRowEntries.map(({ row, idx }, localIdx) => {
                          const rowAnalysis = rowAnalyses[idx];
                          const isRowComplete =
                            getFirstMissingParamField(row, idx, false, false, false, true) === null;
                          const isRowEditing =
                            canEditInspection && (editingParamIdx === idx || !isRowComplete);
                          const showCalcBar = rowAnalysis.hasLimits;
                          return (
                            <div
                              key={idx}
                              className={`iir-param-row-wrap ${isRowEditing ? 'is-editing' : ''}`}
                            >
                              <div className="iir-param-table-row">
                                <span className="iir-row-num">
                                  {String(localIdx + 1).padStart(2, '0')}
                                </span>

                                <div className="iir-cell-field">
                                  <label htmlFor={`check-param-${idx}`} className="iir-mobile-label">
                                    Check Parameter *
                                  </label>
                                  <CustomSelect
                                    id={`check-param-${idx}`}
                                    ariaLabel={`Parameter ${localIdx + 1}`}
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
                                    Specification
                                  </label>
                                  <input
                                    id={`check-spec-${idx}`}
                                    type="text"
                                    autoComplete="off"
                                    disabled={!isRowEditing}
                                    placeholder={isRowEditing ? 'Nominal' : '—'}
                                    value={row.specification}
                                    onChange={(e) =>
                                      updateCheckField(idx, 'specification', e.target.value)
                                    }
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
                                    onChange={(e) =>
                                      updateCheckField(idx, 'toleranceMinus', e.target.value)
                                    }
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
                                    onChange={(e) =>
                                      updateCheckField(idx, 'tolerancePlus', e.target.value)
                                    }
                                    onKeyDown={handleEnterAdvance}
                                  />
                                </div>

                                <div className="iir-cell-field">
                                  <label htmlFor={`check-inst-${idx}`} className="iir-mobile-label">
                                    Instrument *
                                  </label>
                                  <CustomSelect
                                    id={`check-inst-${idx}`}
                                    ariaLabel={`Instrument for parameter ${localIdx + 1}`}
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
                                    ariaLabel={`UOM for parameter ${localIdx + 1}`}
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

                                <div className="iir-cell-field iir-cell-sample-count">
                                  <label htmlFor={`check-samples-${idx}`} className="iir-mobile-label">
                                    Samples *
                                  </label>
                                  <input
                                    id={`check-samples-${idx}`}
                                    type="number"
                                    min="1"
                                    max={MAX_SAMPLE_COLUMNS}
                                    autoComplete="off"
                                    disabled={!isRowEditing}
                                    placeholder="Qty"
                                    value={row.sampleCount}
                                    onChange={(e) => updateCheckField(idx, 'sampleCount', e.target.value)}
                                    onKeyDown={handleEnterAdvance}
                                  />
                                </div>

                                <div className="iir-cell-field">
                                  <label htmlFor={`check-remarks-${idx}`} className="iir-mobile-label">
                                    Remarks *
                                  </label>
                                  <input
                                    id={`check-remarks-${idx}`}
                                    type="text"
                                    autoComplete="off"
                                    disabled={!isRowEditing}
                                    placeholder={isRowEditing ? 'Remarks' : '—'}
                                    value={row.remarks || ''}
                                    onChange={(e) =>
                                      updateCheckField(idx, 'remarks', e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey)
                                        return;
                                      e.preventDefault();
                                      if (e.shiftKey) {
                                        focusAdjacentField(e.currentTarget, -1, {
                                          skipOptional: true,
                                        });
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
                                          title={`Edit parameter ${localIdx + 1}`}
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
                                      aria-label={`Remove parameter ${localIdx + 1}`}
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
                    )}

                    {/* Partwise Summary, Disposition & Approved for Dispatch */}
                    {(() => {
                      const pRecRaw = String(part.receivedQty ?? '').trim();
                      const pSRaw = String(part.sampledQty ?? '').trim();
                      const pARaw = String(part.acceptedQty ?? '').trim();
                      const pRecNum = pRecRaw !== '' ? Number(part.receivedQty) : 0;
                      const pSNum = pSRaw !== '' ? Number(part.sampledQty) : 0;
                      const pANum = pARaw !== '' ? Number(part.acceptedQty) : 0;
                      const hasBaseQty = pRecRaw !== '' ? Number.isFinite(pRecNum) : pSRaw !== '' && Number.isFinite(pSNum);
                      const pBaseNum = pRecRaw !== '' ? pRecNum : pSNum;
                      const pRejNum =
                        hasBaseQty && pARaw !== '' && Number.isFinite(pANum)
                          ? Math.max(0, pBaseNum - pANum)
                          : 0;
                      const pRatePct =
                        hasBaseQty && pBaseNum > 0 && pARaw !== '' && Number.isFinite(pANum)
                          ? Math.min(100, Math.max(0, Math.round((pANum / pBaseNum) * 100)))
                          : null;
                      const isDispatched = Boolean(part.approvedForDispatch);
                      const isReturnedToVendor = !isDispatched && Boolean(part.returnedToVendor);
                      const isPartLocked = isDispatched || isReturnedToVendor;
                      const isLastPart = pIdx === virParts.length - 1;
                      return (
                        <div
                          style={{
                            background: '#ffffff',
                            border: `1px solid ${
                              isDispatched ? '#bbf7d0' : isReturnedToVendor ? '#fecaca' : '#e2e8f0'
                            }`,
                            borderRadius: 8,
                            padding: 12,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 10,
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <strong style={{ fontSize: '0.86rem' }}>
                                Part #{String(pIdx + 1).padStart(2, '0')} Summary &amp; Disposition
                              </strong>
                              <span
                                className={`iir-balance-pill ${
                                  isDispatched ? 'is-valid' : isReturnedToVendor ? 'is-fail' : 'is-warn'
                                }`}
                              >
                                {isDispatched
                                  ? 'Approved for Dispatch'
                                  : isReturnedToVendor
                                    ? 'Returned to Vendor'
                                    : 'Pending Dispatch'}
                              </span>
                            </div>

                            {pRatePct !== null && (
                              <span className="iir-calc-chip is-pass">
                                {pANum} acc · {pRejNum} rej · {pRatePct}% pass
                              </span>
                            )}
                          </div>

                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                              gap: 10,
                            }}
                          >
                            <div className="iir-cell-field">
                              <label htmlFor={`vir-part-summary-received-${pIdx}`}>
                                Received Qty *
                              </label>
                              <input
                                id={`vir-part-summary-received-${pIdx}`}
                                type="number"
                                min="1"
                                autoComplete="off"
                                disabled={!canEditInspection || isPartLocked}
                                placeholder="Received qty"
                                value={part.receivedQty ?? ''}
                                onChange={(e) =>
                                  updateVirPartField(part.partKey, 'receivedQty', e.target.value)
                                }
                              />
                            </div>

                            <div className="iir-cell-field">
                              <label htmlFor={`vir-part-sampled-${pIdx}`}>Sampled Qty *</label>
                              <input
                                id={`vir-part-sampled-${pIdx}`}
                                type="number"
                                min="1"
                                max={pRecNum > 0 ? pRecNum : undefined}
                                autoComplete="off"
                                disabled={!canEditInspection || isPartLocked}
                                placeholder="Sampled qty"
                                value={part.sampledQty ?? ''}
                                onChange={(e) =>
                                  updateVirPartField(part.partKey, 'sampledQty', e.target.value)
                                }
                              />
                            </div>

                            <div className="iir-cell-field">
                              <label htmlFor={`vir-part-accepted-${pIdx}`}>Accepted Qty *</label>
                              <input
                                id={`vir-part-accepted-${pIdx}`}
                                type="number"
                                min="0"
                                max={pBaseNum > 0 ? pBaseNum : undefined}
                                autoComplete="off"
                                disabled={!canEditInspection || isPartLocked}
                                placeholder="Accepted qty"
                                value={part.acceptedQty ?? ''}
                                onChange={(e) =>
                                  updateVirPartField(part.partKey, 'acceptedQty', e.target.value)
                                }
                              />
                            </div>

                            <div className="iir-cell-field">
                              <label htmlFor={`vir-part-rejected-${pIdx}`}>Rejected Qty</label>
                              <input
                                id={`vir-part-rejected-${pIdx}`}
                                type="number"
                                min="0"
                                disabled
                                value={String(pRejNum)}
                              />
                            </div>

                            <div className="iir-cell-field">
                              <label htmlFor={`vir-part-disposition-${pIdx}`}>Disposition *</label>
                              <CustomSelect
                                id={`vir-part-disposition-${pIdx}`}
                                ariaLabel={`Disposition for Part ${pIdx + 1}`}
                                disabled={!canEditInspection || isPartLocked}
                                value={part.disposition || ''}
                                placeholder="Select disposition"
                                options={DISPOSITION_OPTIONS}
                                advanceOnEnter
                                onChange={(val) =>
                                  updateVirPartField(part.partKey, 'disposition', val)
                                }
                              />
                            </div>
                          </div>

                          {pRejNum > 0 && (
                            <div className="iir-cell-field">
                              <label htmlFor={`vir-part-reason-${pIdx}`}>
                                Rejection Reason ({pRejNum} pcs) *
                              </label>
                              <CustomSelect
                                id={`vir-part-reason-${pIdx}`}
                                ariaLabel={`Rejection reason for Part ${pIdx + 1}`}
                                disabled={!canEditInspection || isPartLocked}
                                value={part.rejectionReason || ''}
                                placeholder="Select or type rejection reason"
                                options={PREDEFINED_REJECTION_REASONS}
                                allowCustom
                                inlineSearch
                                onChange={(val) =>
                                  updateVirPartField(part.partKey, 'rejectionReason', val)
                                }
                              />
                            </div>
                          )}

                          {canEditInspection && (
                            <div
                              style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                justifyContent: 'flex-end',
                                gap: 8,
                                paddingTop: 4,
                              }}
                            >
                              {isPartLocked ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-ghost tm-btn-icon"
                                    onClick={() => unlockVirPartForEdit(part.partKey)}
                                  >
                                    <Pencil size={13} strokeWidth={1.85} aria-hidden="true" />
                                    <span>Edit Part Summary</span>
                                  </button>
                                  {isLastPart && (
                                    <button
                                      id={`vir-open-next-part-${pIdx}`}
                                      type="button"
                                      className="btn btn-primary tm-btn-icon"
                                      onClick={addVirPart}
                                    >
                                      <Plus size={14} strokeWidth={2} aria-hidden="true" />
                                      <span>Open Next Part</span>
                                    </button>
                                  )}
                                </>
                              ) : (
                                <>
                                  <button
                                    id={`vir-part-return-btn-${pIdx}`}
                                    type="button"
                                    className="btn btn-ghost tm-btn-icon"
                                    style={{
                                      borderColor: '#fecaca',
                                      color: '#b91c1c',
                                      background: '#fef2f2',
                                    }}
                                    onClick={() => returnVirPartToVendor(part.partKey, pIdx)}
                                  >
                                    <RotateCcw size={14} strokeWidth={1.9} aria-hidden="true" />
                                    <span>Returned to Vendor</span>
                                  </button>
                                  <button
                                    id={`vir-part-dispatch-btn-${pIdx}`}
                                    type="button"
                                    className="btn btn-primary tm-btn-icon"
                                    onClick={() => approveVirPartForDispatch(part.partKey, pIdx)}
                                  >
                                    <CheckCircle2 size={14} strokeWidth={1.9} aria-hidden="true" />
                                    <span>Move to Approved for Dispatch</span>
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          ) : (
            <>
              <div
                className={`iir-param-table ${isMechanical ? 'is-mechanical' : ''} ${canEditInspection ? '' : 'is-readonly'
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
        {!isCheckpointsMode && !isDeviceFir && configuredChecks.length > 0 && (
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
                          {isVendorVir && (row.partName || row.deviceName) && (
                            <span className="tm-cat-pill tm-cat-vendor" style={{ marginRight: 6 }}>
                              {[row.partName, row.deviceName].filter(Boolean).join(' · ')}
                            </span>
                          )}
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
                                className={`iir-stat-fraction ${analysis.outOfSpecCount > 0 ? 'is-fail' : 'is-pass'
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
                            className={`iir-sample-cell ${evalState.status === 'pass'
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

        {/* Band 3: Summary & Lot Disposition (or VIR Summary for Vendor-line Inspection) */}
        <section
          className="iir-band"
          aria-label={isVendorVir ? 'VIR Summary' : 'Summary and Lot Disposition'}
        >
          {isVendorVir ? (
            <>
              <div className="iir-band-head">
                <div className="iir-band-title">
                  <h2>VIR Summary</h2>
                </div>
                <div className="iir-band-badges">
                  <span
                    className={`iir-balance-pill ${
                      virParts.length > 0 &&
                      virParts.every((p) => p.approvedForDispatch || p.returnedToVendor)
                        ? 'is-valid'
                        : 'is-warn'
                    }`}
                  >
                    {virParts.filter((p) => p.approvedForDispatch).length} Moved to Dispatch ·{' '}
                    {virParts.filter((p) => p.returnedToVendor).length} Returned to Vendor ·{' '}
                    {virParts.length} Total Part{virParts.length === 1 ? '' : 's'}
                  </span>
                </div>
              </div>

              <div
                style={{
                  overflowX: 'auto',
                  border: '1px solid #e2e8f0',
                  borderRadius: 10,
                  background: '#ffffff',
                  marginBottom: 14,
                }}
              >
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: '0.84rem',
                    minWidth: 720,
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        background: '#f8fafc',
                        borderBottom: '1px solid #e2e8f0',
                        textAlign: 'left',
                        color: '#475569',
                        fontSize: '0.76rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.03em',
                      }}
                    >
                      <th style={{ padding: '10px 12px', fontWeight: 700 }}>Part Name</th>
                      <th style={{ padding: '10px 12px', fontWeight: 700, textAlign: 'right' }}>
                        Received Qty
                      </th>
                      <th style={{ padding: '10px 12px', fontWeight: 700, textAlign: 'right' }}>
                        Sampled Qty
                      </th>
                      <th style={{ padding: '10px 12px', fontWeight: 700, textAlign: 'right' }}>
                        Accepted Qty
                      </th>
                      <th style={{ padding: '10px 12px', fontWeight: 700, textAlign: 'right' }}>
                        Rejected Qty
                      </th>
                      <th style={{ padding: '10px 12px', fontWeight: 700 }}>
                        Part-wise Disposition
                      </th>
                      <th style={{ padding: '10px 12px', fontWeight: 700 }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {virParts.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          style={{
                            padding: '16px 12px',
                            textAlign: 'center',
                            color: '#64748b',
                          }}
                        >
                          No parts added yet. Add a part above to populate the VIR Summary.
                        </td>
                      </tr>
                    ) : (
                      virParts.map((part, pIdx) => {
                        const rRaw = String(part.receivedQty ?? '').trim();
                        const sRaw = String(part.sampledQty ?? '').trim();
                        const aRaw = String(part.acceptedQty ?? '').trim();
                        const rNum = rRaw !== '' ? Number(part.receivedQty) : 0;
                        const sNum = sRaw !== '' ? Number(part.sampledQty) : 0;
                        const aNum = aRaw !== '' ? Number(part.acceptedQty) : 0;
                        const baseNum = rRaw !== '' ? rNum : sNum;
                        const rejNum =
                          (rRaw !== '' || sRaw !== '') &&
                          aRaw !== '' &&
                          Number.isFinite(baseNum) &&
                          Number.isFinite(aNum)
                            ? Math.max(0, baseNum - aNum)
                            : 0;
                        const disp = String(part.disposition || '').trim();
                        const isDispatched = Boolean(part.approvedForDispatch);
                        const isReturned = !isDispatched && Boolean(part.returnedToVendor);
                        return (
                          <tr
                            key={part.partKey || pIdx}
                            style={{
                              borderBottom:
                                pIdx < virParts.length - 1 ? '1px solid #f1f5f9' : 'none',
                            }}
                          >
                            <td style={{ padding: '10px 12px', fontWeight: 600, color: '#0f172a' }}>
                              <div>{part.partName || `Part #${String(pIdx + 1).padStart(2, '0')}`}</div>
                              {part.deviceName && (
                                <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 500 }}>
                                  {part.deviceName}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: '10px 12px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                              {rRaw !== '' ? rNum : '—'}
                            </td>
                            <td style={{ padding: '10px 12px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                              {sRaw !== '' ? sNum : '—'}
                            </td>
                            <td
                              style={{
                                padding: '10px 12px',
                                textAlign: 'right',
                                fontWeight: 600,
                                color: '#15803d',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {aRaw !== '' ? aNum : '—'}
                            </td>
                            <td
                              style={{
                                padding: '10px 12px',
                                textAlign: 'right',
                                fontWeight: 600,
                                color: rejNum > 0 ? '#b91c1c' : '#475569',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {aRaw !== '' ? rejNum : '0'}
                            </td>
                            <td style={{ padding: '10px 12px' }}>
                              {disp ? (
                                <span
                                  className={`iir-balance-pill ${
                                    disp === 'Rejected / Hold'
                                      ? 'is-fail'
                                      : disp === 'Accepted with Deviation'
                                        ? 'is-warn'
                                        : 'is-valid'
                                  }`}
                                >
                                  {disp}
                                </span>
                              ) : (
                                <span style={{ color: '#94a3b8' }}>—</span>
                              )}
                            </td>
                            <td style={{ padding: '10px 12px' }}>
                              <span
                                className={`iir-balance-pill ${
                                  isDispatched ? 'is-valid' : isReturned ? 'is-fail' : 'is-warn'
                                }`}
                              >
                                {isDispatched
                                  ? 'Moved to Dispatch'
                                  : isReturned
                                    ? 'Returned to Vendor'
                                    : 'Pending'}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="iir-qty-grid" style={{ gridTemplateColumns: 'minmax(180px, 240px)' }}>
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
              </div>
            </>
          ) : (
            <>
          <div className="iir-band-head">
            <div className="iir-band-title">
              <h2>Summary &amp; Lot Disposition</h2>
            </div>
            <div className="iir-band-badges">
              {configuredChecks.length > 0 && (
                <span
                  className={`iir-balance-pill ${overallCalc.failParams > 0 ? 'is-fail' : 'is-valid'
                    }`}
                >
                  {isDeviceFir
                    ? overallCalc.failParams > 0
                      ? `${overallCalc.failParams} device${overallCalc.failParams === 1 ? '' : 's'} failed`
                      : `${overallCalc.passParams}/${configuredChecks.length} devices pass`
                    : isCheckpointsMode
                      ? overallCalc.failParams > 0
                        ? `${overallCalc.failParams} check point${overallCalc.failParams === 1 ? '' : 's'} failed · ${overallCalc.totalRejectedQty} rejected`
                        : `${overallCalc.passParams}/${configuredChecks.length} check points pass`
                      : overallCalc.failParams > 0
                        ? `${overallCalc.failParams} parameter${overallCalc.failParams === 1 ? '' : 's'} failed${overallCalc.outOfSpecSamples > 0
                          ? ` · ${overallCalc.outOfSpecSamples} out of spec`
                          : ''
                        }`
                        : overallCalc.evaluatedSamples > 0
                          ? `${overallCalc.passParams}/${configuredChecks.length} parameters pass · ${overallCalc.inSpecSamples}/${overallCalc.evaluatedSamples} in spec`
                          : `${overallCalc.passParams}/${configuredChecks.length} parameters pass`}
                </span>
              )}
              <span className={`iir-balance-pill ${qtyMatched ? 'is-valid' : 'is-warn'}`}>
                {isDeviceFir
                  ? hasReceivedLot
                    ? `${displayInspectorAccepted} pass + ${displayInspectorRejected} fail / ${rawReceivedLot} received`
                    : `${displayInspectorAccepted} pass + ${displayInspectorRejected} fail / ${sampledNum || 0} inspected`
                  : hasReceivedLot
                    ? `${displayInspectorAccepted} acc + ${displayInspectorRejected} rej / ${rawReceivedLot} received`
                    : `${displayInspectorAccepted} acc + ${displayInspectorRejected} rej / ${sampledNum || 0} sampled`}
              </span>
              {condSummary.hasPostNcrDecision && (
                <span
                  className={`iir-balance-pill ${condSummary.hasDrnIssued && !condSummary.hasConditionalApproval
                    ? 'is-fail'
                    : 'is-valid'
                    }`}
                >
                  {condSummary.hasConditionalApproval
                    ? `+${condSummary.conditionallyApprovedQty} Conditionally Approved`
                    : condSummary.postNcrDisposition || 'Post-NCR Updated'}
                  {condSummary.hasDrnIssued
                    ? ` · ${condSummary.rejectedToDrnQty} Rejected (${condSummary.drnNumber || 'DRN'})`
                    : ''}
                  {` · Total ${condSummary.finalAcceptedQty} acc`}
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
              <span className="iir-summary-label">
                {isDeviceFir ? 'Inspected Quantity' : 'Sampled Qty'}
              </span>
              <strong className="iir-summary-value">{hasSampledEntry ? sampledNum : '—'}</strong>
            </div>
            <div className="iir-summary-card is-pass">
              <span className="iir-summary-label">
                {isDeviceFir
                  ? showInspectorBaseline
                    ? 'Inspector Passed'
                    : 'Passed Quantity'
                  : showInspectorBaseline
                    ? 'Inspector Accepted'
                    : 'Accepted Qty'}
              </span>
              <strong className="iir-summary-value">
                {hasAcceptedEntry || showInspectorBaseline ? displayInspectorAccepted : '—'}
              </strong>
            </div>
            <div className={`iir-summary-card ${displayInspectorRejected > 0 ? 'is-fail' : ''}`}>
              <span className="iir-summary-label">
                {isDeviceFir
                  ? showInspectorBaseline
                    ? 'Inspector Failed'
                    : 'Failed Quantity'
                  : showInspectorBaseline
                    ? 'Inspector Rejected'
                    : 'Rejected Qty'}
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
              <label htmlFor="iir-sampled">
                {isDeviceFir ? 'Inspected Quantity *' : 'Sampled Qty * (Manual)'}
              </label>
              <input
                id="iir-sampled"
                type="number"
                min="1"
                max={hasReceivedLot ? rawReceivedLot : undefined}
                autoComplete="off"
                disabled={!canEditInspection || isVendorVir}
                placeholder={
                  hasReceivedLot
                    ? `Max ${rawReceivedLot}`
                    : isDeviceFir
                      ? 'Enter inspected qty'
                      : isVendorVir
                        ? 'Auto-summed from parts'
                        : 'Enter sampled qty'
                }
                value={sampledQty}
                onKeyDown={handleEnterAdvance}
                onChange={(e) => handleSampledQtyChange(e.target.value)}
              />
            </div>

            <div className="iir-cell-field">
              <label htmlFor="iir-accepted">
                {isDeviceFir
                  ? showInspectorBaseline
                    ? 'Inspector Passed Quantity'
                    : 'Passed Quantity *'
                  : showInspectorBaseline
                    ? 'Inspector Accepted Qty'
                    : 'Accepted Qty * (Manual)'}
              </label>
              <input
                id="iir-accepted"
                type="number"
                min="0"
                max={hasReceivedLot ? rawReceivedLot : undefined}
                autoComplete="off"
                disabled={!canEditInspection || isVendorVir}
                placeholder={
                  hasReceivedLot
                    ? `Out of ${rawReceivedLot}`
                    : isDeviceFir
                      ? 'Enter passed qty'
                      : isVendorVir
                        ? 'Auto-summed from parts'
                        : 'Enter accepted qty'
                }
                value={showInspectorBaseline ? String(displayInspectorAccepted) : acceptedQty}
                onKeyDown={handleEnterAdvance}
                onChange={(e) => handleAcceptedQtyChange(e.target.value)}
              />
            </div>

            <div className="iir-cell-field">
              <label htmlFor="iir-rejected">
                {isDeviceFir
                  ? showInspectorBaseline
                    ? 'Inspector Failed Quantity'
                    : `Failed Quantity (${hasReceivedLot ? 'Received − Passed' : 'Inspected − Passed'})`
                  : showInspectorBaseline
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
              <label htmlFor="iir-disposition">
                {isDeviceFir ? 'Disposition' : 'Disposition * (Manual)'}
              </label>
              <CustomSelect
                id="iir-disposition"
                ariaLabel="Overall Disposition"
                disabled={isDeviceFir || isVendorVir || !canEditInspection}
                value={isDeviceFir ? 'Accepted' : disposition}
                placeholder="Select disposition"
                options={
                  isDeviceFir
                    ? ['Accepted']
                    : disposition && !DISPOSITION_OPTIONS.includes(disposition)
                      ? [...DISPOSITION_OPTIONS, disposition]
                      : DISPOSITION_OPTIONS
                }
                advanceOnEnter
                onChange={(val) => {
                  if (isDeviceFir) return;
                  setDisposition(val);
                }}
              />
            </div>
          </div>

          {isDeviceFir ? (
            <div style={{ margin: '6px 0 14px' }}>
              <span className="iir-balance-pill is-valid">
                No NCR Required · Manager FIR Review Only
              </span>
            </div>
          ) : (
            <div className="iir-rejection-panel">
              <div className="iir-rejection-head">
                <div className="iir-rejection-title">
                  <h3>Rejection Summary &amp; Reasons</h3>
                  <span className="iir-count-tag">{rejections.length}</span>
                  {displayInspectorRejected > 0 && (
                    <span
                      className={`iir-balance-pill ${itemizedRejectedTotal === displayInspectorRejected ? 'is-valid' : 'is-warn'
                        }`}
                    >
                      Allocated: {itemizedRejectedTotal} / {displayInspectorRejected} rejected
                      {!showInspectorBaseline && remainingRejectedToAllocate > 0
                        ? ` (${remainingRejectedToAllocate} remaining)`
                        : !showInspectorBaseline &&
                            itemizedRejectedTotal > displayInspectorRejected
                          ? ` (${itemizedRejectedTotal - displayInspectorRejected} excess)`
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
                        className={`iir-rejection-row ${needsObservedMeasurement ? 'has-measurement' : ''} ${!canEditInspection ? 'is-readonly' : ''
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
          )}
            </>
          )}

          <div className="iir-remarks-block">
            <label htmlFor="iir-remarks">
              {isVendorVir ? 'Vendor Comments to Manager Review' : 'Inspector Remarks'}
            </label>
            <textarea
              id="iir-remarks"
              rows={3}
              disabled={!canEditInspection}
              placeholder={
                isVendorVir
                  ? 'Enter vendor comments, deviations, calibration IDs, or notes for QC Manager review...'
                  : 'Deviations, NCR reference, calibration IDs, or release notes...'
              }
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
          </div>
        </section>

        {/* Post-Inspection Band: QC Manager Conditional Approval & Post-NCR Disposition */}
        {condSummary.hasPostNcrDecision && (
          <section className="iir-band iir-conditional-band" aria-label="QC Manager Post-NCR Decision">
            <ConditionalApprovalSection
              iirReport={{ ...task?.iirReport, iirNumber: task?.iirNumber }}
              ncr={linkedNcr}
              context="iir"
              onOpenLinkedDoc={linkedNcr && onOpenNcrs ? () => onOpenNcrs(linkedNcr) : undefined}
            />
          </section>
        )}

        {(isInReview ||
          isCompleted ||
          managerReviewNotes ||
          (canApproveThisIir && isInwardIir && !hasInitialGrn) ||
          (canApproveThisIir && isSubAssemblyIir && !workOrderNumber)) && (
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
              {isDeviceFir && (isInReview || isCompleted || productionOrderNumber) && (
                <div className="iir-cell-field" style={{ marginBottom: 12 }}>
                  <label htmlFor="iir-approver-prod-order">
                    Production Order / Work Order No
                    {!isCompleted ? ' * (Mandatory to Approve FIR)' : ''}
                  </label>
                  <input
                    id="iir-approver-prod-order"
                    type="text"
                    autoComplete="off"
                    disabled={!canWork || !canApproveThisIir}
                    placeholder="Enter Production Order / Work Order No before approving FIR (e.g. PO-2026-308)"
                    value={productionOrderNumber}
                    onChange={(e) => {
                      setProductionOrderNumber(e.target.value);
                      if (formError) setFormError('');
                    }}
                  />
                </div>
              )}
              {isSubAssemblyIir && (isInReview || isCompleted || workOrderNumber || canApproveThisIir) && (
                <div className="iir-cell-field" style={{ marginBottom: 12 }}>
                  <label htmlFor="iir-approver-work-order">
                    Production Order / Work Order No
                    {!isCompleted ? ' * (Mandatory to Approve IIR)' : ''}
                  </label>
                  <input
                    id="iir-approver-work-order"
                    type="text"
                    autoComplete="off"
                    disabled={!canWork || !canApproveThisIir}
                    placeholder="Enter Production Order / Work Order No (e.g. WO-2026-104)"
                    value={workOrderNumber}
                    onChange={(e) => {
                      setWorkOrderNumber(e.target.value);
                      if (formError) setFormError('');
                    }}
                  />
                </div>
              )}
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
                    placeholder="Enter GRN Number before approving IIR (e.g. GRN-000472)"
                    value={grnNumber}
                    onChange={(e) => {
                      setGrnNumber(normalizeGrnNumber(e.target.value));
                      if (formError) setFormError('');
                    }}
                  />
                  {Number(task?.splitGroup?.total || 0) > 1 && (
                    <span
                      style={{
                        fontSize: '12px',
                        color: 'var(--text-secondary)',
                        marginTop: 4,
                      }}
                    >
                      Split Lot ({task.splitGroup.batchId} · Part {task.splitGroup.part}/
                      {task.splitGroup.total}
                      {task.splitGroup.totalLotQty
                        ? ` · Total Lot ${task.splitGroup.totalLotQty} pcs`
                        : ''}
                      ): Entering &amp; approving a GRN here updates the same GRN across the total
                      lot and queues it for final GRN Approval.
                    </span>
                  )}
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
            <div className="iir-footer-right" style={{ flexWrap: 'wrap', gap: 10 }}>
              {canEditInspection && (
                <>
                  <button
                    id="iir-reset-draft-btn"
                    type="button"
                    className="btn btn-ghost tm-btn-icon"
                    disabled={Boolean(busyAction)}
                    title="Clear local draft and reset inspection form to empty"
                    onClick={handleResetLocalDraft}
                  >
                    <RotateCcw size={15} strokeWidth={1.75} aria-hidden="true" />
                    <span>Reset / Empty</span>
                  </button>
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
                </>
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
                      <span>
                        {busyAction === 'review'
                          ? 'Submitting...'
                          : isVendorVir
                            ? 'Submit VIR for Review'
                            : 'Send to Review'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-primary tm-btn-icon"
                    disabled={Boolean(busyAction)}
                    title={
                      isDeviceFir
                        ? 'Approve & complete Device Inspection FIR (Manager Only) (Ctrl+Enter)'
                        : isVendorVir
                          ? 'Approve & complete Vendor-line Inspection VIR (Closed VIR) (Ctrl+Enter)'
                          : 'Approve IIR for Accepted Qty only (Ctrl+Enter)'
                    }
                    onClick={() => handleAction('complete')}
                  >
                    <CheckCircle2 size={15} strokeWidth={1.85} aria-hidden="true" />
                    <span>
                      {busyAction === 'complete'
                        ? 'Approving...'
                        : isDeviceFir
                          ? rejectedNum > 0
                            ? `Approve FIR (${acceptedNum} Passed pcs)`
                            : 'Approve & Complete FIR'
                          : isVendorVir
                            ? 'Approve & Complete VIR'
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
                  title={
                    isDeviceFir
                      ? 'Submit FIR for QC Manager review & approval (Ctrl+Enter)'
                      : isVendorVir
                        ? 'Submit VIR for QC Manager review & approval (Ctrl+Enter)'
                        : 'Submit IIR & any NCR for Assigned Approver Review (Ctrl+Enter)'
                  }
                  onClick={() => handleAction('review')}
                >
                  <Send size={15} strokeWidth={1.85} aria-hidden="true" />
                  <span>
                    {busyAction === 'review'
                      ? 'Submitting for Review...'
                      : isDeviceFir
                        ? 'Submit FIR for Manager Review'
                        : isVendorVir
                          ? 'Submit VIR for Review'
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
                          className={`iir-stat-fraction ${modalAnalysis.outOfSpecCount > 0 ? 'is-fail' : 'is-pass'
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
                className={`iir-samples-strip ${isModalGridLoading ? 'is-skeleton-loading' : 'is-settled'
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
                      className={`iir-sample-cell ${evalState.status === 'pass'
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
                    {(() => {
                      const virPartIdx = isVendorVir
                        ? virParts.findIndex((p) => p.partKey === modalRow.partKey)
                        : -1;
                      const virTargetPart = virPartIdx !== -1 ? virParts[virPartIdx] : null;
                      const canNextForModal = isVendorVir
                        ? Boolean(virTargetPart) &&
                          checks.findIndex(
                            (row, rIdx) =>
                              row.partKey === virTargetPart.partKey &&
                              getFirstMissingParamField(row, rIdx, false, false, false, true) !== null
                          ) === -1
                        : canAddNextParam;
                      return (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          disabled={!canNextForModal}
                          title={
                            canNextForModal
                              ? 'Save samples and add next parameter'
                              : 'Complete all required fields on this parameter first'
                          }
                          onClick={() => {
                            closeSampleModal(false);
                            if (isVendorVir && virTargetPart) {
                              addParameterForVirPart(virTargetPart, virPartIdx);
                            } else {
                              addCheckRow();
                            }
                          }}
                        >
                          Done &amp; Next Parameter
                        </button>
                      );
                    })()}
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
      <BarcodeScannerModal
        open={Boolean(barcodeScanTarget)}
        title="Scan Device Product ID Barcode"
        continuous={barcodeScanTarget?.mode === 'continuous'}
        targetLabel={
          barcodeScanTarget
            ? `Device #${String(barcodeScanTarget.index + 1).padStart(2, '0')} of ${String(checks.length).padStart(2, '0')}`
            : ''
        }
        onClose={() => setBarcodeScanTarget(null)}
        onDetected={handleBarcodeDetected}
      />
    </section>
  );
}
