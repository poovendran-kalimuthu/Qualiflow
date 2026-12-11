import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';

export function buildReportFileName(reportName, format) {
  const safeBase = String(reportName || 'Report')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .trim();
  if (format === 'xlsx') {
    return safeBase.endsWith('Report') ? `${safeBase}.xlsx` : `${safeBase} Report.xlsx`;
  }
  return `${safeBase}.pdf`;
}

export async function generateReportPdfBuffer(structured) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: structured.columns.length > 6 ? 'landscape' : 'portrait',
      margin: 36,
      bufferPages: true,
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width - 72;
    const companyName = structured.formatVars?.companyName || 'Sectorqube Technolabs Pvt. Ltd.';
    const deptName = structured.formatVars?.departmentName || 'Quality Control (QC)';

    // Header
    doc.rect(36, 36, pageW, 52).fillAndStroke('#f8fafc', '#cbd5e1');
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(14).text(structured.title, 48, 46, {
      width: pageW - 24,
    });
    doc.fillColor('#475569').font('Helvetica').fontSize(9).text(
      `${companyName}  |  ${deptName}  |  ${structured.subtitle}`,
      48,
      66,
      { width: pageW - 24 }
    );

    let y = 102;

    // Optional KPI strip
    if (Array.isArray(structured.kpis) && structured.kpis.length > 0) {
      const kpiW = pageW / structured.kpis.length;
      structured.kpis.forEach((kpi, idx) => {
        const x = 36 + idx * kpiW;
        doc.rect(x, y, kpiW - 4, 38).fillAndStroke('#ffffff', '#cbd5e1');
        doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(7).text(
          String(kpi.label).toUpperCase(),
          x + 6,
          y + 7,
          { width: kpiW - 16 }
        );
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(11).text(
          String(kpi.value),
          x + 6,
          y + 20,
          { width: kpiW - 16 }
        );
      });
      y += 50;
    }

    const colCount = Math.max(1, structured.columns.length);
    const colW = pageW / colCount;

    const drawHeaderRow = (startY) => {
      doc.rect(36, startY, pageW, 22).fillAndStroke('#0f172a', '#0f172a');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7.5);
      structured.columns.forEach((col, i) => {
        doc.text(String(col), 40 + i * colW, startY + 7, {
          width: colW - 8,
          ellipsis: true,
        });
      });
      return startY + 22;
    };

    y = drawHeaderRow(y);

    if (!structured.rows || structured.rows.length === 0) {
      doc.rect(36, y, pageW, 26).fillAndStroke('#ffffff', '#e2e8f0');
      doc.fillColor('#64748b').font('Helvetica-Oblique').fontSize(9).text(
        'No records recorded for this date.',
        44,
        y + 8,
        { width: pageW - 16 }
      );
      y += 26;
    } else {
      structured.rows.forEach((row, rIdx) => {
        if (y + 22 > doc.page.height - 48) {
          doc.addPage();
          y = drawHeaderRow(36);
        }
        const bg = rIdx % 2 === 0 ? '#ffffff' : '#f8fafc';
        doc.rect(36, y, pageW, 20).fillAndStroke(bg, '#e2e8f0');
        doc.fillColor('#0f172a').font('Helvetica').fontSize(7.5);
        row.forEach((cell, cIdx) => {
          doc.text(String(cell ?? '-'), 40 + cIdx * colW, y + 6, {
            width: colW - 8,
            ellipsis: true,
          });
        });
        y += 20;
      });
    }

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      doc.fillColor('#64748b').font('Helvetica').fontSize(7.5).text(
        `${companyName}  |  Qualiflow Automated QMS Report  |  Page ${i + 1} of ${range.count}`,
        36,
        doc.page.height - 26,
        { width: pageW, align: 'center' }
      );
    }

    doc.end();
  });
}

export async function generateReportExcelBuffer(structured) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Qualiflow QMS Automation';
  wb.created = new Date();

  const sheetName = String(structured.title || 'Report')
    .replace(/[\\/*?:[\]]/g, '')
    .slice(0, 31);
  const ws = wb.addWorksheet(sheetName || 'Report');

  const companyName = structured.formatVars?.companyName || 'Sectorqube Technolabs Pvt. Ltd.';
  const deptName = structured.formatVars?.departmentName || 'Quality Control (QC)';

  ws.addRow([structured.title]);
  ws.getRow(1).font = { bold: true, size: 14 };
  ws.addRow([`${companyName} | ${deptName} | ${structured.subtitle}`]);
  ws.getRow(2).font = { italic: true, size: 10, color: { argb: 'FF475569' } };
  ws.addRow([]);

  if (Array.isArray(structured.kpis) && structured.kpis.length > 0) {
    ws.addRow(structured.kpis.map((k) => k.label));
    ws.addRow(structured.kpis.map((k) => k.value));
    ws.getRow(4).font = { bold: true, size: 10 };
    ws.getRow(5).font = { bold: true, size: 12 };
    ws.addRow([]);
  }

  const headerRow = ws.addRow(structured.columns);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF334155' } },
      bottom: { style: 'thin', color: { argb: 'FF334155' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });

  if (!structured.rows || structured.rows.length === 0) {
    ws.addRow(['No records recorded for this date.']);
  } else {
    for (const row of structured.rows) {
      const added = ws.addRow(row);
      added.eachCell((cell) => {
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });
    }
  }

  ws.columns.forEach((col) => {
    let maxLen = 14;
    col.eachCell({ includeEmpty: true }, (cell) => {
      const len = String(cell.value ?? '').length;
      if (len > maxLen) maxLen = Math.min(48, len + 3);
    });
    col.width = maxLen;
  });

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
