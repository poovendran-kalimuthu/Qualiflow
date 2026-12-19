import mongoose from 'mongoose';

export const DIR_STATUSES = ['Draft', 'Pending Approval', 'Approved', 'Returned'];
export const DIR_ENTRY_TYPES = ['manual', 'iir_completed', 'iir_partial'];
export const DIR_EDIT_REQUEST_STATUSES = ['None', 'Pending', 'Approved', 'Rejected'];

const dirCounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { versionKey: false }
);

export const DirCounter = mongoose.model('DirCounter', dirCounterSchema);

const dirEntrySchema = new mongoose.Schema(
  {
    slNo: { type: Number, required: true },
    entryType: { type: String, enum: DIR_ENTRY_TYPES, default: 'manual' },
    taskId: { type: String, default: '' },
    taskCode: { type: String, default: '' },
    refNumber: { type: String, default: '' },
    qcCategory: { type: String, default: '', trim: true },
    partName: { type: String, default: '', trim: true },
    startTime: { type: String, default: '', trim: true },
    endTime: { type: String, default: '', trim: true },
    actualMinutes: { type: Number, default: 0 },
    actualWorkedHours: { type: Number, default: 0 },
    manualWorkedHours: { type: Number, default: 0 },
    qtyInspected: { type: Number, default: 0 },
    qtyPassed: { type: Number, default: 0 },
    qtyFailed: { type: Number, default: 0 },
    remarks: { type: String, default: '', trim: true },
    linkedLocked: { type: Boolean, default: false },
  },
  { _id: false }
);

const dirSchema = new mongoose.Schema(
  {
    dirNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    reportDate: {
      type: String,
      required: [true, 'Report date (YYYY-MM-DD) is required'],
      trim: true,
      index: true,
    },
    company: {
      type: String,
      default: 'Sectorqube Technolabs Pvt. Ltd.',
      trim: true,
    },
    department: {
      type: String,
      default: 'Quality Control (QC)',
      trim: true,
    },
    staffName: {
      type: String,
      required: true,
      trim: true,
    },
    staffEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    staffRole: {
      type: String,
      default: 'QC Inspector',
      trim: true,
    },
    entries: {
      type: [dirEntrySchema],
      default: [],
    },
    totals: {
      plannedWorkedHours: { type: Number, default: 0 },
      plannedWorkedMinutes: { type: Number, default: 0 },
      shortageHours: { type: Number, default: 0 },
      shortageMinutes: { type: Number, default: 0 },
      totalManualWorkedHours: { type: Number, default: 0 },
      totalActualWorkedHours: { type: Number, default: 0 },
      totalActualMinutes: { type: Number, default: 0 },
      totalQtyInspected: { type: Number, default: 0 },
      totalQtyPassed: { type: Number, default: 0 },
      totalQtyFailed: { type: Number, default: 0 },
    },
    overallRemarks: {
      type: String,
      default: '',
      trim: true,
    },
    status: {
      type: String,
      enum: DIR_STATUSES,
      default: 'Draft',
      index: true,
    },
    submissionDate: {
      type: String,
      default: '',
      trim: true,
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: String, default: '', trim: true, lowercase: true },
    submittedByName: { type: String, default: '', trim: true },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: String, default: '', trim: true, lowercase: true },
    approvedByName: { type: String, default: '', trim: true },
    managerNotes: { type: String, default: '', trim: true },
    editUnlocked: { type: Boolean, default: false },
    allowLinkedFieldEdit: { type: Boolean, default: false },
    editRequest: {
      status: {
        type: String,
        enum: DIR_EDIT_REQUEST_STATUSES,
        default: 'None',
      },
      scope: {
        type: String,
        enum: ['dir', 'linked_fields', 'both'],
        default: 'dir',
      },
      reason: { type: String, default: '', trim: true },
      requestedAt: { type: Date, default: null },
      requestedBy: { type: String, default: '', trim: true, lowercase: true },
      requestedByName: { type: String, default: '', trim: true },
      reviewedAt: { type: Date, default: null },
      reviewedBy: { type: String, default: '', trim: true, lowercase: true },
      reviewedByName: { type: String, default: '', trim: true },
      reviewNotes: { type: String, default: '', trim: true },
    },
  },
  { timestamps: true }
);

dirSchema.index({ staffEmail: 1, reportDate: 1 });
dirSchema.index({ reportDate: -1, updatedAt: -1 });
dirSchema.index({ status: 1, reportDate: -1 });

export const Dir = mongoose.model('Dir', dirSchema);
