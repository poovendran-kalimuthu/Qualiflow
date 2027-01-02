import mongoose from 'mongoose';

const backupRecordSchema = new mongoose.Schema(
  {
    backupId: {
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
    backupType: {
      type: String,
      enum: ['scheduled', 'manual', 'pre_restore'],
      default: 'manual',
      index: true,
    },
    databaseName: {
      type: String,
      required: true,
      trim: true,
    },
    filename: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    backupDateKey: {
      type: String, // DD-MM-YYYY IST
      required: true,
      trim: true,
      index: true,
    },
    isoDate: {
      type: String, // YYYY-MM-DD IST
      required: true,
      trim: true,
      index: true,
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
    sizeBytes: {
      type: Number,
      default: 0,
    },
    sha256: {
      type: String,
      default: '',
      trim: true,
      index: true,
    },
    md5: {
      type: String,
      default: '',
      trim: true,
    },
    collectionsCount: {
      type: Number,
      default: 0,
    },
    documentsCount: {
      type: Number,
      default: 0,
    },
    indexesCount: {
      type: Number,
      default: 0,
    },
    collectionsIncluded: {
      type: [String],
      default: [],
    },
    driveRootFolder: {
      type: String,
      default: 'QMS Database Backups',
      trim: true,
    },
    driveFolderId: {
      type: String,
      default: '',
      trim: true,
    },
    driveFolderUrl: {
      type: String,
      default: '',
      trim: true,
    },
    driveFileId: {
      type: String,
      default: '',
      trim: true,
      index: true,
    },
    driveWebViewLink: {
      type: String,
      default: '',
      trim: true,
    },
    uploadVerified: {
      type: Boolean,
      default: false,
    },
    uploadVerifiedAt: {
      type: Date,
      default: null,
    },
    duplicatePrevented: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ['running', 'completed', 'verified', 'failed'],
      default: 'running',
      index: true,
    },
    triggerSource: {
      type: String,
      enum: ['github_actions', 'admin_ui', 'api', 'pre_restore_hook', 'drive_sync'],
      default: 'admin_ui',
    },
    initiatedBy: {
      type: String,
      default: 'system',
      trim: true,
    },
    initiatedById: {
      type: String,
      default: '',
      trim: true,
    },
    durationMs: {
      type: Number,
      default: 0,
    },
    relatedRestoreId: {
      type: String,
      default: '',
      trim: true,
    },
    errorDetails: {
      type: String,
      default: '',
      trim: true,
    },
  },
  { timestamps: true }
);

backupRecordSchema.index({ organizationId: 1, timestamp: -1 });
backupRecordSchema.index({ organizationId: 1, status: 1, timestamp: -1 });
backupRecordSchema.index({ organizationId: 1, isoDate: 1, sha256: 1 });

export const BackupRecord =
  mongoose.models.BackupRecord || mongoose.model('BackupRecord', backupRecordSchema);
