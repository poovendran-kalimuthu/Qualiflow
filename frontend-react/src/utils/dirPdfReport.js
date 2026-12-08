import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { IKIN_LOGO_DATA_URI } from './brandLogo.js';
import { deliverPdfReport } from './pdfPreviewBus.js';

function cleanText(raw = '') {
  return String(raw ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u00B7|\u2022/g, '|')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtDate(val) {
  if (!val) return '-';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(val))) {
    const [y, m, d] = String(val).split('-');
    return `${d}/${m}/${y}`;
  }
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val);
  return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(
    2,
    '0'
  )}/${dt.getFullYear()}`;
}

function drawLandscapeControlledBanner(
  doc,
  {
    company = 'SECTORQUBE TECHNOLABS PVT. LTD.',
    department = 'Quality Control (QC)  |  IKIN QMS',
    subTitle,
    bannerTitle,
    codeTag = 'QMS-DIR',
    docNoText,
    rightBottomLeft,
    rightBottomRight = '',
    stripLeft,
    stripRight,
  }
) {
  const W = 297;
  const M = 12;
  const CW = W - M * 2; // 273mm
  const logoW = 20;
  const rightW = 74;
  const midW = CW - logoW - rightW;
  const hdrY = 9;
  const hdrH = 18;

  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.32);

  doc.setFillColor(255, 255, 255);
  doc.rect(M, hdrY, logoW, hdrH, 'FD');
  if (IKIN_LOGO_DATA_URI) {
    try {
      doc.addImage(IKIN_LOGO_DATA_URI, 'PNG', M + 3.5, hdrY + 2.5, 13, 13);
    } catch {
      // Ignore logo decode fallback
    }
  }

  doc.setFillColor(255, 255, 255);
  doc.rect(M + logoW, hdrY, midW, hdrH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(12, 74, 110);
  doc.text(cleanText(company).toUpperCase(), M + logoW + 3, hdrY + 5);
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(cleanText(department), M + logoW + 3, hdrY + 9.5);
  doc.setFontSize(8.4);
  doc.setTextColor(88, 28, 135);
  doc.text(cleanText(subTitle), M + logoW + 3, hdrY + 14.8);

  const rx = M + logoW + midW;
  const rh = hdrH / 3;
  doc.setFillColor(255, 255, 255);
  doc.rect(rx, hdrY, rightW, rh, 'FD');
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(8);
  doc.setTextColor(14, 116, 144);
  doc.text('Quality Management System', rx + 3, hdrY + 4.2);

  doc.setFillColor(248, 250, 252);
  doc.rect(rx, hdrY + rh, rightW, rh, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(12, 74, 110);
  doc.text(cleanText(docNoText), rx + 3, hdrY + rh + 4.2);

  doc.setFillColor(255, 255, 255);
  doc.rect(rx, hdrY + rh * 2, rightW, rh, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(15, 23, 42);
  doc.text(cleanText(rightBottomLeft), rx + 3, hdrY + rh * 2 + 4.2);
  if (rightBottomRight) {
    doc.text(cleanText(rightBottomRight), rx + rightW - 3, hdrY + rh * 2 + 4.2, { align: 'right' });
  }

  const bY = hdrY + hdrH + 2;
  doc.setFillColor(226, 221, 202);
  doc.rect(M, bY, CW, 8.5, 'FD');
  doc.setFillColor(212, 206, 184);
  doc.rect(M, bY, logoW, 8.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  doc.setTextColor(15, 23, 42);
  doc.text(cleanText(codeTag), M + logoW / 2, bY + 5.7, { align: 'center' });
  doc.setFontSize(11.5);
  doc.text(cleanText(bannerTitle), M + logoW + (CW - logoW) / 2, bY + 5.8, { align: 'center' });

  const mY = bY + 8.5;
  doc.setFillColor(255, 255, 255);
  doc.rect(M, mY, CW, 6.2, 'FD');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text(cleanText(stripLeft), M + 3, mY + 4.2);
  if (stripRight) {
    doc.text(cleanText(stripRight), W - M - 3, mY + 4.2, { align: 'right' });
  }

  return mY + 8.5;
}

export function downloadDirPdfReport(dir) {
  if (!dir) return;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const M = 12;
  const CW = 297 - M * 2;

  const startY = drawLandscapeControlledBanner(doc, {
    company: dir.company || 'Sectorqube Technolabs Pvt. Ltd.',
    department: `${dir.department || 'Quality Control (QC)'}  |  IKIN QMS`,
    subTitle: 'Title: Daily QC Work Log (Daily Inspection Report)',
    bannerTitle: 'DAILY QC WORK LOG (DAILY INSPECTION REPORT)',
    codeTag: 'QMS-DIR',
    docNoText: `Doc. No.: ${dir.dirNumber || 'DIR-DRAFT'}`,
    rightBottomLeft: `Date: ${fmtDate(dir.reportDate)}`,
    rightBottomRight: (dir.status || 'Draft').toUpperCase(),
    stripLeft: `QC Staff: ${dir.staffName || '-'}${dir.staffRole ? ` (${dir.staffRole})` : ''}`,
    stripRight: `Format Ref: QMS-DIR-01  |  Submission Date: ${fmtDate(dir.submissionDate || dir.submittedAt)}`,
  });

  const rows = (Array.isArray(dir.entries) ? dir.entries : []).map((e, idx) => [
    String(e.slNo || idx + 1),
    cleanText(e.refNumber ? `${e.qcCategory}\n(${e.refNumber})` : e.qcCategory || '-'),
    cleanText(e.partName || '-'),
    cleanText(e.startTime || '-'),
    cleanText(e.endTime || '-'),
    `${Number(e.actualWorkedHours || 0).toFixed(2)}h (${e.actualMinutes || 0}m)`,
    `${Number(e.manualWorkedHours || 0).toFixed(2)}h`,
    String(e.qtyInspected ?? 0),
    String(e.qtyPassed ?? 0),
    String(e.qtyFailed ?? 0),
    cleanText(e.remarks || '-'),
  ]);

  const t = dir.totals || {};
  rows.push([
    '',
    '',
    '',
    '',
    'Total',
    `${Number(t.totalActualWorkedHours || 0).toFixed(2)}h (${t.totalActualMinutes || 0}m)`,
    `${Number(t.totalManualWorkedHours || 0).toFixed(2)}h`,
    String(t.totalQtyInspected ?? 0),
    String(t.totalQtyPassed ?? 0),
    String(t.totalQtyFailed ?? 0),
    '',
  ]);

  autoTable(doc, {
    startY,
    margin: { left: M, right: M },
    tableWidth: CW,
    head: [
      [
        'Sl.',
        'QC Category / Ref',
        'Part Name / Product',
        'Start',
        'End',
        'Actual Hrs (Auto)',
        'Worked Hrs (Manual)',
        'Qty Inspected',
        'Qty Passed',
        'Qty Failed',
        'Remarks / Failure Details',
      ],
    ],
    body: rows,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2, textColor: [15, 23, 42], lineColor: [51, 65, 85], lineWidth: 0.25 },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', lineColor: [51, 65, 85], lineWidth: 0.25 },
    didParseCell(hook) {
      if (hook.row.index === rows.length - 1) {
        hook.cell.styles.fontStyle = 'bold';
        hook.cell.styles.fillColor = [248, 250, 252];
      }
    },
  });

  const footerStartY = (doc.lastAutoTable?.finalY || 140) + 4;
  autoTable(doc, {
    startY: footerStartY,
    margin: { left: M, right: M },
    tableWidth: CW,
    theme: 'grid',
    head: [['QC INSPECTOR & HEAD SIGNATURES', 'REMARKS / OBSERVATIONS']],
    body: [
      [
        `QC Inspector Signature: ${cleanText(dir.submittedByName || dir.staffName || '-')}\nQC Head Signature: ${cleanText(dir.approvedByName || 'Pending Approval')}\nSubmission Date: ${fmtDate(dir.submissionDate || dir.submittedAt)}`,
        cleanText(dir.overallRemarks || dir.managerNotes || '-'),
      ],
    ],
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 7.6,
      lineColor: [51, 65, 85],
      lineWidth: 0.26,
    },
    bodyStyles: {
      fontSize: 8.2,
      textColor: [15, 23, 42],
      minCellHeight: 16,
      lineColor: [51, 65, 85],
      lineWidth: 0.26,
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: 112 },
      1: { cellWidth: CW - 112 },
    },
  });

  const safeRef = cleanText(dir.dirNumber || dir.reportDate || 'DIR').replace(/[\\/:*?"<>|\s]+/g, '_');
  deliverPdfReport(
    doc,
    `${safeRef}_Daily_QC_Work_Log.pdf`,
    `Daily QC Work Log — ${cleanText(dir.dirNumber || dir.reportDate || 'DIR')}`
  );
}

export function downloadConsolidatedDirPdfReport(consolidated, filters = {}) {
  if (!consolidated) return;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const M = 12;
  const g = consolidated.grandTotals || {};

  const startY = drawLandscapeControlledBanner(doc, {
    subTitle: 'Title: Consolidated Daily QC Work Log — All Staff Report',
    bannerTitle: 'CONSOLIDATED DAILY QC WORK LOG - ALL STAFF REPORT',
    codeTag: 'QMS-DIR',
    docNoText: `Period: ${fmtDate(consolidated.fromDate)} - ${fmtDate(consolidated.toDate)}`,
    rightBottomLeft: `Staff Count: ${g.staffCount || 0}  |  Reports: ${g.reportCount || 0}`,
    rightBottomRight: filters.status ? filters.status.toUpperCase() : 'ALL STATUSES',
    stripLeft: `Worked Hrs (Manual): ${Number(g.totalManualWorkedHours || 0).toFixed(2)}h  |  Actual Hrs (Auto): ${Number(g.totalActualWorkedHours || 0).toFixed(2)}h`,
    stripRight: `Inspected: ${g.totalQtyInspected || 0}  |  Passed: ${g.totalQtyPassed || 0}  |  Failed: ${g.totalQtyFailed || 0}`,
  });

  const summaryRows = (consolidated.staffSummary || []).map((s, idx) => [
    String(idx + 1),
    cleanText(s.staffName),
    cleanText(s.staffRole),
    String(s.reportCount),
    String(s.entryCount),
    `${Number(s.totalManualWorkedHours || 0).toFixed(2)}h`,
    `${Number(s.totalActualWorkedHours || 0).toFixed(2)}h (${s.totalActualMinutes || 0}m)`,
    String(s.totalQtyInspected || 0),
    String(s.totalQtyPassed || 0),
    String(s.totalQtyFailed || 0),
    `${s.approvedCount || 0} Approved / ${s.pendingCount || 0} Pending`,
  ]);

  autoTable(doc, {
    startY,
    margin: { left: M, right: M },
    head: [
      [
        '#',
        'Staff Name',
        'Role',
        'DIRs',
        'Entries',
        'Worked Hrs (Manual)',
        'Actual Hrs (Auto)',
        'Inspected',
        'Passed',
        'Failed',
        'Approval Status',
      ],
    ],
    body: summaryRows.length ? summaryRows : [['-', 'No DIR records in selected period', '', '', '', '', '', '', '', '', '']],
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2, textColor: [15, 23, 42], lineColor: [51, 65, 85], lineWidth: 0.25 },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', lineColor: [51, 65, 85], lineWidth: 0.25 },
  });

  const detailRows = [];
  for (const r of consolidated.reports || []) {
    for (const e of r.entries || []) {
      detailRows.push([
        fmtDate(r.reportDate),
        cleanText(r.dirNumber),
        cleanText(r.staffName),
        cleanText(e.refNumber ? `${e.qcCategory} (${e.refNumber})` : e.qcCategory),
        cleanText(e.partName),
        `${e.startTime || '-'}-${e.endTime || '-'}`,
        `${Number(e.actualWorkedHours || 0).toFixed(2)}h`,
        `${Number(e.manualWorkedHours || 0).toFixed(2)}h`,
        String(e.qtyInspected ?? 0),
        String(e.qtyPassed ?? 0),
        String(e.qtyFailed ?? 0),
        cleanText(r.status),
        cleanText(e.remarks || '-'),
      ]);
    }
  }

  autoTable(doc, {
    startY: (doc.lastAutoTable?.finalY || 70) + 8,
    margin: { left: M, right: M },
    head: [
      [
        'Date',
        'DIR #',
        'Staff',
        'QC Category / Ref',
        'Part Name / Product',
        'Time',
        'Actual Hrs',
        'Worked Hrs',
        'Insp.',
        'Pass',
        'Fail',
        'Status',
        'Remarks',
      ],
    ],
    body: detailRows.length ? detailRows : [['-', 'No entries', '', '', '', '', '', '', '', '', '', '', '']],
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 1.8, textColor: [15, 23, 42], lineColor: [51, 65, 85], lineWidth: 0.25 },
    headStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold', lineColor: [51, 65, 85], lineWidth: 0.25 },
  });

  deliverPdfReport(
    doc,
    `Consolidated_QC_Work_Log_${consolidated.fromDate}_to_${consolidated.toDate}.pdf`,
    `Consolidated QC Work Log (${consolidated.fromDate} to ${consolidated.toDate})`
  );
}

export function downloadConsolidatedDirCsv(consolidated) {
  if (!consolidated) return;
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    [
      'Report Date',
      'DIR Number',
      'Staff Name',
      'Role',
      'Status',
      'Sl. No.',
      'Linked Ref',
      'QC Category',
      'Part Name / Product',
      'Start Time',
      'End Time',
      'Actual Minutes (Auto)',
      'Actual Worked Hours (Auto)',
      'Worked Hours (Manual)',
      'Qty Inspected',
      'Qty Passed',
      'Qty Failed',
      'Row Remarks',
      'Approved By',
    ]
      .map(esc)
      .join(','),
  ];

  for (const r of consolidated.reports || []) {
    for (const e of r.entries || []) {
      lines.push(
        [
          r.reportDate,
          r.dirNumber,
          r.staffName,
          r.staffRole,
          r.status,
          e.slNo,
          e.refNumber || 'Manual',
          e.qcCategory,
          e.partName,
          e.startTime,
          e.endTime,
          e.actualMinutes,
          e.actualWorkedHours,
          e.manualWorkedHours,
          e.qtyInspected,
          e.qtyPassed,
          e.qtyFailed,
          e.remarks,
          r.approvedByName || '',
        ]
          .map(esc)
          .join(',')
      );
    }
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Consolidated_QC_Work_Log_${consolidated.fromDate}_to_${consolidated.toDate}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
