import mongoose from 'mongoose';

export const AUTOMATION_STATUSES = [
  'Scheduled',
  'Pending',
  'Generating Reports',
  'Uploading',
  'Completed',
  'Partially Completed',
  'Failed',
  'Retrying',
  'Cancelled',
];

const automationJobSchema = new mongoose.Schema(
  {
    organizationId: {
      type: String,
      default: 'default',
      trim: true,
      index: true,
    },
    reportDate: {
      type: String, // YYYY-MM-DD in Asia/Kolkata
      required: true,
      trim: true,
      index: true,
    },
    triggerType: {
      type: String,
      enum: ['automatic', 'manual', 'historical', 'retry'],
      default: 'automatic',
    },
    status: {
      type: String,
      enum: AUTOMATION_STATUSES,
      default: 'Scheduled',
      index: true,
    },
    lockOwner: {
      type: String,
      default: '',
      trim: true,
    },
    lockedAt: {
      type: Date,
      default: null,
    },
    lockExpiresAt: {
      type: Date,
      default: null,
    },
    retryCount: {
      type: Number,
      default: 0,
    },
    maxRetries: {
      type: Number,
      default: 3,
    },
    nextRetryAt: {
      type: Date,
      default: null,
      index: true,
    },
    scheduledFor: {
      type: Date,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
      default: '',
      trim: true,
    },
    initiatedBy: {
      type: String,
      default: 'system-scheduler',
      trim: true,
    },
    lastExecutionId: {
      type: String,
      default: '',
      trim: true,
    },
  },
  { timestamps: true }
);

automationJobSchema.index({ organizationId: 1, reportDate: 1 }, { unique: true });

export const AutomationJob = mongoose.model('AutomationJob', automationJobSchema);
