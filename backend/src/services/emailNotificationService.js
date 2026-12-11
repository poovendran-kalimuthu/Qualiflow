import nodemailer from 'nodemailer';

function createTransporter() {
  const host = process.env.SMTP_HOST || '';
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER || '';
  const pass = process.env.SMTP_PASS || '';

  if (!host || !user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
}

export async function sendAutomationNotification({
  recipients = [],
  reportDate,
  status,
  generatedCount = 0,
  uploadedCount = 0,
  failedCount = 0,
  driveFolderUrl = '',
  errorDetails = '',
  subjectPrefix = '[Qualiflow QMS Automation]',
}) {
  const cleanRecipients = Array.isArray(recipients)
    ? recipients.map((e) => String(e || '').trim()).filter(Boolean)
    : [];
  if (cleanRecipients.length === 0) {
    return { sent: false, reason: 'No recipients configured.' };
  }

  const transporter = createTransporter();
  if (!transporter) {
    return { sent: false, reason: 'SMTP credentials not configured.' };
  }

  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  const subject = `${subjectPrefix} ${reportDate} — ${status}`;

  const textLines = [
    `Qualiflow QMS Daily Automation Summary`,
    `Report Date: ${reportDate}`,
    `Execution Status: ${status}`,
    `Generated Reports: ${generatedCount}`,
    `Uploaded to Drive: ${uploadedCount}`,
    `Failed: ${failedCount}`,
    ...(driveFolderUrl ? [`Google Drive Folder: ${driveFolderUrl}`] : []),
    ...(errorDetails ? [`Failure / Warning Details: ${errorDetails}`] : []),
  ];

  const html = `
    <div style="font-family: Inter, Arial, sans-serif; color: #0f172a; max-width: 600px;">
      <h2 style="margin-bottom: 8px;">Qualiflow QMS — Daily Automation</h2>
      <p style="margin: 4px 0;"><strong>Report Date:</strong> ${reportDate}</p>
      <p style="margin: 4px 0;"><strong>Status:</strong> ${status}</p>
      <p style="margin: 4px 0;"><strong>Generated:</strong> ${generatedCount} &nbsp;|&nbsp; <strong>Uploaded:</strong> ${uploadedCount} &nbsp;|&nbsp; <strong>Failed:</strong> ${failedCount}</p>
      ${
        driveFolderUrl
          ? `<p style="margin: 12px 0;"><a href="${driveFolderUrl}" style="background:#0f172a;color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none;">Open Google Drive Folder</a></p>`
          : ''
      }
      ${
        errorDetails
          ? `<div style="margin-top: 12px; padding: 10px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 6px; color: #991b1b;"><strong>Details:</strong> ${errorDetails}</div>`
          : ''
      }
    </div>
  `;

  try {
    await transporter.sendMail({
      from,
      to: cleanRecipients.join(', '),
      subject,
      text: textLines.join('\n'),
      html,
    });
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err.message || 'Failed to send email.' };
  }
}
