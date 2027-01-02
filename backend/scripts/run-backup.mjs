#!/usr/bin/env node
/**
 * Standalone Automated Database Backup Runner.
 * Runs cleanly inside GitHub Actions (11:55 PM IST daily) or any cron/CLI
 * environment completely independent of the Render backend's availability.
 */
import '../src/config/env.js';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { createDatabaseBackup } from '../src/services/backupService.js';
import { redactMongoUri } from '../src/utils/mongoTools.js';

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

async function main() {
  const force = hasFlag('force') || process.env.BACKUP_FORCE === 'true';
  const backupType = hasFlag('manual') ? 'manual' : 'scheduled';
  const triggerSource =
    process.env.GITHUB_ACTIONS === 'true' ? 'github_actions' : 'api';
  const initiatedBy =
    process.env.GITHUB_ACTOR
      ? `github-actions:${process.env.GITHUB_ACTOR}`
      : 'github-actions-scheduler';

  console.log(
    `[QMS Backup Runner] Starting ${backupType} backup (source=${triggerSource}, force=${force})...`
  );

  const conn = await connectDB({ autoReconnect: false });
  if (!conn || mongoose.connection.readyState !== 1) {
    throw new Error('Could not establish MongoDB connection for backup runner.');
  }

  const result = await createDatabaseBackup({
    organizationId: process.env.BACKUP_ORGANIZATION_ID || 'default',
    backupType,
    triggerSource,
    initiatedBy,
    force,
  });

  if (result.skippedDuplicate) {
    console.log(
      `[QMS Backup Runner] Duplicate backup prevented cleanly: ${result.backup?.filename} (${result.backup?.driveFileId || 'verified'}).`
    );
    return;
  }

  const b = result.backup || {};
  console.log('[QMS Backup Runner] Backup completed and verified.');
  console.log(
    JSON.stringify(
      {
        backupId: b.backupId,
        filename: b.filename,
        sizeBytes: b.sizeBytes,
        collectionsCount: b.collectionsCount,
        documentsCount: b.documentsCount,
        indexesCount: b.indexesCount,
        driveFileId: b.driveFileId,
        driveWebViewLink: b.driveWebViewLink,
        uploadVerified: b.uploadVerified,
        status: b.status,
        durationMs: b.durationMs,
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error('[QMS Backup Runner] FAILED:', redactMongoUri(err?.message || err));
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => {});
  });
