import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { IKIN_LOGO_DATA_URI } from './brandLogo.js';
import { getSavedCapaActivities } from './capaHelpers.js';

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;
const CONTENT_W = PAGE_W - MARGIN * 2; // 182mm
const BOTTOM_LIMIT = PAGE_H - 16;

const COLORS = {
  ink: [15, 23, 42],
  slate700: [51, 65, 85],
  slate500: [100, 116, 139],
  teal: [14, 116, 144],
  border: [203, 213, 225],
  borderSoft: [226, 232, 240],
  surface: [248, 250, 252],
  headBg: [241, 245, 249],
  white: [255, 255, 255],
  passText: [4, 120, 87],
  passBg: [236, 253, 245],
  passBorder: [167, 243, 208],
  failText: [185, 28, 28],
  failBg: [254, 242, 242],
  failBorder: [254, 202, 202],
  warnText: [180, 83, 9],
  warnBg: [255, 251, 235],
  warnBorder: [253, 230, 138],
};

const FONT = 'helvetica';

const CHECKPOINT_SUBCATEGORIES = [
  'Sub - Assembly QC',
  'Electrical & Electronics components Inward',
  'Bought - out (Consumables)',
];

function pdfText(raw = '') {
  return String(raw ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00B1/g, '+/-')
    .replace(/\u00B5|\u03BC/g, 'u')
    .replace(/\u03A9/g, 'Ohm')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u00D7/g, 'x')
    .replace(/\u00B0/g, ' deg')
    .replace(/\u00B7|\u2022/g, '|')
    .replace(/\u2192/g, '->')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseStrictNum(raw) {
  const s = String(raw ?? '').trim();
  if (!s || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function formatNum(num) {
  if (!Number.isFinite(num)) return '';
  return String(Math.round((num + Number.EPSILON) * 1e6) / 1e6);
}

function formatDateTime(val) {
  if (!val) return '-';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return pdfText(val) || '-';
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const dd = String(dt.getDate()).padStart(2, '0');
  const mmm = months[dt.getMonth()];
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${dd} ${mmm} ${yyyy}, ${hh}:${mm}`;
}

function computeRowSummary(row, defaultCount = 1) {
  const count = Math.max(1, Number(row?.sampleCount || row?.samples?.length || defaultCount) || 1);
  const readings = Array.from({ length: count }, (_, i) => String(row?.samples?.[i] ?? '').trim());
  const nom = parseStrictNum(row?.specification);
  const tolMinus = parseStrictNum(row?.toleranceMinus);
  const tolPlus = parseStrictNum(row?.tolerancePlus);

  const hasLimits = nom !== null && (tolMinus !== null || tolPlus !== null);
  let minLimit = null;
  let maxLimit = null;
  if (hasLimits) {
    const neg = tolMinus !== null ? Math.abs(tolMinus) : 0;
    const pos = tolPlus !== null ? Math.abs(tolPlus) : 0;
    minLimit = nom - neg;
    maxLimit = nom + pos;
  }

  let numericSum = 0;
  let numericCount = 0;

  for (const raw of readings) {
    const val = parseStrictNum(raw);
    if (val === null) continue;
    numericSum += val;
    numericCount += 1;
  }

  const labeledReadings = readings
    .map((val, idx) => (val ? `S${idx + 1}: ${val}` : ''))
    .filter(Boolean)
    .join('  |  ');

  const specPart = [pdfText(row?.specification || ''), pdfText(row?.uom || '')]
    .filter(Boolean)
    .join(' ');
  const tolMinusText = pdfText(row?.toleranceMinus || '');
  const tolPlusText = pdfText(row?.tolerancePlus || '');
  const tolPart =
    tolMinusText || tolPlusText ? `Tol: ${tolMinusText || '0'} / ${tolPlusText || '0'}` : '';
  const rangePart = hasLimits ? `Limits: ${formatNum(minLimit)} to ${formatNum(maxLimit)}` : '';

  const specBlock = [specPart || '-', [tolPart, rangePart].filter(Boolean).join('\n')]
    .filter(Boolean)
    .join('\n');

  return {
    specBlock,
    readingsText: pdfText(labeledReadings) || '-',
    avgText: numericCount > 0 ? formatNum(numericSum / numericCount) : '-',
  };
}

function getTonePalette(tone) {
  if (tone === 'pass') {
    return {
      bg: COLORS.passBg,
      border: COLORS.passBorder,
      text: COLORS.passText,
      accent: COLORS.passText,
    };
  }
  if (tone === 'fail') {
    return {
      bg: COLORS.failBg,
      border: COLORS.failBorder,
      text: COLORS.failText,
      accent: COLORS.failText,
    };
  }
  if (tone === 'warn') {
    return {
      bg: COLORS.warnBg,
      border: COLORS.warnBorder,
      text: COLORS.warnText,
      accent: COLORS.warnText,
    };
  }
  return {
    bg: COLORS.surface,
    border: COLORS.border,
    text: COLORS.ink,
    accent: COLORS.ink,
  };
}

function createReportDoc() {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFont(FONT, 'normal');
  return doc;
}

function ensureSpace(doc, y, neededHeight) {
  if (y + neededHeight > BOTTOM_LIMIT) {
    doc.addPage();
    doc.setFont(FONT, 'normal');
    return 15;
  }
  return y;
}

function drawDocumentHeader(
  doc,
  { kicker, title, subtitle, refLabel, refValue, statusText, statusTone }
) {
  const topY = 12;

  // Crisp top brand bar
  doc.setFillColor(...COLORS.ink);
  doc.rect(MARGIN, topY, CONTENT_W, 1.3, 'F');

  const boxW = 62;
  const gap = 6;
  const logoSize = 14.5;
  const logoGap = 4;
  const textX = MARGIN + logoSize + logoGap;
  const leftW = CONTENT_W - boxW - gap - logoSize - logoGap;
  const boxX = MARGIN + CONTENT_W - boxW;
  const headerTop = topY + 4.5;

  // Brand logo
  try {
    doc.addImage(IKIN_LOGO_DATA_URI, 'PNG', MARGIN, headerTop + 1.5, logoSize, logoSize);
  } catch {
    // Non-fatal fallback if image decode fails
  }

  // Left: Kicker + Title + Subtitle
  doc.setFont(FONT, 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...COLORS.teal);
  doc.text(pdfText(kicker).toUpperCase(), textX, headerTop + 2.8);

  doc.setFont(FONT, 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...COLORS.ink);
  const titleLines = doc.splitTextToSize(pdfText(title), leftW);
  doc.text(titleLines, textX, headerTop + 8.6);

  const subY = headerTop + 8.6 + titleLines.length * 5.4;
  doc.setFont(FONT, 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(...COLORS.slate500);
  const subLines = doc.splitTextToSize(pdfText(subtitle), leftW);
  doc.text(subLines, textX, subY);

  const leftBottom = Math.max(headerTop + 1.5 + logoSize, subY + Math.max(0, subLines.length - 1) * 4 + 1.5);

  // Right: Reference Card with top accent line
  const tonePalette = getTonePalette(statusTone);
  const boxH = 23.5;

  doc.setFillColor(...COLORS.surface);
  doc.setDrawColor(...COLORS.border);
  doc.setLineWidth(0.3);
  doc.rect(boxX, headerTop, boxW, boxH, 'FD');

  doc.setFillColor(...tonePalette.accent);
  doc.rect(boxX, headerTop, boxW, 1.2, 'F');

  doc.setFont(FONT, 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(...COLORS.slate500);
  doc.text(pdfText(refLabel).toUpperCase(), boxX + 4, headerTop + 5.8);

  const cleanRef = pdfText(refValue);
  doc.setFont(FONT, 'bold');
  let refSize = 11;
  doc.setFontSize(refSize);
  while (doc.getTextWidth(cleanRef) > boxW - 8 && refSize > 8) {
    refSize -= 0.5;
    doc.setFontSize(refSize);
  }
  doc.setTextColor(...COLORS.ink);
  doc.text(cleanRef, boxX + 4, headerTop + 12);

  // Status badge inside reference card
  const pillLabel = pdfText(statusText).toUpperCase();
  doc.setFont(FONT, 'bold');
  doc.setFontSize(6.8);
  const pillW = Math.min(boxW - 8, doc.getTextWidth(pillLabel) + 6);
  const pillX = boxX + 4;
  const pillY = headerTop + 15.2;

  doc.setFillColor(...tonePalette.bg);
  doc.setDrawColor(...tonePalette.border);
  doc.setLineWidth(0.25);
  doc.rect(pillX, pillY, pillW, 5.2, 'FD');
  doc.setTextColor(...tonePalette.text);
  doc.text(pillLabel, pillX + pillW / 2, pillY + 3.6, { align: 'center' });

  const dividerY = Math.max(leftBottom, headerTop + boxH) + 4;
  doc.setDrawColor(...COLORS.borderSoft);
  doc.setLineWidth(0.35);
  doc.line(MARGIN, dividerY, MARGIN + CONTENT_W, dividerY);

  return dividerY + 5;
}

function drawSectionHeading(doc, y, numberText, label) {
  y = ensureSpace(doc, y, 22);

  doc.setFont(FONT, 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.teal);
  doc.text(pdfText(numberText), MARGIN, y + 3.4);

  const numW = doc.getTextWidth(pdfText(numberText));
  doc.setTextColor(...COLORS.ink);
  doc.text(pdfText(label).toUpperCase(), MARGIN + numW + 2.5, y + 3.4);

  doc.setDrawColor(...COLORS.borderSoft);
  doc.setLineWidth(0.3);
  doc.line(MARGIN, y + 5, MARGIN + CONTENT_W, y + 5);

  return y + 7.5;
}

function drawMetadataLedger(doc, startY, pairs) {
  const body = [];
  for (let i = 0; i < pairs.length; i += 2) {
    const [k1, v1] = pairs[i] || ['', ''];
    const [k2, v2] = pairs[i + 1] || ['', ''];
    body.push([
      pdfText(k1),
      pdfText(v1) || '-',
      k2 ? pdfText(k2) : '',
      k2 ? pdfText(v2) || '-' : '',
    ]);
  }

  autoTable(doc, {
    startY,
    margin: { left: MARGIN, right: MARGIN, bottom: 19 },
    tableWidth: CONTENT_W,
    theme: 'grid',
    body,
    styles: {
      font: FONT,
      fontSize: 8.1,
      cellPadding: { top: 2, right: 2.8, bottom: 2, left: 2.8 },
      lineColor: COLORS.borderSoft,
      lineWidth: 0.25,
      valign: 'middle',
      overflow: 'linebreak',
    },
    columnStyles: {
      0: {
        cellWidth: 31,
        fillColor: COLORS.surface,
        textColor: COLORS.slate700,
        fontStyle: 'bold',
        fontSize: 7.6,
      },
      1: {
        cellWidth: 60,
        fillColor: COLORS.white,
        textColor: COLORS.ink,
        fontStyle: 'normal',
      },
      2: {
        cellWidth: 31,
        fillColor: COLORS.surface,
        textColor: COLORS.slate700,
        fontStyle: 'bold',
        fontSize: 7.6,
      },
      3: {
        cellWidth: 60,
        fillColor: COLORS.white,
        textColor: COLORS.ink,
        fontStyle: 'normal',
      },
    },
  });

  return (doc.lastAutoTable?.finalY || startY) + 4.5;
}

function drawKpiStrip(doc, y, cards) {
  const cardH = 15.5;
  y = ensureSpace(doc, y, cardH + 4);
  const gap = 3;
  const count = cards.length;
  const cardW = (CONTENT_W - gap * (count - 1)) / count;

  cards.forEach((card, idx) => {
    const x = MARGIN + idx * (cardW + gap);
    const palette = getTonePalette(card.tone);

    doc.setFillColor(...COLORS.white);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.3);
    doc.rect(x, y, cardW, cardH, 'FD');

    // Clean top color rule instead of heavy tinted block
    doc.setFillColor(...palette.accent);
    doc.rect(x, y, cardW, 1.2, 'F');

    doc.setFont(FONT, 'bold');
    doc.setFontSize(6.7);
    doc.setTextColor(...COLORS.slate500);
    doc.text(pdfText(card.label).toUpperCase(), x + 3.2, y + 5.6);

    doc.setFont(FONT, 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(...palette.text);
    doc.text(pdfText(card.value), x + 3.2, y + 12.2);
  });

  return y + cardH + 4.5;
}

function drawSignatureBoxes(doc, y, leftSign, rightSign) {
  const boxH = 21.5;
  y = ensureSpace(doc, y, boxH + 3);
  const gap = 5;
  const boxW = (CONTENT_W - gap) / 2;

  [
    { x: MARGIN, ...leftSign },
    { x: MARGIN + boxW + gap, ...rightSign },
  ].forEach((box) => {
    doc.setFillColor(...COLORS.white);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.3);
    doc.rect(box.x, y, boxW, boxH, 'FD');

    doc.setFillColor(...COLORS.headBg);
    doc.rect(box.x, y, boxW, 5.8, 'FD');

    doc.setFont(FONT, 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...COLORS.slate700);
    doc.text(pdfText(box.role).toUpperCase(), box.x + 3.5, y + 4);

    doc.setFont(FONT, 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...COLORS.ink);
    const nameLines = doc.splitTextToSize(pdfText(box.name), boxW - 7);
    doc.text(nameLines[0] || '-', box.x + 3.5, y + 12);

    doc.setFont(FONT, 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.slate500);
    doc.text(pdfText(box.time), box.x + 3.5, y + 17.5);
  });

  return y + boxH + 3;
}

function addPageFooters(doc, recordLabel) {
  const totalPages = doc.getNumberOfPages();
  const stamp = formatDateTime(new Date().toISOString());

  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    const footY = PAGE_H - 9;
    doc.setDrawColor(...COLORS.borderSoft);
    doc.setLineWidth(0.3);
    doc.line(MARGIN, footY - 4, MARGIN + CONTENT_W, footY - 4);

    doc.setFont(FONT, 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.slate500);
    doc.text(
      `ikin QMS  |  ${pdfText(recordLabel)}  |  Generated ${stamp}`,
      MARGIN,
      footY
    );
    doc.text(`Page ${p} of ${totalPages}`, MARGIN + CONTENT_W, footY, { align: 'right' });
  }
}

const CLEAN_HEAD_STYLE = {
  font: FONT,
  fillColor: COLORS.headBg,
  textColor: COLORS.ink,
  fontStyle: 'bold',
  fontSize: 7.8,
  cellPadding: { top: 2.6, right: 2.6, bottom: 2.6, left: 2.6 },
  lineColor: COLORS.border,
  lineWidth: 0.25,
  valign: 'middle',
};

const CLEAN_BODY_STYLE = {
  font: FONT,
  fontSize: 8,
  cellPadding: { top: 2.6, right: 2.6, bottom: 2.6, left: 2.6 },
  textColor: COLORS.ink,
  lineColor: COLORS.borderSoft,
  lineWidth: 0.25,
  valign: 'top',
  overflow: 'linebreak',
};

function drawRejectionsTable(doc, startY, rejections, emptyText) {
  autoTable(doc, {
    startY,
    margin: { left: MARGIN, right: MARGIN, bottom: 19 },
    tableWidth: CONTENT_W,
    theme: 'grid',
    head: [['#', 'Rejected Qty', 'Reason for Rejection', 'Observed Measurement']],
    body:
      Array.isArray(rejections) && rejections.length > 0
        ? rejections.map((r, idx) => [
            String(idx + 1).padStart(2, '0'),
            `${r.qty ?? 0} pcs`,
            pdfText(r.reason || '-'),
            pdfText(r.observedMeasurement || '-'),
          ])
        : [['-', '-', emptyText, '-']],
    headStyles: CLEAN_HEAD_STYLE,
    styles: CLEAN_BODY_STYLE,
    alternateRowStyles: { fillColor: COLORS.surface },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center', textColor: COLORS.slate500 },
      1: { cellWidth: 26, halign: 'center', fontStyle: 'bold', textColor: COLORS.failText },
      2: { cellWidth: 88 },
      3: { cellWidth: 58 },
    },
  });
  return (doc.lastAutoTable?.finalY || startY) + 4.5;
}

function drawCapaTable(doc, startY, record) {
  const activities = getSavedCapaActivities(record);
  const hasLinks = activities.some((a) => Boolean(a.rejectionReason));

  autoTable(doc, {
    startY,
    margin: { left: MARGIN, right: MARGIN, bottom: 17 },
    tableWidth: CONTENT_W,
    theme: 'grid',
    head: [
      hasLinks
        ? ['#', 'Rejection / Scope', 'Root Cause', 'Corrective Action', 'Preventive Action']
        : ['#', 'Root Cause', 'Corrective Action', 'Preventive Action'],
    ],
    body:
      activities.length > 0
        ? activities.map((item, idx) =>
            hasLinks
              ? [
                  String(idx + 1).padStart(2, '0'),
                  pdfText(item.rejectionReason || 'General'),
                  pdfText(item.rootCause || '-'),
                  pdfText(item.correctiveAction || '-'),
                  pdfText(item.preventiveAction || '-'),
                ]
              : [
                  String(idx + 1).padStart(2, '0'),
                  pdfText(item.rootCause || '-'),
                  pdfText(item.correctiveAction || '-'),
                  pdfText(item.preventiveAction || '-'),
                ]
          )
        : [hasLinks ? ['-', '-', '-', '-', '-'] : ['-', '-', '-', '-']],
    headStyles: CLEAN_HEAD_STYLE,
    styles: CLEAN_BODY_STYLE,
    bodyStyles: { minCellHeight: 11.5 },
    columnStyles: hasLinks
      ? {
          0: { cellWidth: 9, halign: 'center', textColor: COLORS.slate500 },
          1: { cellWidth: 35 },
          2: { cellWidth: 46 },
          3: { cellWidth: 48 },
          4: { cellWidth: 44 },
        }
      : {
          0: { cellWidth: 9, halign: 'center', textColor: COLORS.slate500 },
          1: { cellWidth: 57 },
          2: { cellWidth: 60 },
          3: { cellWidth: 56 },
        },
  });
  return (doc.lastAutoTable?.finalY || startY) + 4.5;
}

function drawTwoColumnNotesTable(doc, startY, leftHeading, rightHeading, leftText, rightText) {
  autoTable(doc, {
    startY,
    margin: { left: MARGIN, right: MARGIN, bottom: 17 },
    tableWidth: CONTENT_W,
    theme: 'grid',
    head: [[leftHeading, rightHeading]],
    body: [[pdfText(leftText), pdfText(rightText)]],
    headStyles: CLEAN_HEAD_STYLE,
    styles: CLEAN_BODY_STYLE,
    bodyStyles: { minCellHeight: 11.5 },
    columnStyles: {
      0: { cellWidth: CONTENT_W / 2 },
      1: { cellWidth: CONTENT_W / 2 },
    },
  });
  return (doc.lastAutoTable?.finalY || startY) + 4.5;
}

export function downloadIirPdfReport(task, overrides = null) {
  if (!task) return;
  const savedReport = task.iirReport || {};
  const details = task.details || {};
  const checks = overrides?.checks ?? savedReport.checks ?? [];
  const inspectionDate =
    overrides?.inspectionDate ?? savedReport.inspectionDate ?? new Date().toISOString().slice(0, 10);
  const receivedQty = Number(details.receivedQty || details.sampleQty || savedReport.receivedQty || 0);
  const sampledQty = Number(overrides?.sampledQty ?? savedReport.sampledQty ?? 0);
  const acceptedQty = Number(overrides?.acceptedQty ?? savedReport.acceptedQty ?? 0);
  const rejectedQty = Number(overrides?.rejectedQty ?? savedReport.rejectedQty ?? 0);
  const disposition = overrides?.disposition ?? savedReport.disposition ?? 'Accepted';
  const ncrNumber = overrides?.ncrNumber ?? savedReport.ncrNumber ?? '';
  const rejections = overrides?.rejections ?? savedReport.rejections ?? [];
  const remarks = overrides?.remarks ?? savedReport.remarks ?? '';
  const managerReviewNotes =
    overrides?.managerReviewNotes ?? savedReport.managerReviewNotes ?? '';

  const denom = receivedQty > 0 ? receivedQty : sampledQty;
  const acceptanceRate =
    denom > 0 ? `${Math.min(100, Math.max(0, Math.round((acceptedQty / denom) * 100)))}%` : '-';

  const statusText =
    task.status === 'Complete'
      ? savedReport.grnClosed
        ? 'Approved & GRN Closed'
        : 'Approved & Completed'
      : task.status === 'Review'
        ? 'In QC Manager Review'
        : task.status || 'In Progress';
  const statusTone =
    task.status === 'Complete' ? 'pass' : task.status === 'Review' ? 'warn' : 'neutral';

  const docCode =
    task.category === 'Device Inspection'
      ? 'FIR'
      : task.category === 'Vendor-line Inspection'
        ? 'VIR'
        : 'IIR';
  const reportName =
    docCode === 'FIR'
      ? 'Final / Device Inspection Report'
      : docCode === 'VIR'
        ? 'Vendor-line Inspection Report'
        : 'Incoming Inspection Report';

  const doc = createReportDoc();

  let y = drawDocumentHeader(doc, {
    kicker: `ikin QMS  |  ${reportName}`,
    title: task.title || reportName,
    subtitle: `Task Code: ${task.taskCode || '-'}  |  Accepted Lot Inspection Record`,
    refLabel: `${docCode} Reference`,
    refValue: task.iirNumber || 'Pending Acceptance',
    statusText,
    statusTone,
  });

  y = drawSectionHeading(doc, y, '01.', 'Document Details & Lot Traceability');
  y = drawMetadataLedger(doc, y, [
    ['Category', task.category || '-'],
    ['Sub-Category', task.subCategory || '-'],
    ['Part / Assembly', details.partName || details.assemblyName || details.deviceModel || '-'],
    ['Part / Serial #', details.partNumber || details.serialNumber || '-'],
    ['Vendor / Supplier', details.vendorName || details.supplierName || '-'],
    ['GRN / PO / Lot', details.grnNumber || details.poOrGrnNumber || details.lotNumber || '-'],
    ['Inspection Date', inspectionDate || '-'],
    ['Linked NCR / DRN', [ncrNumber, savedReport.drnNumber].filter(Boolean).join(' | ') || 'None'],
  ]);

  y = drawSectionHeading(doc, y, '02.', 'Accepted & Lot Quantity Summary');
  y = drawKpiStrip(doc, y, [
    { label: 'Received Qty', value: receivedQty || '-', tone: 'neutral' },
    { label: 'Sampled Qty', value: sampledQty || 0, tone: 'neutral' },
    { label: 'Accepted (IIR)', value: acceptedQty, tone: 'pass' },
    { label: 'Rejected (NCR)', value: rejectedQty, tone: rejectedQty > 0 ? 'fail' : 'neutral' },
    {
      label: 'Acceptance Rate',
      value: acceptanceRate,
      tone: rejectedQty > 0 ? 'warn' : 'pass',
    },
  ]);

  const validChecks = checks.filter((c) => String(c?.parameter || '').trim());
  const isCheckpointsMode =
    CHECKPOINT_SUBCATEGORIES.includes(task.subCategory) ||
    (validChecks.length > 0 &&
      validChecks.some((c) => Number(c?.testedQty) > 0) &&
      !validChecks.some((c) => Array.isArray(c?.samples) && c.samples.some((s) => String(s || '').trim())));

  y = drawSectionHeading(
    doc,
    y,
    '03.',
    isCheckpointsMode
      ? `Check Points & Quantity Verification (${disposition})`
      : `Inspection Parameters & Measurements (${disposition})`
  );

  if (isCheckpointsMode) {
    const checkpointRows = validChecks.map((row, idx) => {
      const isNa = (row.result || 'Pass') === 'N/A';
      return [
        String(idx + 1).padStart(2, '0'),
        pdfText(row.parameter),
        isNa ? '-' : String(Number(row.testedQty || 0)),
        pdfText(row.result || 'Pass').toUpperCase(),
        isNa ? '-' : String(Number(row.passedQty || 0)),
        isNa ? '-' : String(Number(row.rejectedQty || 0)),
      ];
    });

    autoTable(doc, {
      startY: y,
      margin: { left: MARGIN, right: MARGIN, bottom: 19 },
      tableWidth: CONTENT_W,
      theme: 'grid',
      showHead: 'everyPage',
      head: [['#', 'Check Points', 'Tested QTY', 'Result', 'Passed QTY', 'Rejected QTY']],
      body:
        checkpointRows.length > 0
          ? checkpointRows
          : [['-', 'No check points recorded.', '-', '-', '-', '-']],
      headStyles: CLEAN_HEAD_STYLE,
      styles: {
        ...CLEAN_BODY_STYLE,
        fontSize: 8,
      },
      alternateRowStyles: {
        fillColor: COLORS.surface,
      },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center', textColor: COLORS.slate500 },
        1: { cellWidth: 84, fontStyle: 'bold' },
        2: { cellWidth: 24, halign: 'right' },
        3: { cellWidth: 18, halign: 'center', fontStyle: 'bold', valign: 'middle' },
        4: { cellWidth: 24, halign: 'right' },
        5: { cellWidth: 24, halign: 'right' },
      },
      didParseCell(data) {
        if (data.section !== 'body') return;
        if (data.column.index === 3) {
          const res = String(data.cell.raw || '').toLowerCase();
          if (res === 'pass') {
            data.cell.styles.fillColor = COLORS.passBg;
            data.cell.styles.textColor = COLORS.passText;
          } else if (res === 'fail') {
            data.cell.styles.fillColor = COLORS.failBg;
            data.cell.styles.textColor = COLORS.failText;
          }
        }
        if (data.column.index === 5) {
          const rejVal = Number(data.cell.raw || 0);
          if (Number.isFinite(rejVal) && rejVal > 0) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.textColor = COLORS.failText;
          }
        }
      },
    });
  } else {
    const paramRows = validChecks.map((row, idx) => {
      const calc = computeRowSummary(row, savedReport.sampleCount || 1);
      return [
        String(idx + 1).padStart(2, '0'),
        pdfText(row.parameter),
        calc.specBlock,
        pdfText(row.instrument || '-'),
        calc.readingsText,
        calc.avgText,
        pdfText(row.result || 'Pass').toUpperCase(),
      ];
    });

    autoTable(doc, {
      startY: y,
      margin: { left: MARGIN, right: MARGIN, bottom: 19 },
      tableWidth: CONTENT_W,
      theme: 'grid',
      showHead: 'everyPage',
      head: [
        ['#', 'Parameter', 'Specification & Limits', 'Instrument', 'Sample Readings', 'Avg', 'Result'],
      ],
      body:
        paramRows.length > 0
          ? paramRows
          : [['-', 'No parameter measurements recorded.', '-', '-', '-', '-', '-']],
      headStyles: CLEAN_HEAD_STYLE,
      styles: {
        ...CLEAN_BODY_STYLE,
        fontSize: 7.7,
      },
      alternateRowStyles: {
        fillColor: COLORS.surface,
      },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center', textColor: COLORS.slate500 },
        1: { cellWidth: 32, fontStyle: 'bold' },
        2: { cellWidth: 34 },
        3: { cellWidth: 23 },
        4: { cellWidth: 53 },
        5: { cellWidth: 17, halign: 'right' },
        6: { cellWidth: 15, halign: 'center', fontStyle: 'bold', valign: 'middle' },
      },
      didParseCell(data) {
        if (data.section === 'body' && data.column.index === 6) {
          const res = String(data.cell.raw || '').toLowerCase();
          if (res === 'pass') {
            data.cell.styles.fillColor = COLORS.passBg;
            data.cell.styles.textColor = COLORS.passText;
          } else if (res === 'fail') {
            data.cell.styles.fillColor = COLORS.failBg;
            data.cell.styles.textColor = COLORS.failText;
          }
        }
      },
    });
  }

  y = (doc.lastAutoTable?.finalY || y) + 4.5;

  let nextSection = 4;
  if (Array.isArray(rejections) && rejections.length > 0) {
    y = drawSectionHeading(
      doc,
      y,
      `0${nextSection}.`,
      `Rejection Breakdown (Linked NCR: ${ncrNumber || 'Auto-Generated'})`
    );
    nextSection += 1;
    y = drawRejectionsTable(doc, y, rejections, 'No itemized rejection reasons recorded.');
  }

  y = drawSectionHeading(doc, y, `0${nextSection}.`, 'Remarks & QC Manager Review Notes');
  y = drawTwoColumnNotesTable(
    doc,
    y,
    'Inspector Remarks',
    'QC Manager Review Notes',
    remarks || 'None',
    managerReviewNotes ||
      (task.status === 'Complete'
        ? 'Approved without additional comments.'
        : 'Awaiting QC Manager review.')
  );

  const inspectorName =
    savedReport.inspectorCompletedByName ||
    savedReport.submittedForReviewByName ||
    task.assignedTo ||
    'Unassigned';
  const inspectorTime = formatDateTime(
    savedReport.inspectorCompletedAt || savedReport.submittedForReviewAt || savedReport.updatedAt
  );
  const managerName =
    savedReport.reviewedByName || savedReport.completedByName || 'Pending QC Manager';
  const managerTime = formatDateTime(savedReport.reviewedAt || savedReport.completedAt);

  drawSignatureBoxes(
    doc,
    y,
    {
      role: 'Inspected & Completed By (QC Inspector)',
      name: inspectorName,
      time: inspectorTime,
    },
    {
      role: 'Reviewed & Approved By (QC Manager)',
      name: managerName,
      time: managerTime,
    }
  );

  const refKey = pdfText(task.iirNumber || task.taskCode || `${docCode}_Draft`);
  addPageFooters(doc, `${docCode} Reference: ${refKey}`);
  const safeFileName = refKey.replace(/[\\/:*?"<>|\s]+/g, '_');
  doc.save(`${safeFileName}_${docCode}_Report.pdf`);
}

export function downloadNcrPdfReport(ncr) {
  if (!ncr) return;

  const isClosed =
    ncr.grnClosed ||
    [
      'DRN Issued',
      'Conditionally Approved',
      'Accepted with Deviation',
      'Approved',
      'Closed',
    ].includes(ncr.status);
  const statusTone =
    ncr.status === 'DRN Issued' ? 'fail' : isClosed ? 'pass' : 'warn';

  const doc = createReportDoc();

  let y = drawDocumentHeader(doc, {
    kicker: 'ikin QMS  |  Non-Conformance Report',
    title: ncr.title || 'Non-Conformance Report',
    subtitle: `Linked IIR: ${ncr.iirNumber || '-'}  |  Task: ${ncr.taskCode || '-'}`,
    refLabel: 'NCR Reference',
    refValue: ncr.ncrNumber || 'NCR',
    statusText: ncr.status === 'Review' ? 'QC Manager Review' : ncr.status || 'Open',
    statusTone,
  });

  y = drawSectionHeading(doc, y, '01.', 'Non-Conformance Metadata & Traceability');
  y = drawMetadataLedger(doc, y, [
    ['Category', ncr.category || '-'],
    ['Sub-Category', ncr.subCategory || '-'],
    ['Part / Assembly', ncr.partName || '-'],
    ['Part / Serial #', ncr.partNumber || '-'],
    ['Vendor / Supplier', ncr.vendorName || '-'],
    ['GRN / Lot', ncr.grnNumber || '-'],
    ['DRN / Deviation Ref', ncr.drnNumber || ncr.deviationRef || '-'],
    ['GRN Status', ncr.grnClosed ? 'Closed' : 'Open (In Review)'],
  ]);

  y = drawSectionHeading(doc, y, '02.', 'Lot & Rejected Quantity Summary');
  y = drawKpiStrip(doc, y, [
    { label: 'Received Qty', value: ncr.receivedQty ?? 0, tone: 'neutral' },
    { label: 'Sampled Qty', value: ncr.sampledQty ?? 0, tone: 'neutral' },
    { label: 'Accepted (IIR)', value: ncr.acceptedQty ?? 0, tone: 'pass' },
    { label: 'Rejected (NCR)', value: ncr.rejectedQty ?? 0, tone: 'fail' },
  ]);

  y = drawSectionHeading(doc, y, '03.', 'Itemized Rejection Reasons');
  y = drawRejectionsTable(doc, y, ncr.rejections, 'No itemized rejection reasons recorded.');

  let nextSection = 4;
  const hasCapa = getSavedCapaActivities(ncr).length > 0;
  if (hasCapa) {
    y = drawSectionHeading(doc, y, `0${nextSection}.`, 'CAPA (Corrective & Preventive Action)');
    nextSection += 1;
    y = drawCapaTable(doc, y, ncr);
  }

  y = drawSectionHeading(doc, y, `0${nextSection}.`, 'Inspector Remarks & QC Manager Decision');
  y = drawTwoColumnNotesTable(
    doc,
    y,
    'Inspector Remarks',
    'QC Manager Decision & Notes',
    ncr.remarks || 'None',
    [ncr.managerDecision, ncr.managerNotes].filter(Boolean).join(' - ') ||
      'Awaiting QC Manager decision.'
  );

  drawSignatureBoxes(
    doc,
    y,
    {
      role: 'NCR Raised By (QC Inspector)',
      name: ncr.createdByName || ncr.createdBy || 'QC Inspector',
      time: formatDateTime(ncr.createdAt),
    },
    {
      role: 'QC Manager Disposition & GRN Sign-Off',
      name: ncr.reviewedByName || 'Pending QC Manager',
      time: formatDateTime(ncr.reviewedAt),
    }
  );

  const ncrKey = pdfText(ncr.ncrNumber || 'NCR_Report');
  addPageFooters(doc, `NCR Reference: ${ncrKey}`);
  const safeFileName = ncrKey.replace(/[\\/:*?"<>|\s]+/g, '_');
  doc.save(`${safeFileName}_NCR_Report.pdf`);
}

export function downloadDrnPdfReport(drn) {
  if (!drn) return;
  const drnRef = drn.drnNumber || drn.ncrNumber || 'DRN_Report';
  const doc = createReportDoc();

  let y = drawDocumentHeader(doc, {
    kicker: 'ikin QMS  |  Discrepant / Rejection Note',
    title: (drn.title || 'Material Rejection Note').replace(/^NCR\s*[—-]\s*/i, 'DRN - '),
    subtitle: `Linked NCR: ${drn.ncrNumber || '-'}  |  Linked IIR: ${drn.iirNumber || '-'}  |  Task: ${drn.taskCode || '-'}`,
    refLabel: 'DRN Reference',
    refValue: drnRef,
    statusText: drn.grnClosed ? 'DRN Issued | GRN Closed' : 'DRN Issued',
    statusTone: 'fail',
  });

  y = drawSectionHeading(doc, y, '01.', 'Rejection Note Metadata & Traceability');
  y = drawMetadataLedger(doc, y, [
    ['Category', drn.category || '-'],
    ['Sub-Category', drn.subCategory || '-'],
    ['Part / Assembly', drn.partName || '-'],
    ['Part / Serial #', drn.partNumber || '-'],
    ['Vendor / Supplier', drn.vendorName || '-'],
    ['GRN / Lot', drn.grnNumber || '-'],
    ['Linked NCR', drn.ncrNumber || '-'],
    ['GRN Status', drn.grnClosed ? 'Closed' : 'Open'],
  ]);

  y = drawSectionHeading(doc, y, '02.', 'Lot & Rejected Quantity Summary');
  y = drawKpiStrip(doc, y, [
    { label: 'Received Qty', value: drn.receivedQty ?? 0, tone: 'neutral' },
    { label: 'Sampled Qty', value: drn.sampledQty ?? 0, tone: 'neutral' },
    { label: 'Accepted (IIR)', value: drn.acceptedQty ?? 0, tone: 'pass' },
    { label: 'Rejected (DRN)', value: drn.rejectedQty ?? 0, tone: 'fail' },
  ]);

  y = drawSectionHeading(doc, y, '03.', 'Rejected Material Reasons');
  y = drawRejectionsTable(doc, y, drn.rejections, 'No defect reasons attached.');

  y = drawSectionHeading(doc, y, '04.', 'CAPA (Corrective & Preventive Action)');
  y = drawCapaTable(doc, y, drn);

  y = drawSectionHeading(doc, y, '05.', 'Remarks & QC Manager DRN Authorization');
  y = drawTwoColumnNotesTable(
    doc,
    y,
    'Inspector Remarks',
    'QC Manager DRN Notes',
    drn.remarks || 'None',
    [drn.managerDecision, drn.managerNotes].filter(Boolean).join(' - ') || 'DRN Issued'
  );

  drawSignatureBoxes(
    doc,
    y,
    {
      role: 'NCR Raised By (QC Inspector)',
      name: drn.createdByName || drn.createdBy || 'QC Inspector',
      time: formatDateTime(drn.createdAt),
    },
    {
      role: 'DRN Issued & GRN Closed By (QC Manager)',
      name: drn.reviewedByName || 'QC Manager',
      time: formatDateTime(drn.grnClosedAt || drn.reviewedAt),
    }
  );

  const key = pdfText(drnRef);
  addPageFooters(doc, `DRN Reference: ${key}`);
  const safeFileName = key.replace(/[\\/:*?"<>|\s]+/g, '_');
  doc.save(`${safeFileName}_DRN_Report.pdf`);
}
