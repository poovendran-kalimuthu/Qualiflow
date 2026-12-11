import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { IKIN_LOGO_DATA_URI } from './brandLogo.js';
import { getSavedCapaActivities } from './capaHelpers.js';
import { getConditionalApprovalSummary } from './conditionalApprovalHelpers.js';
import { deliverPdfReport } from './pdfPreviewBus.js';

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 12;
const CONTENT_W = PAGE_W - MARGIN * 2; // 186mm edge-to-edge ruled frame
const BOTTOM_LIMIT = PAGE_H - 16;

const COLORS = {
  ink: [15, 23, 42],
  slate700: [51, 65, 85],
  slate500: [100, 116, 139],
  frame: [51, 65, 85],
  frameDark: [30, 41, 59],
  navyBrand: [12, 74, 110],
  purpleTitle: [88, 28, 135],
  teal: [14, 116, 144],
  stoneBanner: [226, 221, 202],
  stoneDark: [212, 206, 184],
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

function formatShortDate(val) {
  if (!val) return '-';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(val).trim())) {
    const [y, m, d] = String(val).trim().split('-');
    return `${d}/${m}/${y}`;
  }
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return pdfText(val) || '-';
  return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(
    2,
    '0'
  )}/${dt.getFullYear()}`;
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
    border: COLORS.frame,
    text: COLORS.ink,
    accent: COLORS.navyBrand,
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
    return 14;
  }
  return y;
}

/**
 * Controlled Engineering QMS Header + Shaded Banner Bar (inspired by formal ISO/QMS inspection sheets)
 */
function drawControlledQmsHeader(
  doc,
  {
    bannerTitle,
    titleLine,
    subTitleLine,
    formatNo,
    docRef,
    reportDate,
    statusText,
    statusTone,
    hideSubStrip = true,
  }
) {
  const topY = 10;
  const logoColW = 20;
  const rightColW = 66;
  const midColW = CONTENT_W - logoColW - rightColW; // 100mm
  const hdrH = 19.5;

  // Row 1: Outer controlled document table frame (3 columns, right column split into 3 ruled rows)
  doc.setDrawColor(...COLORS.frameDark);
  doc.setLineWidth(0.32);

  // Left logo box
  doc.setFillColor(...COLORS.white);
  doc.rect(MARGIN, topY, logoColW, hdrH, 'FD');
  try {
    doc.addImage(IKIN_LOGO_DATA_URI, 'PNG', MARGIN + 3.2, topY + 2.8, 13.6, 13.6);
  } catch {
    doc.setFont(FONT, 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...COLORS.navyBrand);
    doc.text('IKIN', MARGIN + logoColW / 2, topY + 11, { align: 'center' });
  }

  // Middle company + system + title box
  const midX = MARGIN + logoColW;
  doc.setFillColor(...COLORS.white);
  doc.rect(midX, topY, midColW, hdrH, 'FD');

  doc.setFont(FONT, 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.navyBrand);
  doc.text('SECTORQUBE TECHNOLABS PVT. LTD.', midX + 3, topY + 4.8);

  doc.setFont(FONT, 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.slate700);
  doc.text('QUALITY CONTROL & ASSURANCE DEPARTMENT  |  IKIN QMS', midX + 3, topY + 9.2);

  doc.setFont(FONT, 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...COLORS.purpleTitle);
  const titleText = pdfText(`Title: ${titleLine}`);
  const fittedTitle = doc.splitTextToSize(titleText, midColW - 6);
  doc.text(fittedTitle[0] || titleText, midX + 3, topY + 15.6);

  // Right subdivided control box (3 equal rows: 6.5mm each)
  const rightX = midX + midColW;
  const subRowH = hdrH / 3;
  const tonePalette = getTonePalette(statusTone);

  // Subrow 1: Quality Management System
  doc.setFillColor(...COLORS.white);
  doc.rect(rightX, topY, rightColW, subRowH, 'FD');
  doc.setFont(FONT, 'bolditalic');
  doc.setFontSize(8.1);
  doc.setTextColor(...COLORS.teal);
  doc.text('Quality Management System', rightX + 2.5, topY + 4.4);

  // Subrow 2: Doc / Ref Number
  const row2Y = topY + subRowH;
  doc.setFillColor(...COLORS.surface);
  doc.rect(rightX, row2Y, rightColW, subRowH, 'FD');
  doc.setFont(FONT, 'bold');
  const docNoStr = pdfText(`Doc. No.: ${docRef}`);
  let docNoSize = 7.6;
  doc.setFontSize(docNoSize);
  while (doc.getTextWidth(docNoStr) > rightColW - 5 && docNoSize > 6) {
    docNoSize -= 0.3;
    doc.setFontSize(docNoSize);
  }
  doc.setTextColor(...COLORS.navyBrand);
  doc.text(docNoStr, rightX + 2.5, row2Y + 4.4);

  // Subrow 3: Revision + Status
  const row3Y = topY + subRowH * 2;
  doc.setFillColor(...COLORS.white);
  doc.rect(rightX, row3Y, rightColW, subRowH, 'FD');
  doc.setFont(FONT, 'bold');
  doc.setFontSize(7.1);
  doc.setTextColor(...COLORS.ink);
  const datePart = pdfText(`Date: ${formatShortDate(reportDate)}`);
  doc.text(datePart, rightX + 2.5, row3Y + 4.4);
  const maxStatusW = rightColW - doc.getTextWidth(datePart) - 6.5;
  const statusStr = pdfText(statusText).toUpperCase();
  let stSize = 6.9;
  doc.setFontSize(stSize);
  while (doc.getTextWidth(statusStr) > maxStatusW && stSize > 5.4) {
    stSize -= 0.3;
    doc.setFontSize(stSize);
  }
  doc.setTextColor(...tonePalette.text);
  doc.text(statusStr, rightX + rightColW - 2.5, row3Y + 4.4, {
    align: 'right',
  });

  // Row 2: Warm Stone Shaded Title Banner (exact QMS sheet banner style)
  const bannerY = topY + hdrH + 2.2;
  const bannerH = 9.5;

  doc.setFillColor(...COLORS.stoneBanner);
  doc.setDrawColor(...COLORS.frameDark);
  doc.setLineWidth(0.32);
  doc.rect(MARGIN, bannerY, CONTENT_W, bannerH, 'FD');

  // Left emblem cell inside stone banner
  doc.setFillColor(...COLORS.stoneDark);
  doc.rect(MARGIN, bannerY, logoColW, bannerH, 'FD');
  doc.setFont(FONT, 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...COLORS.ink);
  doc.text(pdfText(formatNo || 'QMS'), MARGIN + logoColW / 2, bannerY + 6.2, { align: 'center' });

  // Main centered banner heading
  doc.setFont(FONT, 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...COLORS.ink);
  doc.text(pdfText(bannerTitle), midX + (CONTENT_W - logoColW) / 2, bannerY + 6.3, {
    align: 'center',
  });

  if (hideSubStrip) {
    return bannerY + bannerH + 2.5;
  }

  // Row 3: Thin white ruled sub-strip for Subject & Subtitle
  const subStripY = bannerY + bannerH;
  const subStripH = 5.6;
  doc.setFillColor(...COLORS.white);
  doc.setDrawColor(...COLORS.frameDark);
  doc.setLineWidth(0.28);
  doc.rect(MARGIN, subStripY, CONTENT_W, subStripH, 'FD');

  doc.setFont(FONT, 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(...COLORS.slate700);
  doc.text(pdfText(subTitleLine), MARGIN + 2.8, subStripY + 3.9);

  doc.setFont(FONT, 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(...COLORS.slate500);
  doc.text(pdfText(`Format Ref: ${formatNo}`), MARGIN + CONTENT_W - 2.8, subStripY + 3.9, {
    align: 'right',
  });

  return subStripY + subStripH + 2.5;
}

function drawSectionBanner(doc, y, numberText, label) {
  y = ensureSpace(doc, y, 16);
  const barH = 6.4;

  doc.setFillColor(...COLORS.headBg);
  doc.setDrawColor(...COLORS.frameDark);
  doc.setLineWidth(0.28);
  doc.rect(MARGIN, y, CONTENT_W, barH, 'FD');

  doc.setFillColor(...COLORS.navyBrand);
  doc.rect(MARGIN, y, 2, barH, 'F');

  doc.setFont(FONT, 'bold');
  doc.setFontSize(8.1);
  doc.setTextColor(...COLORS.ink);
  doc.text(`${pdfText(numberText)} ${pdfText(label).toUpperCase()}`, MARGIN + 4.5, y + 4.4);

  return y + barH;
}

function drawMetadataFormGrid(doc, startY, pairs) {
  const body = [];
  for (let i = 0; i < pairs.length; i += 2) {
    const [k1, v1] = pairs[i] || ['', ''];
    const [k2, v2] = pairs[i + 1] || ['', ''];
    body.push([
      `${pdfText(k1)}:`,
      pdfText(v1) || '-',
      k2 ? `${pdfText(k2)}:` : '',
      k2 ? pdfText(v2) || '-' : '',
    ]);
  }

  autoTable(doc, {
    startY,
    margin: { left: MARGIN, right: MARGIN, bottom: 18 },
    tableWidth: CONTENT_W,
    theme: 'grid',
    body,
    styles: {
      font: FONT,
      fontSize: 8,
      cellPadding: { top: 2.1, right: 2.6, bottom: 2.1, left: 2.6 },
      lineColor: COLORS.frame,
      lineWidth: 0.26,
      valign: 'middle',
      overflow: 'linebreak',
    },
    columnStyles: {
      0: {
        cellWidth: 33,
        fillColor: COLORS.surface,
        textColor: COLORS.ink,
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
        cellWidth: 33,
        fillColor: COLORS.surface,
        textColor: COLORS.ink,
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

  return (doc.lastAutoTable?.finalY || startY) + 2.5;
}

function drawQuantityRuledStrip(doc, startY, cards) {
  const count = cards.length;
  const colW = CONTENT_W / count;
  const head = [cards.map((c) => pdfText(c.label).toUpperCase())];
  const body = [cards.map((c) => pdfText(c.value))];

  const columnStyles = {};
  cards.forEach((_, idx) => {
    columnStyles[idx] = { cellWidth: colW, halign: 'center' };
  });

  autoTable(doc, {
    startY,
    margin: { left: MARGIN, right: MARGIN, bottom: 18 },
    tableWidth: CONTENT_W,
    theme: 'grid',
    head,
    body,
    headStyles: {
      font: FONT,
      fillColor: COLORS.surface,
      textColor: COLORS.slate700,
      fontStyle: 'bold',
      fontSize: 7,
      halign: 'center',
      cellPadding: { top: 1.8, right: 2, bottom: 1.8, left: 2 },
      lineColor: COLORS.frame,
      lineWidth: 0.26,
    },
    bodyStyles: {
      font: FONT,
      fontStyle: 'bold',
      fontSize: 10.5,
      halign: 'center',
      cellPadding: { top: 2.5, right: 2, bottom: 2.5, left: 2 },
      lineColor: COLORS.frame,
      lineWidth: 0.26,
    },
    columnStyles,
    didParseCell(data) {
      if (data.section !== 'body') return;
      const tone = cards[data.column.index]?.tone;
      const palette = getTonePalette(tone);
      if (tone === 'pass' || tone === 'fail' || tone === 'warn') {
        data.cell.styles.fillColor = palette.bg;
        data.cell.styles.textColor = palette.text;
      } else {
        data.cell.styles.fillColor = COLORS.white;
        data.cell.styles.textColor = COLORS.ink;
      }
    },
  });

  return (doc.lastAutoTable?.finalY || startY) + 3;
}

function drawSignatureGrid(doc, startY, leftSign, rightSign, options = {}) {
  const hideStatus = options.hideStatus ?? true;
  const formatSignCell = (sign, fallbackLabel) => {
    const lines = [`Name: ${pdfText(sign.name)}`];
    if (!hideStatus) {
      lines.push(`Status: ${pdfText(sign.signLabel || fallbackLabel)}`);
    }
    lines.push(`Date & Time: ${pdfText(sign.time)}`);
    return lines.join('\n');
  };
  autoTable(doc, {
    startY,
    margin: { left: MARGIN, right: MARGIN, bottom: 18 },
    tableWidth: CONTENT_W,
    theme: 'grid',
    head: [[pdfText(leftSign.role).toUpperCase(), pdfText(rightSign.role).toUpperCase()]],
    body: [
      [
        formatSignCell(leftSign, 'Signed / Submitted'),
        formatSignCell(rightSign, 'Authorized Signatory'),
      ],
    ],
    headStyles: {
      font: FONT,
      fillColor: COLORS.headBg,
      textColor: COLORS.ink,
      fontStyle: 'bold',
      fontSize: 7.4,
      cellPadding: { top: 2, right: 3, bottom: 2, left: 3 },
      lineColor: COLORS.frameDark,
      lineWidth: 0.28,
    },
    bodyStyles: {
      font: FONT,
      fillColor: COLORS.white,
      textColor: COLORS.ink,
      fontSize: 8.2,
      minCellHeight: 16,
      valign: 'middle',
      cellPadding: { top: 2.6, right: 3, bottom: 2.6, left: 3 },
      lineColor: COLORS.frameDark,
      lineWidth: 0.28,
    },
    columnStyles: {
      0: { cellWidth: CONTENT_W / 2 },
      1: { cellWidth: CONTENT_W / 2 },
    },
  });

  return (doc.lastAutoTable?.finalY || startY) + 2;
}

function addPageFooters(doc, recordLabel) {
  const totalPages = doc.getNumberOfPages();
  const stamp = formatDateTime(new Date().toISOString());

  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    const footY = PAGE_H - 9;
    doc.setDrawColor(...COLORS.frame);
    doc.setLineWidth(0.28);
    doc.line(MARGIN, footY - 4, MARGIN + CONTENT_W, footY - 4);

    doc.setFont(FONT, 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...COLORS.slate500);
    doc.text(
      `Sectorqube Technolabs Pvt. Ltd.  |  ikin QMS  |  ${pdfText(recordLabel)}  |  Generated ${stamp}`,
      MARGIN,
      footY
    );
    doc.text(`Page ${p} of ${totalPages}`, MARGIN + CONTENT_W, footY, { align: 'right' });
  }
}

const RULED_HEAD_STYLE = {
  font: FONT,
  fillColor: COLORS.headBg,
  textColor: COLORS.ink,
  fontStyle: 'bold',
  fontSize: 7.7,
  cellPadding: { top: 2.4, right: 2.4, bottom: 2.4, left: 2.4 },
  lineColor: COLORS.frame,
  lineWidth: 0.26,
  valign: 'middle',
};

const RULED_BODY_STYLE = {
  font: FONT,
  fontSize: 7.9,
  cellPadding: { top: 2.4, right: 2.4, bottom: 2.4, left: 2.4 },
  textColor: COLORS.ink,
  lineColor: COLORS.frame,
  lineWidth: 0.26,
  valign: 'top',
  overflow: 'linebreak',
};

function drawRejectionsTable(doc, startY, rejections, emptyText) {
  autoTable(doc, {
    startY,
    margin: { left: MARGIN, right: MARGIN, bottom: 18 },
    tableWidth: CONTENT_W,
    theme: 'grid',
    showHead: 'everyPage',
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
    headStyles: RULED_HEAD_STYLE,
    styles: RULED_BODY_STYLE,
    alternateRowStyles: { fillColor: COLORS.surface },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center', textColor: COLORS.slate700, fontStyle: 'bold' },
      1: { cellWidth: 26, halign: 'center', fontStyle: 'bold', textColor: COLORS.failText },
      2: { cellWidth: 92 },
      3: { cellWidth: 58 },
    },
  });
  return (doc.lastAutoTable?.finalY || startY) + 3;
}

function drawCapaTable(doc, startY, record) {
  const activities = getSavedCapaActivities(record);
  const hasLinks = activities.some((a) => Boolean(a.rejectionReason));

  autoTable(doc, {
    startY,
    margin: { left: MARGIN, right: MARGIN, bottom: 18 },
    tableWidth: CONTENT_W,
    theme: 'grid',
    showHead: 'everyPage',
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
    headStyles: RULED_HEAD_STYLE,
    styles: RULED_BODY_STYLE,
    bodyStyles: { minCellHeight: 11.5 },
    columnStyles: hasLinks
      ? {
        0: { cellWidth: 10, halign: 'center', textColor: COLORS.slate700, fontStyle: 'bold' },
        1: { cellWidth: 36 },
        2: { cellWidth: 46 },
        3: { cellWidth: 48 },
        4: { cellWidth: 46 },
      }
      : {
        0: { cellWidth: 10, halign: 'center', textColor: COLORS.slate700, fontStyle: 'bold' },
        1: { cellWidth: 58 },
        2: { cellWidth: 60 },
        3: { cellWidth: 58 },
      },
  });
  return (doc.lastAutoTable?.finalY || startY) + 3;
}

function drawPostCapaQuantitySummary(doc, startY, sectionPrefix, record) {
  const summary = getConditionalApprovalSummary({ ncr: record });
  const receivedQty = Number(record?.receivedQty ?? 0);
  const recoveredAfterCapa =
    Number(summary.conditionallyApprovedQty || 0) +
    Number(summary.deviationAcceptedQty || 0) +
    Number(summary.movedToIirQty || 0);
  const finalAccepted = Number(summary.finalAcceptedQty ?? record?.acceptedQty ?? 0);
  const finalRejected = Number(
    summary.hasDrnIssued
      ? summary.rejectedToDrnQty || record?.rejectedQty || 0
      : summary.remainingRejectedQty ?? record?.rejectedQty ?? 0
  );

  let y = drawSectionBanner(doc, startY, sectionPrefix, 'Final Quantity Summary After CAPA');
  y = drawQuantityRuledStrip(doc, y, [
    { label: 'Received Qty', value: receivedQty, tone: 'neutral' },
    { label: 'Approved After CAPA', value: recoveredAfterCapa, tone: 'pass' },
    { label: 'Final Accepted Qty', value: finalAccepted, tone: 'pass' },
    { label: 'Final Rejected (DRN)', value: finalRejected, tone: 'fail' },
  ]);
  return y;
}

function drawTwoColumnNotesTable(doc, startY, leftHeading, rightHeading, leftText, rightText) {
  autoTable(doc, {
    startY,
    margin: { left: MARGIN, right: MARGIN, bottom: 18 },
    tableWidth: CONTENT_W,
    theme: 'grid',
    head: [[leftHeading, rightHeading]],
    body: [[pdfText(leftText), pdfText(rightText)]],
    headStyles: RULED_HEAD_STYLE,
    styles: RULED_BODY_STYLE,
    bodyStyles: { minCellHeight: 13 },
    columnStyles: {
      0: { cellWidth: CONTENT_W / 2 },
      1: { cellWidth: CONTENT_W / 2 },
    },
  });
  return (doc.lastAutoTable?.finalY || startY) + 2.5;
}

function drawConditionalApprovalSection(doc, startY, condSummary, sectionNumberLabel, context = 'iir') {
  if (!condSummary?.hasConditionalApproval) return startY;
  let y = drawSectionBanner(
    doc,
    startY,
    sectionNumberLabel,
    context === 'iir'
      ? `QC Manager Conditional Approval (From ${condSummary.ncrNumber || 'NCR'})`
      : 'QC Manager Conditional Approval (Updated in IIR & NCR)'
  );
  y = drawQuantityRuledStrip(doc, y, [
    { label: 'Inspector Accepted', value: condSummary.inspectorAcceptedQty, tone: 'neutral' },
    { label: 'Inspector Rejected', value: condSummary.inspectorRejectedQty, tone: 'warn' },
    {
      label: 'Conditionally Approved',
      value: `+${condSummary.conditionallyApprovedQty}`,
      tone: 'pass',
    },
    { label: 'Updated Accepted', value: condSummary.finalAcceptedQty, tone: 'pass' },
    condSummary.hasDrnIssued && condSummary.rejectedToDrnQty > 0
      ? {
          label: 'Rejected (DRN)',
          value: condSummary.rejectedToDrnQty,
          tone: 'fail',
        }
      : {
          label: 'Remaining Rejected',
          value: condSummary.remainingRejectedQty,
          tone: condSummary.remainingRejectedQty > 0 ? 'fail' : 'neutral',
        },
  ]);

  if (Array.isArray(condSummary.approvals) && condSummary.approvals.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: MARGIN, right: MARGIN, bottom: 18 },
      tableWidth: CONTENT_W,
      theme: 'grid',
      showHead: 'everyPage',
      head: [['#', 'Cond. Qty', 'Approved By (QC Manager)', 'Date / Time', 'Approval Condition / Notes']],
      body: condSummary.approvals.map((entry, idx) => [
        String(idx + 1).padStart(2, '0'),
        `+${entry.qty ?? 0} pcs`,
        pdfText(entry.approvedByName || 'QC Manager'),
        entry.approvedAt ? formatDateTime(entry.approvedAt) : '-',
        pdfText(entry.notes || 'Conditionally approved and reflected in IIR & NCR.'),
      ]),
      headStyles: RULED_HEAD_STYLE,
      styles: RULED_BODY_STYLE,
      columnStyles: {
        0: { cellWidth: 10, halign: 'center', fontStyle: 'bold', textColor: COLORS.slate700 },
        1: { cellWidth: 24, halign: 'center', fontStyle: 'bold', textColor: COLORS.passText },
        2: { cellWidth: 42 },
        3: { cellWidth: 36 },
        4: { cellWidth: 74 },
      },
    });
    y = (doc.lastAutoTable?.finalY || y) + 3;
  }

  return y;
}

export function downloadIirPdfReport(task, overrides = null, options = {}) {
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
  const disposition =
    task.category === 'Device Inspection'
      ? 'Accepted'
      : overrides?.disposition ?? savedReport.disposition ?? 'Accepted';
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
        : 'Approved'
      : task.status === 'Review'
        ? 'In Review'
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
        : 'Inward Material Inspection Report';

  const doc = createReportDoc();

  let y = drawControlledQmsHeader(doc, {
    bannerTitle: `${reportName} (${docCode})`,
    titleLine: task.title || reportName,
    subTitleLine: `Task Code: ${task.taskCode || '-'}  |  Track: ${task.subCategory || task.category || '-'}  |  Disposition: ${disposition}`,
    formatNo: `QMS-${docCode}`,
    docRef: task.iirNumber || 'Pending',
    reportDate: inspectionDate,
    statusText,
    statusTone,
  });

  y = drawSectionBanner(doc, y, '01.', 'Document Details & Lot Traceability');
  y = drawMetadataFormGrid(doc, y, [
    [`${docCode} Reference`, task.iirNumber || 'Pending'],
    ['Inspection Date', formatShortDate(inspectionDate)],
    ['Category', task.category || '-'],
    ['Sub-Category', task.subCategory || '-'],
    ...(task.category === 'Device Inspection'
      ? [['Device Category', details.deviceCategory || 'New']]
      : []),
    [
      'Material / Device',
      details.partName || details.assemblyName || details.deviceModel || task.title || '-',
    ],
    [
      'Part / Spec / Desc',
      details.partNumber || details.serialNumber || details.inspectionDescription || '-',
    ],
    ['Vendor / Supplier', details.vendorName || details.supplierName || '-'],
    [
      task.subCategory === 'Sub - Assembly QC'
        ? 'Prod / Work Order'
        : task.category === 'Device Inspection'
          ? 'Production Order No'
          : 'GRN / PO / Lot',
      task.subCategory === 'Sub - Assembly QC'
        ? details.workOrderNumber || '-'
        : task.category === 'Device Inspection'
          ? details.productionOrderNumber || details.workOrderNumber || '-'
          : details.grnNumber || details.poOrGrnNumber || details.lotNumber || '-',
    ],
    ['Assigned Inspector', task.assignedTo || '-'],
    ['Linked NCR / DRN', [ncrNumber, savedReport.drnNumber].filter(Boolean).join(' | ') || 'None'],
  ]);

  const isDeviceFir = task.category === 'Device Inspection';
  y = drawSectionBanner(
    doc,
    y,
    '02.',
    isDeviceFir ? 'Device Quantity Verification' : 'Sampling & Lot Quantity Verification'
  );
  y = drawQuantityRuledStrip(
    doc,
    y,
    isDeviceFir
      ? [
        { label: 'Received Qty', value: receivedQty || '-', tone: 'neutral' },
        { label: 'Inspected Quantity', value: sampledQty || 0, tone: 'neutral' },
        { label: 'Passed Quantity', value: acceptedQty, tone: 'pass' },
        {
          label: 'Failed Quantity',
          value: rejectedQty,
          tone: rejectedQty > 0 ? 'fail' : 'neutral',
        },
        {
          label: 'Acceptance Rate',
          value: acceptanceRate,
          tone: rejectedQty > 0 ? 'warn' : 'pass',
        },
      ]
      : [
        { label: 'Received Qty', value: receivedQty || '-', tone: 'neutral' },
        { label: 'Sampled Qty', value: sampledQty || 0, tone: 'neutral' },
        { label: `Accepted (${docCode})`, value: acceptedQty, tone: 'pass' },
        {
          label: 'Rejected (NCR)',
          value: rejectedQty,
          tone: rejectedQty > 0 ? 'fail' : 'neutral',
        },
        {
          label: 'Acceptance Rate',
          value: acceptanceRate,
          tone: rejectedQty > 0 ? 'warn' : 'pass',
        },
      ]
  );

  const isVendorVir = task.category === 'Vendor-line Inspection';
  if (isVendorVir && Array.isArray(savedReport.virParts) && savedReport.virParts.length > 0) {
    y = doc.lastAutoTable ? doc.lastAutoTable.finalY + 6 : y;
    y = drawSectionBanner(doc, y, '02B.', 'Partwise Summary, Disposition & Dispatch Status');
    autoTable(doc, {
      startY: y,
      margin: { left: MARGIN, right: MARGIN, bottom: 18 },
      tableWidth: CONTENT_W,
      theme: 'grid',
      showHead: 'everyPage',
      head: [
        [
          'Sl.',
          'Part Name',
          'Device Name',
          'PO No.',
          'Dwg / Rev',
          'Rec.',
          'Samp.',
          'Acc.',
          'Rej.',
          'Disposition',
          'Dispatch Status',
        ],
      ],
      body: savedReport.virParts.map((part, pIdx) => [
        String(pIdx + 1).padStart(2, '0'),
        pdfText(part.partName || '-'),
        pdfText(part.deviceName || '-'),
        pdfText(part.poNumber || '-'),
        pdfText(
          part.drawingNumber || part.revNumber
            ? `${part.drawingNumber || '-'}${part.revNumber ? ` (${part.revNumber})` : ''}`
            : '-'
        ),
        String(part.receivedQty ?? 0),
        String(part.sampledQty ?? 0),
        String(part.acceptedQty ?? 0),
        String(part.rejectedQty ?? 0),
        pdfText(
          part.rejectedQty > 0 && part.rejectionReason
            ? `${part.disposition || '-'} (${part.rejectionReason})`
            : part.disposition || '-'
        ),
        part.approvedForDispatch
          ? 'Approved for Dispatch'
          : part.returnedToVendor
            ? 'Returned to Vendor'
            : 'Pending',
      ]),
      headStyles: RULED_HEAD_STYLE,
      styles: { ...RULED_BODY_STYLE, fontSize: 7.6 },
      alternateRowStyles: { fillColor: COLORS.surface },
    });
    y = doc.lastAutoTable.finalY + 6;
  }

  const validChecks = checks.filter((c) =>
    String(c?.productId || c?.parameter || '').trim()
  );
  const isCheckpointsMode =
    !isDeviceFir &&
    (CHECKPOINT_SUBCATEGORIES.includes(task.subCategory) ||
      (validChecks.length > 0 &&
        validChecks.some((c) => Number(c?.testedQty) > 0) &&
        !validChecks.some(
          (c) => Array.isArray(c?.samples) && c.samples.some((s) => String(s || '').trim())
        )));

  y = drawSectionBanner(
    doc,
    y,
    '03.',
    isDeviceFir
      ? `Devices Inspected & Unit Verification (${disposition})`
      : isCheckpointsMode
        ? `Check Points & Quantity Verification (${disposition})`
        : `Inspection Parameters & Measurements (${disposition})`
  );

  if (isDeviceFir) {
    const deviceRows = validChecks.map((row, idx) => [
      String(idx + 1).padStart(2, '0'),
      pdfText(row.productId || row.parameter || '-'),
      pdfText(row.result || 'Pass').toUpperCase(),
      pdfText(row.result === 'Fail' ? row.reason || '-' : '-'),
      pdfText(row.remarks || '-'),
    ]);

    autoTable(doc, {
      startY: y,
      margin: { left: MARGIN, right: MARGIN, bottom: 18 },
      tableWidth: CONTENT_W,
      theme: 'grid',
      showHead: 'everyPage',
      head: [['Sl.', 'Product ID', 'Result', 'Reason (if Fail)', 'Remarks']],
      body:
        deviceRows.length > 0
          ? deviceRows
          : [['-', 'No inspected devices recorded.', '-', '-', '-']],
      headStyles: RULED_HEAD_STYLE,
      styles: RULED_BODY_STYLE,
      alternateRowStyles: { fillColor: COLORS.surface },
      columnStyles: {
        0: { cellWidth: 9, halign: 'center', fontStyle: 'bold', textColor: COLORS.slate700 },
        1: { cellWidth: 46, fontStyle: 'bold' },
        2: { cellWidth: 20, halign: 'center', fontStyle: 'bold', valign: 'middle' },
        3: { cellWidth: 58 },
        4: { cellWidth: 53 },
      },
      didParseCell(data) {
        if (data.section !== 'body') return;
        if (data.column.index === 2) {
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
  } else if (isCheckpointsMode) {
    const checkpointRows = validChecks.map((row, idx) => {
      const isNa = (row.result || 'Pass') === 'N/A';
      return [
        String(idx + 1).padStart(2, '0'),
        pdfText(row.parameter),
        isNa ? '-' : String(Number(row.testedQty || 0)),
        pdfText(row.result || 'Pass').toUpperCase(),
        isNa ? '-' : String(Number(row.passedQty || 0)),
        isNa ? '-' : String(Number(row.rejectedQty || 0)),
        pdfText(row.remarks || '-'),
      ];
    });

    autoTable(doc, {
      startY: y,
      margin: { left: MARGIN, right: MARGIN, bottom: 18 },
      tableWidth: CONTENT_W,
      theme: 'grid',
      showHead: 'everyPage',
      head: [['Sl.', 'Check Points', 'Tested QTY', 'Result', 'Passed QTY', 'Rejected QTY', 'Remarks']],
      body:
        checkpointRows.length > 0
          ? checkpointRows
          : [['-', 'No check points recorded.', '-', '-', '-', '-', '-']],
      headStyles: RULED_HEAD_STYLE,
      styles: RULED_BODY_STYLE,
      alternateRowStyles: { fillColor: COLORS.surface },
      columnStyles: {
        0: { cellWidth: 9, halign: 'center', fontStyle: 'bold', textColor: COLORS.slate700 },
        1: { cellWidth: 58, fontStyle: 'bold' },
        2: { cellWidth: 19, halign: 'right' },
        3: { cellWidth: 17, halign: 'center', fontStyle: 'bold', valign: 'middle' },
        4: { cellWidth: 19, halign: 'right' },
        5: { cellWidth: 19, halign: 'right' },
        6: { cellWidth: 45 },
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
      const partLabel =
        row.partName || row.deviceName
          ? `[${[row.partName, row.deviceName].filter(Boolean).join(' · ')}] `
          : '';
      const baseCols = [
        String(idx + 1).padStart(2, '0'),
        pdfText(`${partLabel}${row.parameter}`),
        calc.specBlock,
        pdfText(row.instrument || '-'),
        calc.readingsText,
        calc.avgText,
        pdfText(row.result || 'Pass').toUpperCase(),
      ];
      if (isVendorVir) {
        baseCols.push(pdfText(row.remarks || '-'));
      }
      return baseCols;
    });

    autoTable(doc, {
      startY: y,
      margin: { left: MARGIN, right: MARGIN, bottom: 18 },
      tableWidth: CONTENT_W,
      theme: 'grid',
      showHead: 'everyPage',
      head: [
        isVendorVir
          ? ['Sl.', 'Parameter', 'Specification & Limits', 'Instrument', 'Observed Sample Readings', 'Avg', 'Result', 'Remarks']
          : ['Sl.', 'Parameter', 'Specification & Limits', 'Instrument', 'Observed Sample Readings', 'Avg', 'Result'],
      ],
      body:
        paramRows.length > 0
          ? paramRows
          : [
              isVendorVir
                ? ['-', 'No parameter measurements recorded.', '-', '-', '-', '-', '-', '-']
                : ['-', 'No parameter measurements recorded.', '-', '-', '-', '-', '-'],
            ],
      headStyles: RULED_HEAD_STYLE,
      styles: { ...RULED_BODY_STYLE, fontSize: 7.6 },
      alternateRowStyles: { fillColor: COLORS.surface },
      columnStyles: isVendorVir
        ? {
            0: { cellWidth: 9, halign: 'center', fontStyle: 'bold', textColor: COLORS.slate700 },
            1: { cellWidth: 28, fontStyle: 'bold' },
            2: { cellWidth: 30 },
            3: { cellWidth: 20 },
            4: { cellWidth: 44 },
            5: { cellWidth: 15, halign: 'right' },
            6: { cellWidth: 15, halign: 'center', fontStyle: 'bold', valign: 'middle' },
            7: { cellWidth: 25 },
          }
        : {
            0: { cellWidth: 9, halign: 'center', fontStyle: 'bold', textColor: COLORS.slate700 },
            1: { cellWidth: 31, fontStyle: 'bold' },
            2: { cellWidth: 35 },
            3: { cellWidth: 22 },
            4: { cellWidth: 55 },
            5: { cellWidth: 17, halign: 'right' },
            6: { cellWidth: 17, halign: 'center', fontStyle: 'bold', valign: 'middle' },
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

  y = (doc.lastAutoTable?.finalY || y) + 3;

  let nextSection = 4;
  if (!isDeviceFir && Array.isArray(rejections) && rejections.length > 0) {
    y = drawSectionBanner(
      doc,
      y,
      `0${nextSection}.`,
      `Rejection Breakdown (Linked NCR: ${ncrNumber || 'Auto-Generated'})`
    );
    nextSection += 1;
    y = drawRejectionsTable(doc, y, rejections, 'No itemized rejection reasons recorded.');
  }

  const iirCondSummary = getConditionalApprovalSummary({
    iirReport: { ...savedReport, acceptedQty, rejectedQty },
  });
  if (iirCondSummary.hasConditionalApproval) {
    y = drawConditionalApprovalSection(doc, y, iirCondSummary, `0${nextSection}.`, 'iir');
    nextSection += 1;
  }

  y = drawSectionBanner(doc, y, `0${nextSection}.`, 'Inspection Remarks & Verification Sign-Off');
  y = drawTwoColumnNotesTable(
    doc,
    y,
    'QC Inspector Remarks',
    'QC Manager Review & Disposition Notes',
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

  drawSignatureGrid(
    doc,
    y,
    {
      role: 'Inspected & Submitted By (QC Staff)',
      name: inspectorName,
      signLabel: savedReport.inspectorCompletedAt ? 'Verified & Submitted' : 'Assigned / Draft',
      time: inspectorTime,
    },
    {
      role: 'Reviewed & Approved By (QC Head)',
      name: managerName,
      signLabel: task.status === 'Complete' ? 'Approved & Signed Off' : 'Pending Approval',
      time: managerTime,
    }
  );

  const refKey = pdfText(task.iirNumber || task.taskCode || `${docCode}_Draft`);
  addPageFooters(doc, `${docCode} Reference: ${refKey}`);
  const safeFileName = refKey.replace(/[\\/:*?"<>|\s]+/g, '_');
  deliverPdfReport(
    doc,
    `${safeFileName}_${docCode}_Report.pdf`,
    `${docCode} Report — ${refKey}`,
    options
  );
}

export function downloadNcrPdfReport(ncr, options = {}) {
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

  let y = drawControlledQmsHeader(doc, {
    bannerTitle: 'Non-Conformance Report (NCR)',
    titleLine: ncr.title || 'Non-Conformance Report',
    subTitleLine: `Linked Inspection: ${ncr.iirNumber || '-'}  |  Task Code: ${ncr.taskCode || '-'}  |  Vendor: ${ncr.vendorName || '-'}`,
    formatNo: 'QMS-NCR',
    docRef: ncr.ncrNumber || 'NCR',
    reportDate: ncr.createdAt,
    statusText: ncr.status === 'Review' ? 'In Review' : ncr.status || 'Open',
    statusTone,
  });

  y = drawSectionBanner(doc, y, '01.', 'Non-Conformance Metadata & Traceability');
  y = drawMetadataFormGrid(doc, y, [
    ['NCR Reference', ncr.ncrNumber || '-'],
    ['Linked Inspection', ncr.iirNumber || '-'],
    ['Category', ncr.category || '-'],
    ['Sub-Category', ncr.subCategory || '-'],
    ['Part / Assembly', ncr.partName || '-'],
    ['Part / Serial #', ncr.partNumber || '-'],
    ['Vendor / Supplier', ncr.vendorName || '-'],
    [
      ncr.subCategory === 'Sub - Assembly QC'
        ? 'Prod / Work Order'
        : ncr.category === 'Device Inspection'
          ? 'Production Order No'
          : 'GRN / Lot',
      ncr.grnNumber || '-',
    ],
    ['DRN / Deviation', ncr.drnNumber || ncr.deviationRef || '-'],
    ['GRN Status', ncr.grnClosed ? 'Closed' : 'Open (In Review)'],
  ]);

  const ncrCondSummary = getConditionalApprovalSummary({ ncr });
  y = drawSectionBanner(doc, y, '02.', 'Inspector Lot & Quantity Summary');
  y = drawQuantityRuledStrip(doc, y, [
    { label: 'Received Qty', value: ncr.receivedQty ?? 0, tone: 'neutral' },
    { label: 'Sampled Qty', value: ncr.sampledQty ?? 0, tone: 'neutral' },
    { label: 'Inspector Accepted', value: ncrCondSummary.inspectorAcceptedQty ?? ncr.acceptedQty ?? 0, tone: 'pass' },
    { label: 'Inspector Rejected', value: ncrCondSummary.inspectorRejectedQty ?? ncr.rejectedQty ?? 0, tone: 'fail' },
  ]);

  y = drawSectionBanner(doc, y, '03.', 'Itemized Rejection Reasons');
  y = drawRejectionsTable(doc, y, ncr.rejections, 'No itemized rejection reasons recorded.');

  let nextSection = 4;
  if (ncrCondSummary.hasConditionalApproval) {
    y = drawConditionalApprovalSection(doc, y, ncrCondSummary, `0${nextSection}.`, 'ncr');
    nextSection += 1;
  }

  const hasCapa = getSavedCapaActivities(ncr).length > 0;
  if (hasCapa) {
    y = drawSectionBanner(doc, y, `0${nextSection}.`, 'CAPA (Corrective & Preventive Action)');
    nextSection += 1;
    y = drawCapaTable(doc, y, ncr);
  }

  y = drawPostCapaQuantitySummary(doc, y, `0${nextSection}.`, ncr);
  nextSection += 1;

  y = drawSectionBanner(
    doc,
    y,
    `0${nextSection}.`,
    'Remarks, QC Manager Disposition & Sign-Off'
  );
  y = drawTwoColumnNotesTable(
    doc,
    y,
    'Inspector Remarks',
    'QC Manager Decision & Disposition Notes',
    ncr.remarks || 'None',
    [ncr.managerDecision, ncr.managerNotes].filter(Boolean).join(' - ') ||
    'Awaiting QC Manager decision.'
  );

  drawSignatureGrid(
    doc,
    y,
    {
      role: 'NCR Raised By (QC Inspector)',
      name: ncr.createdByName || ncr.createdBy || 'QC Inspector',
      signLabel: 'NCR Logged',
      time: formatDateTime(ncr.createdAt),
    },
    {
      role: 'QC Manager Disposition & GRN Sign-Off',
      name: ncr.reviewedByName || 'Pending QC Manager',
      signLabel: ncr.grnClosed ? 'Disposition Approved & Closed' : 'Pending Disposition',
      time: formatDateTime(ncr.reviewedAt),
    }
  );

  const ncrKey = pdfText(ncr.ncrNumber || 'NCR_Report');
  addPageFooters(doc, `NCR Reference: ${ncrKey}`);
  const safeFileName = ncrKey.replace(/[\\/:*?"<>|\s]+/g, '_');
  deliverPdfReport(
    doc,
    `${safeFileName}_NCR_Report.pdf`,
    `NCR Report — ${ncrKey}`,
    options
  );
}

export function downloadDrnPdfReport(drn, options = {}) {
  if (!drn) return;
  const drnRef = drn.drnNumber || drn.ncrNumber || 'DRN_Report';
  const doc = createReportDoc();

  const isDrnApproved = drn.drnStatus === 'Approved' || Boolean(drn.grnClosed);
  let y = drawControlledQmsHeader(doc, {
    bannerTitle: 'Delivery Rejection Note (DRN)',
    titleLine: (drn.title || 'Material Rejection Note').replace(/^NCR\s*[—-]\s*/i, 'DRN - '),
    subTitleLine: '',
    formatNo: 'QMS-DRN',
    docRef: drnRef,
    reportDate: drn.grnClosedAt || drn.drnApprovedAt || drn.reviewedAt || drn.createdAt,
    statusText: isDrnApproved
      ? drn.grnClosed
        ? 'DRN Approved | GRN Closed'
        : 'DRN Approved'
      : 'DRN Pending Manager Approval',
    statusTone: isDrnApproved ? 'pass' : 'warn',
    hideSubStrip: true,
  });

  y = drawSectionBanner(doc, y, '01.', 'Rejection Note Metadata & Traceability');
  y = drawMetadataFormGrid(doc, y, [
    ['DRN No.', drnRef],
    ['NCR No.', drn.ncrNumber || '-'],
    ['Inspection Category', drn.category || '-'],
    ['Sub-Category', drn.subCategory || '-'],
    ['Part / Assembly', drn.partName || '-'],
    ['Part / Serial #', drn.partNumber || '-'],
    ['Vendor / Supplier', drn.vendorName || '-'],
    [
      drn.subCategory === 'Sub - Assembly QC'
        ? 'Prod / Work Order'
        : drn.category === 'Device Inspection'
          ? 'Production Order No'
          : 'GRN / Lot',
      drn.grnNumber || '-',
    ],
    ['IIR No.', drn.iirNumber || '-'],
    ['Invoice Number', drn.drnApprovalConfirmation?.invoiceNumber || drn.invoiceNumber || '-'],
    ['PO Number', drn.drnApprovalConfirmation?.poNumber || drn.poNumber || '-'],
    ['GRN Status', drn.grnClosed ? 'Closed' : 'Open'],
  ]);

  const drnCondSummary = getConditionalApprovalSummary({ ncr: drn });
  y = drawSectionBanner(doc, y, '02.', 'Inspector Lot & Quantity Summary');
  y = drawQuantityRuledStrip(doc, y, [
    { label: 'Received Qty', value: drn.receivedQty ?? 0, tone: 'neutral' },
    { label: 'Sampled Qty', value: drn.sampledQty ?? 0, tone: 'neutral' },
    { label: 'Inspector Accepted', value: drnCondSummary.inspectorAcceptedQty ?? drn.acceptedQty ?? 0, tone: 'pass' },
    { label: 'Inspector Rejected', value: drnCondSummary.inspectorRejectedQty ?? drn.rejectedQty ?? 0, tone: 'fail' },
  ]);

  y = drawSectionBanner(doc, y, '03.', 'Rejected Material Reasons');
  y = drawRejectionsTable(doc, y, drn.rejections, 'No defect reasons attached.');

  y = drawSectionBanner(doc, y, '04.', 'CAPA (Corrective & Preventive Action)');
  y = drawCapaTable(doc, y, drn);

  y = drawPostCapaQuantitySummary(doc, y, '05.', drn);

  drawSignatureGrid(
    doc,
    y,
    {
      role: 'NCR Raised By (QC Inspector)',
      name: drn.createdByName || drn.createdBy || 'QC Inspector',
      time: formatDateTime(drn.createdAt),
    },
    {
      role: 'DRN Approved & Confirmed By (QC Manager)',
      name: drn.drnApprovedByName || drn.reviewedByName || 'Pending QC Manager',
      time: formatDateTime(drn.drnApprovedAt || drn.grnClosedAt || drn.reviewedAt),
    },
    { hideStatus: true }
  );

  const key = pdfText(drnRef);
  addPageFooters(doc, `DRN Reference: ${key}`);
  const safeFileName = key.replace(/[\\/:*?"<>|\s]+/g, '_');
  deliverPdfReport(
    doc,
    `${safeFileName}_DRN_Report.pdf`,
    `DRN Report — ${key}`,
    options
  );
}
