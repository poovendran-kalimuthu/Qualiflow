import mongoose from 'mongoose';

const generatedReportSchema = new mongoose.Schema(
  {
    organizationId: {
      type: String,
      default: 'default',
      trim: true,
      index: true,
    },
    executionId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    reportDate: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    reportKey: {
      type: String,
      required: true,
      trim: true,
    },
    reportName: {
      type: String,
      required: true,
      trim: true,
    },
    format: {
      type: String,
      enum: ['pdf', 'xlsx'],
      required: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
    },
    driveFolderId: {
      type: String,
      default: '',
      trim: true,
    },
    driveFileId: {
      type: String,
      default: '',
      trim: true,
    },
    driveFileUrl: {
      type: String,
      default: '',
      trim: true,
    },
    sizeBytes: {
      type: Number,
      default: 0,
    },
    recordCount: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['generated', 'uploaded', 'failed', 'skipped_empty'],
      default: 'generated',
    },
    error: {
      type: String,
      default: '',
      trim: true,
    },
  },
  { timestamps: true }
);

generatedReportSchema.index(
  { organizationId: 1, reportDate: 1, reportKey: 1, format: 1 },
  { unique: true }
);

export const GeneratedReport = mongoose.model('GeneratedReport', generatedReportSchema);
