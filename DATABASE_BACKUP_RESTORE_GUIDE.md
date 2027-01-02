# IKIN QMS — Automated MongoDB Backup & Complete Database Restore Guide

## Architecture Overview

1. **Automated Daily Backups (Independent of Render):**
   - Executed by `.github/workflows/daily-db-backup.yml` at **11:55 PM IST (`25 18 * * *` UTC)** on `ubuntu-latest`.
   - Connects directly to MongoDB Atlas via `MONGO_URI`, runs `mongodump --archive=... --gzip` (all collections, documents, and indexes), validates archive integrity + checksums, uploads to Google Drive under `QMS Database Backups/<Year>/<Month>/<DD-MM-YYYY>/QMS_Backup_DD-MM-YYYY_HH-mm.gz`, verifies the Drive upload via `drive.files.get`, prevents duplicate uploads, and writes metadata into `backuprecords` & `backupauditlogs`.
   - Reuses existing QMS Google Drive OAuth integration (`GoogleDriveIntegration` encrypted refresh token) with optional `GOOGLE_DRIVE_REFRESH_TOKEN` fallback for standalone runs.

2. **Backup Management & Guarded Restore Dashboard (Admin Only):**
   - Route: `/admin/database-backup` (`Administration` role strictly enforced on backend & frontend).
   - Displays Last Successful Backup, Next Scheduled Backup (11:55 PM IST), Successful/Failed counts, Latest Backup Size, Backup History (`Backup Now`, `Download`, `Open Google Drive`, `Restore`), Restoration History, Security Audit Log, and Schedule & Recovery diagnostics.

3. **Safe 10-Stage Database Replacement & Disaster Recovery:**
   - Supports **Staging DB testing** (`qualiflow_staging` or `MONGO_STAGING_URI`) before **Production DB replacement**.
   - Requires explicit Admin confirmation + typing `RESTORE`.
   - Automatically dumps current production DB and uploads the **Pre-Restore Recovery Backup** to a separate Drive folder (`QMS Pre-Restore Backups/`) before entering Maintenance Mode (`503` on app writes).
   - Validates gzip CRC, SHA-256 checksum, MongoDB BSON prelude namespaces, and QMS core collections, runs temporary database pre-flight verification where cluster permissions allow, restores via `mongorestore --drop --nsFrom --nsTo`, drops obsolete collections absent from the archive, reconciles control-plane logs so backup/restore history is never lost, verifies restored collections/connectivity, and automatically rolls back using the pre-restore archive if restoration fails.

---

## Required Environment Variables (Render Backend)

| Variable | Required | Description |
| --- | --- | --- |
| `MONGO_URI` | Yes | MongoDB Atlas connection URI (`mongodb+srv://...`) |
| `JWT_SECRET` | Yes | Secret for QMS JWT & Drive OAuth state |
| `AUTOMATION_TOKEN_ENCRYPTION_KEY` | Yes | 32+ char key encrypting Google Drive OAuth tokens in MongoDB |
| `GOOGLE_DRIVE_CLIENT_ID` | Yes | Existing Google Cloud OAuth Client ID |
| `GOOGLE_DRIVE_CLIENT_SECRET` | Yes | Existing Google Cloud OAuth Client Secret |
| `GOOGLE_DRIVE_REDIRECT_URI` | Yes | `https://<render-service>.onrender.com/api/automation/drive/callback` |
| `FRONTEND_APP_URL` | Yes | Vercel app URL (`https://ikinqms.poovendran.in`) |
| `MONGO_STAGING_DB` | Recommended | Staging DB name for restore tests (default: `<prodDb>_staging`) |
| `MONGO_STAGING_URI` | Optional | Separate cluster/URI for staging tests if not on same cluster |
| `BACKUP_DRIVE_ROOT_FOLDER` | Optional | Defaults to `QMS Database Backups` |
| `BACKUP_DRIVE_PRERESTORE_FOLDER` | Optional | Defaults to `QMS Pre-Restore Backups` |
| `GOOGLE_DRIVE_BACKUP_ROOT_FOLDER_ID` | Optional | Explicit Drive folder ID for backups root |
| `GOOGLE_DRIVE_PRERESTORE_ROOT_FOLDER_ID` | Optional | Explicit Drive folder ID for pre-restore backups root |
| `GOOGLE_DRIVE_REFRESH_TOKEN` | Optional | Standalone OAuth refresh token fallback if DB token absent |
| `BACKUP_ALERT_EMAILS` | Optional | Comma-separated emails for scheduled failure alerts (requires `SMTP_*`) |
| `MONGODUMP_PATH` / `MONGORESTORE_PATH` / `MONGODB_TOOLS_BIN_DIR` | Optional | Explicit paths if Database Tools are in custom locations |

---

## Required GitHub Actions Secrets

In **Repository Settings -> Secrets and variables -> Actions**:

| Secret | Required | Notes |
| --- | --- | --- |
| `MONGO_URI` | Yes | Same production MongoDB Atlas URI |
| `AUTOMATION_TOKEN_ENCRYPTION_KEY` | Yes | Exact match with Render so runner decrypts stored Drive OAuth tokens |
| `JWT_SECRET` | Recommended | Exact match with Render fallback encryption derivation |
| `GOOGLE_DRIVE_CLIENT_ID` | Yes | Google OAuth Client ID |
| `GOOGLE_DRIVE_CLIENT_SECRET` | Yes | Google OAuth Client Secret |
| `GOOGLE_DRIVE_REDIRECT_URI` | Yes | Redirect URI matching OAuth client |
| `GOOGLE_DRIVE_REFRESH_TOKEN` | Optional | Fallback refresh token if Drive is not linked in DB or DB encryption key differs |
| `GOOGLE_DRIVE_BACKUP_ROOT_FOLDER_ID` | Optional | Explicit Drive folder ID override |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `BACKUP_ALERT_EMAILS` | Optional | Email notifications on scheduled backup failures |

---

## Deployment Instructions (Render + Vercel + GitHub Actions)

### 1. Render (Backend Service)
- Set **Root Directory** to `backend` (or keep repo root with `--prefix backend`).
- **Build Command**:
  ```bash
  npm ci && npm run install:mongo-tools
  ```
  This installs official MongoDB Database Tools (`mongodump` and `mongorestore`) into `backend/.bin/mongo-tools/bin` during build. (As an extra safeguard, on Linux x64 hosts `mongoTools.js` can also auto-install missing tools cleanly at runtime into `/tmp/qms-mongo-tools`.)
- **Start Command**:
  ```bash
  npm start
  ```
- Verify all environment variables above are set in Render -> Environment.

### 2. Vercel (Frontend Service)
- No new secrets required on Vercel (all Mongo URIs and Google OAuth tokens stay strictly on Render/GitHub Actions).
- Standard Vite build (`npm --prefix frontend-react run build`) picks up the new **Backup & Restore** console automatically under `Administration`.

### 3. GitHub Actions Verification
- Push `.github/workflows/daily-db-backup.yml` to the default branch.
- Trigger a manual test from GitHub -> **Actions -> Daily QMS MongoDB Automated Backup -> Run workflow** (`force=true`) and confirm:
  - `mongodump --version` succeeds.
  - `.gz` archive is uploaded to `QMS Database Backups/Year/Month/Date/QMS_Backup_DD-MM-YYYY_HH-mm.gz` and verified.
  - Backup appears immediately in the QMS **Backup & Restore** dashboard.

### 4. Staging Test Procedure Before Production Restore
1. Select any verified backup row -> click **Restore**.
2. Keep **Staging Database (`qualiflow_staging`)** selected, check confirmation, type `RESTORE`, and run.
3. Confirm all stages pass cleanly without affecting live production users or writes.
4. Only after staging verification passes, repeat with **Production Database** if needed.
