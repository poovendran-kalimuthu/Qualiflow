import mongoose from 'mongoose';

const backupAuditLogSchema = new mongoose.Schema(
  {
    auditId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    organizationId: {
      type: String,
      default: 'default',
      trim: true,
      index: true,
    },
    action: {
      type: String,
      enum: [
        'BACKUP_MANUAL_TRIGGERED',
        'BACKUP_SCHEDULED_TRIGGERED',
        'BACKUP_COMPLETED',
        'BACKUP_DUPLICATE_SKIPPED',
        'BACKUP_FAILED',
        'BACKUP_DOWNLOADED',
        'BACKUP_OPENED_DRIVE',
        'BACKUP_SYNCED_DRIVE',
        'RESTORE_INITIATED',
        'RESTORE_STAGING_INITIATED',
        'RESTORE_COMPLETED',
        'RESTORE_FAILED',
        'RESTORE_ROLLED_BACK',
        'ROLLBACK_EXECUTED',
        'MAINTENANCE_ENABLED',
        'MAINTENANCE_DISABLED',
        'CONCURRENT_OP_BLOCKED',
        'STALE_LOCK_CLEARED',
        'UNAUTHORIZED_ACCESS_ATTEMPT',
      ],
      required: true,
      index: true,
    },
    actorId: {
      type: String,
      default: '',
      trim: true,
    },
    actorEmail: {
      type: String,
      default: '',
      trim: true,
    },
    actorRole: {
      type: String,
      default: '',
      trim: true,
    },
    ipAddress: {
      type: String,
      default: '',
      trim: true,
    },
    userAgent: {
      type: String,
      default: '',
      trim: true,
    },
    targetType: {
      type: String,
      enum: ['backup', 'restore', 'maintenance', 'drive', 'system'],
      default: 'backup',
    },
    targetId: {
      type: String,
      default: '',
      trim: true,
    },
    status: {
      type: String,
      enum: ['success', 'failure', 'blocked'],
      default: 'success',
      index: true,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
  },
  { timestamps: true }
);

backupAuditLogSchema.index({ organizationId: 1, createdAt: -1 });

export const BackupAuditLog =
  mongoose.models.BackupAuditLog || mongoose.model('BackupAuditLog', backupAuditLogSchema);
