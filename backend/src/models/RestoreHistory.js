import mongoose from 'mongoose';

export const RESTORE_STAGES = [
  { stage: 1, status: 'preparing', label: 'Preparing restoration' },
  { stage: 2, status: 'backing_up_current', label: 'Creating current database backup' },
  { stage: 3, status: 'uploading_recovery_backup', label: 'Uploading recovery backup' },
  { stage: 4, status: 'downloading_backup', label: 'Downloading selected backup' },
  { stage: 5, status: 'validating_archive', label: 'Validating archive' },
  { stage: 6, status: 'enabling_maintenance', label: 'Enabling maintenance mode' },
  { stage: 7, status: 'restoring_database', label: 'Restoring database' },
  { stage: 8, status: 'verifying_database', label: 'Verifying database' },
  { stage: 9, status: 'restoring_availability', label: 'Restoring application availability' },
  { stage: 10, status: 'completed', label: 'Completed' },
];

const stageLogSchema = new mongoose.Schema(
  {
    stage: { type: Number, required: true },
    statusKey: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    state: {
      type: String,
      enum: ['pending', 'in_progress', 'completed', 'failed', 'skipped'],
      default: 'in_progress',
    },
    message: { type: String, default: '', trim: true },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const preRestoreRefSchema = new mongoose.Schema(
  {
    backupId: { type: String, default: '', trim: true },
    filename: { type: String, default: '', trim: true },
    driveFolderId: { type: String, default: '', trim: true },
    driveFolderUrl: { type: String, default: '', trim: true },
    driveFileId: { type: String, default: '', trim: true },
    driveWebViewLink: { type: String, default: '', trim: true },
    sizeBytes: { type: Number, default: 0 },
    sha256: { type: String, default: '', trim: true },
    createdAt: { type: Date, default: null },
  },
  { _id: false }
);

const restoredCollectionSummarySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    documents: { type: Number, default: 0 },
    indexes: { type: Number, default: 0 },
  },
  { _id: false }
);

const restoreHistorySchema = new mongoose.Schema(
  {
    restoreId: {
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
    administratorId: {
      type: String,
      required: true,
      trim: true,
    },
    administratorEmail: {
      type: String,
      default: '',
      trim: true,
    },
    administratorName: {
      type: String,
      default: '',
      trim: true,
    },
    selectedBackupId: {
      type: String,
      default: '',
      trim: true,
    },
    selectedBackupFilename: {
      type: String,
      required: true,
      trim: true,
    },
    backupDate: {
      type: Date,
      required: true,
    },
    targetMode: {
      type: String,
      enum: ['production', 'staging'],
      default: 'production',
      index: true,
    },
    targetDatabase: {
      type: String,
      default: '',
      trim: true,
    },
    restoreStartTime: {
      type: Date,
      default: Date.now,
      index: true,
    },
    restoreCompletionTime: {
      type: Date,
      default: null,
    },
    preRestoreBackupRef: {
      type: preRestoreRefSchema,
      default: () => ({}),
    },
    restorationStatus: {
      type: String,
      enum: [
        'preparing',
        'backing_up_current',
        'uploading_recovery_backup',
        'downloading_backup',
        'validating_archive',
        'enabling_maintenance',
        'restoring_database',
        'verifying_database',
        'restoring_availability',
        'completed',
        'failed',
        'rolled_back',
      ],
      default: 'preparing',
      index: true,
    },
    currentStage: {
      type: Number,
      default: 1,
    },
    currentStageLabel: {
      type: String,
      default: 'Preparing restoration',
      trim: true,
    },
    progressPercent: {
      type: Number,
      default: 0,
    },
    stageLogs: {
      type: [stageLogSchema],
      default: [],
    },
    droppedObsoleteCollections: {
      type: [String],
      default: [],
    },
    restoredCollections: {
      type: [restoredCollectionSummarySchema],
      default: [],
    },
    preFlightStagingDb: {
      type: String,
      default: '',
      trim: true,
    },
    preFlightVerified: {
      type: Boolean,
      default: false,
    },
    integrityCheck: {
      passed: { type: Boolean, default: false },
      databaseConnected: { type: Boolean, default: false },
      collectionsCount: { type: Number, default: 0 },
      documentsCount: { type: Number, default: 0 },
      indexesCount: { type: Number, default: 0 },
      criticalCollectionsVerified: { type: [String], default: [] },
      missingCriticalCollections: { type: [String], default: [] },
      details: { type: String, default: '', trim: true },
    },
    rollbackAttempted: {
      type: Boolean,
      default: false,
    },
    rollbackStatus: {
      type: String,
      enum: ['none', 'succeeded', 'failed'],
      default: 'none',
    },
    rollbackError: {
      type: String,
      default: '',
      trim: true,
    },
    errorDetails: {
      type: String,
      default: '',
      trim: true,
    },
    executionDurationMs: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

restoreHistorySchema.index({ organizationId: 1, restoreStartTime: -1 });
restoreHistorySchema.index({ organizationId: 1, restorationStatus: 1 });

export const RestoreHistory =
  mongoose.models.RestoreHistory || mongoose.model('RestoreHistory', restoreHistorySchema);
