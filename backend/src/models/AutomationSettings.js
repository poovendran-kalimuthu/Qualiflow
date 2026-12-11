import mongoose from 'mongoose';

export const AUTOMATION_REPORT_CATALOG = [
  { key: 'daily_quality_summary', label: 'Daily Quality Summary', defaultFormats: ['pdf'] },
  { key: 'iir_report', label: 'Inward Inspection Report (IIR)', defaultFormats: ['xlsx', 'pdf'] },
  { key: 'ncr_report', label: 'Non-Conformance Report (NCR)', defaultFormats: ['xlsx', 'pdf'] },
  { key: 'grn_report', label: 'Goods Received Note (GRN)', defaultFormats: ['xlsx'] },
  { key: 'drn_report', label: 'Delivery Rejection Note (DRN)', defaultFormats: ['xlsx', 'pdf'] },
  { key: 'inspection_report', label: 'Inspection Report', defaultFormats: ['xlsx'] },
  { key: 'rejection_summary', label: 'Rejection Summary', defaultFormats: ['pdf', 'xlsx'] },
  { key: 'pending_approvals', label: 'Pending Approvals', defaultFormats: ['xlsx'] },
  { key: 'supplier_performance', label: 'Supplier Performance Report', defaultFormats: ['xlsx'] },
  { key: 'conditional_approval', label: 'Conditional Approval Report', defaultFormats: ['xlsx'] },
];

export function buildDefaultSelectedReports() {
  return AUTOMATION_REPORT_CATALOG.map((item) => ({
    reportKey: item.key,
    reportName: item.label,
    enabled: true,
    formats: [...item.defaultFormats],
  }));
}

const reportSelectionSchema = new mongoose.Schema(
  {
    reportKey: {
      type: String,
      enum: AUTOMATION_REPORT_CATALOG.map((r) => r.key),
      required: true,
    },
    reportName: { type: String, required: true, trim: true },
    enabled: { type: Boolean, default: true },
    formats: {
      type: [String],
      enum: ['pdf', 'xlsx'],
      default: ['pdf'],
    },
  },
  { _id: false }
);

const automationSettingsSchema = new mongoose.Schema(
  {
    organizationId: {
      type: String,
      default: 'default',
      trim: true,
      unique: true,
      index: true,
    },
    automationName: {
      type: String,
      default: 'Daily QMS Report Archival',
      trim: true,
    },
    enabled: {
      type: Boolean,
      default: true,
    },
    frequency: {
      type: String,
      enum: ['daily', 'weekly', 'monthly'],
      default: 'daily',
    },
    executionTime: {
      type: String,
      default: '00:05',
      trim: true,
    },
    weeklyDay: {
      type: Number,
      min: 0,
      max: 6,
      default: 1,
    },
    monthlyDay: {
      type: Number,
      min: 1,
      max: 28,
      default: 1,
    },
    timezone: {
      type: String,
      default: 'Asia/Kolkata',
      trim: true,
    },
    selectedReports: {
      type: [reportSelectionSchema],
      default: buildDefaultSelectedReports,
    },
    driveRootFolderName: {
      type: String,
      default: 'Qualiflow - Daily Reports',
      trim: true,
    },
    driveRootFolderId: {
      type: String,
      default: '',
      trim: true,
    },
    emailRecipients: {
      type: [String],
      default: [],
    },
    notifyOnSuccess: {
      type: Boolean,
      default: true,
    },
    notifyOnFailure: {
      type: Boolean,
      default: true,
    },
    retryAttempts: {
      type: Number,
      min: 0,
      max: 10,
      default: 3,
    },
    retryIntervalMinutes: {
      type: Number,
      min: 1,
      max: 1440,
      default: 15,
    },
    emptyReportHandling: {
      type: String,
      enum: ['generate_empty', 'skip_empty'],
      default: 'generate_empty',
    },
    lastScheduledCheckAt: {
      type: Date,
      default: null,
    },
    updatedBy: {
      type: String,
      default: '',
      trim: true,
    },
  },
  { timestamps: true }
);

export const AutomationSettings = mongoose.model(
  'AutomationSettings',
  automationSettingsSchema
);
