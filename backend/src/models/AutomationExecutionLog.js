import mongoose from 'mongoose';
import { AUTOMATION_STATUSES } from './AutomationJob.js';

const executionFileLinkSchema = new mongoose.Schema(
  {
    reportKey: { type: String, required: true, trim: true },
    reportName: { type: String, required: true, trim: true },
    format: { type: String, enum: ['pdf', 'xlsx'], required: true },
    fileName: { type: String, required: true, trim: true },
    driveFileId: { type: String, default: '', trim: true },
    driveFileUrl: { type: String, default: '', trim: true },
    sizeBytes: { type: Number, default: 0 },
    recordCount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['uploaded', 'failed', 'skipped_empty', 'generated'],
      default: 'generated',
    },
    error: { type: String, default: '', trim: true },
  },
  { _id: false }
);

const automationExecutionLogSchema = new mongoose.Schema(
  {
    executionId: {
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
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AutomationJob',
      default: null,
    },
    reportDate: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    scheduledTime: {
      type: Date,
      default: null,
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    durationMs: {
      type: Number,
      default: 0,
    },
    triggerType: {
      type: String,
      enum: ['automatic', 'manual', 'historical', 'retry'],
      default: 'automatic',
    },
    generatedCount: {
      type: Number,
      default: 0,
    },
    uploadedCount: {
      type: Number,
      default: 0,
    },
    failedCount: {
      type: Number,
      default: 0,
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
    fileLinks: {
      type: [executionFileLinkSchema],
      default: [],
    },
    retryCount: {
      type: Number,
      default: 0,
    },
    errorDetails: {
      type: String,
      default: '',
      trim: true,
    },
    initiatedBy: {
      type: String,
      default: 'system-scheduler',
      trim: true,
    },
    status: {
      type: String,
      enum: AUTOMATION_STATUSES,
      default: 'Pending',
      index: true,
    },
  },
  { timestamps: true }
);

automationExecutionLogSchema.index({ organizationId: 1, createdAt: -1 });
automationExecutionLogSchema.index({ organizationId: 1, reportDate: 1, status: 1 });

export const AutomationExecutionLog = mongoose.model(
  'AutomationExecutionLog',
  automationExecutionLogSchema
);
