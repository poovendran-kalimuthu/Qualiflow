# Qualiflow QMS — Automated Daily Report Generation & Google Drive Setup Guide

This guide covers the manual cloud & repository setup required to run the **Automation Center** and **Daily QMS Report Generation** in production (Vercel + Render + MongoDB Atlas + Google Drive + GitHub Actions).

---

## 1. Google Cloud Console & OAuth 2.0 Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create your project (e.g., `Qualiflow QMS`).
2. Navigate to **APIs & Services → Library**, search for **Google Drive API**, and click **Enable**.
3. Navigate to **APIs & Services → OAuth consent screen**:
   - Choose **External** (or **Internal** if using Google Workspace for your organization).
   - Fill in App Name (`Qualiflow QMS`), User Support Email, and Developer Contact Email.
   - Add Scopes:
     - `https://www.googleapis.com/auth/drive.file` (minimum scope to create/manage Qualiflow's own folders & files)
     - `https://www.googleapis.com/auth/drive.metadata.readonly` (to browse and pick existing destination folders in Automation Center)
     - `https://www.googleapis.com/auth/userinfo.email`
     - `https://www.googleapis.com/auth/userinfo.profile`
   - If the app is in **Testing** mode, add the Google Drive owner's Gmail/Workspace address under **Test users** (or publish the app to **In production** so refresh tokens don't expire every 7 days).
4. Navigate to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**
   - Authorized redirect URIs:
     - Local development: `http://localhost:5000/api/automation/drive/callback`
     - Production (Render): `https://<your-render-service>.onrender.com/api/automation/drive/callback`
5. Copy the **Client ID** and **Client Secret**.

---

## 2. Render Backend Environment Variables

In your Render Web Service → **Environment**, set:

| Variable | Description |
| --- | --- |
| `FRONTEND_APP_URL` | Your Vercel frontend URL, e.g. `https://qualiflow.vercel.app` |
| `AUTOMATION_TOKEN_ENCRYPTION_KEY` | Strong random secret (at least 32 chars) used to AES-256-GCM encrypt Google Drive OAuth tokens in MongoDB |
| `AUTOMATION_CRON_SECRET` | Strong random bearer/header secret shared with GitHub Actions |
| `GOOGLE_DRIVE_CLIENT_ID` | OAuth 2.0 Client ID from Google Cloud Console |
| `GOOGLE_DRIVE_CLIENT_SECRET` | OAuth 2.0 Client Secret from Google Cloud Console |
| `GOOGLE_DRIVE_REDIRECT_URI` | `https://<your-render-service>.onrender.com/api/automation/drive/callback` |
| `SMTP_HOST` *(optional)* | SMTP host for email notifications (e.g. `smtp.gmail.com`) |
| `SMTP_PORT` *(optional)* | `587` (STARTTLS) or `465` (SSL) |
| `SMTP_USER` *(optional)* | SMTP username / email address |
| `SMTP_PASS` *(optional)* | SMTP password or Gmail App Password |
| `SMTP_FROM` *(optional)* | Display sender, e.g. `"Qualiflow QMS <notifications@example.com>"` |

Ensure `CORS_ORIGINS` includes your Vercel domain.

---

## 3. Vercel Frontend Environment Variables

No new Google credentials are needed on Vercel (all Google Drive OAuth & tokens remain strictly server-side).
Verify `VITE_API_BASE_URL` points to your Render API base URL (`https://<your-render-service>.onrender.com/api`).

---

## 4. GitHub Actions Scheduler Setup

Workflow file: `.github/workflows/daily-qms-reports.yml`

In your GitHub Repository → **Settings → Secrets and variables → Actions → New repository secret**, add:

| Secret Name | Value |
| --- | --- |
| `RENDER_API_URL` | `https://<your-render-service>.onrender.com` (without trailing `/api`) |
| `AUTOMATION_CRON_SECRET` | Exact same value as `AUTOMATION_CRON_SECRET` configured on Render |

### How the Schedule Works
- **12:05 AM IST (`35 18 * * *` UTC)**: Triggers the daily report run for the previous calendar day (`Asia/Kolkata`).
- **15-minute periodic tick (`*/15 * * * *` UTC)**: Wakes the Render backend, checks `AutomationSettings` for custom execution times / weekly / monthly frequencies, and automatically recovers missed scheduled executions or scheduled retries.
- **Manual Workflow Dispatch**: From GitHub → **Actions → Daily QMS Reports Automation → Run workflow**, you can optionally pass a `reportDate` (`YYYY-MM-DD`) and `force=true`.

---

## 5. Connecting Google Drive in Qualiflow QMS

1. Log in as **Administration** or **QC Manager**.
2. Open **Automation Center** from the sidebar (under **Users / Admin**) or the top navbar workspace menu.
3. Go to the **Google Drive Integration** tab and click **Connect Google Drive**.
4. Approve the OAuth consent prompt. You will be redirected back to `/automation` with the connected account displayed.
5. Choose or confirm your destination root folder (defaults to `Qualiflow - Daily Reports`), click **Test Connection**, and enable automation in **Automation Settings**.
