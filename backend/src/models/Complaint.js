import mongoose from 'mongoose';

const complaintCounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { versionKey: false }
);

export const ComplaintCounter =
  mongoose.models.ComplaintCounter ||
  mongoose.model('ComplaintCounter', complaintCounterSchema);

const complaintProductSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 160,
    },
    createdByEmail: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
    },
  },
  { timestamps: true, versionKey: false }
);

export const ComplaintProduct =
  mongoose.models.ComplaintProduct ||
  mongoose.model('ComplaintProduct', complaintProductSchema);

export const COMPLAINT_TYPES = [
  'Customer Complaint',
  'Field Failure',
  'Warranty Failure',
  'Installation Failure',
  'Warranty Return',
];

export const COMPLAINT_REPORTED_BY = [
  'Customer',
  'Service Team',
  'Installation Team',
  'Operation Team',
  'Internal Team',
];

export const COMPLAINT_OCCURRENCES = [
  'First Occurrence',
  'Repeated Occurrence',
  'Intermittent Occurrence',
];

export const COMPLAINT_WORKING_CONDITIONS = [
  'Down / Non-Operational',
  'Partially Working',
  'Operational (Degraded)',
  'Replaced at Site',
  'Under Bypass / Containment',
];

export const COMPLAINT_SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];

export const COMPLAINT_CATEGORIES = [
  'Hardware Failure',
  'Firmware / Electronics',
  'Mechanical / Structural',
  'Assembly / Sub-Assembly',
  'Installation / Commissioning',
  'Cosmetic / Packaging',
  'Documentation / Other',
];

export const COMPLAINT_STATUSES = [
  'Registered',
  'Under Investigation',
  'R&D Investigation',
  'Assembly Team Review & Implementation',
  'Procurement Team Review & Implementation',
  'CAPA In Progress',
  'Resolved',
  'Closed',
];

const complaintActivitySchema = new mongoose.Schema(
  {
    actorEmail: { type: String, default: '', trim: true, lowercase: true },
    actorName: { type: String, default: '', trim: true },
    actorRole: { type: String, default: '', trim: true },
    action: { type: String, required: true, trim: true },
    note: { type: String, default: '', trim: true, maxlength: 2000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const departmentRouteSchema = new mongoose.Schema(
  {
    department: { type: String, required: true, trim: true, maxlength: 120 },
    assignedToEmail: { type: String, default: '', trim: true, lowercase: true },
    assignedToName: { type: String, default: '', trim: true, maxlength: 120 },
    assignedByEmail: { type: String, default: '', trim: true, lowercase: true },
    assignedByName: { type: String, default: '', trim: true, maxlength: 120 },
    instructionNote: { type: String, default: '', trim: true, maxlength: 1000 },
    assignedAt: { type: Date, default: Date.now },
    status: {
      type: String,
      enum: ['Pending Report', 'Completed'],
      default: 'Pending Report',
    },
    reportText: { type: String, default: '', trim: true, maxlength: 4000 },
    comments: { type: String, default: '', trim: true, maxlength: 2000 },
    submittedByEmail: { type: String, default: '', trim: true, lowercase: true },
    submittedByName: { type: String, default: '', trim: true, maxlength: 120 },
    submittedAt: { type: Date, default: null },
  },
  { _id: true }
);

const complaintSchema = new mongoose.Schema(
  {
    complaintNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    recordType: {
      type: String,
      enum: COMPLAINT_TYPES,
      default: 'Customer Complaint',
    },
    issueReportedBy: {
      type: String,
      default: 'Customer',
      trim: true,
      maxlength: 80,
    },
    reportedPersonName: {
      type: String,
      default: '',
      trim: true,
      maxlength: 140,
    },
    customerName: {
      type: String,
      required: [true, 'Customer name is required'],
      trim: true,
      maxlength: 160,
    },
    siteLocation: {
      type: String,
      default: '',
      trim: true,
      maxlength: 180,
    },
    customerContact: {
      type: String,
      default: '',
      trim: true,
      maxlength: 140,
    },
    deviceModel: {
      type: String,
      required: [true, 'Product name is required'],
      trim: true,
      maxlength: 160,
    },
    serialOrBatchNo: {
      type: String,
      default: '',
      trim: true,
      maxlength: 100,
    },
    productionOrderNo: {
      type: String,
      default: '',
      trim: true,
      maxlength: 80,
    },
    installationDate: {
      type: String,
      default: '',
      trim: true,
    },
    failureDate: {
      type: String,
      default: '',
      trim: true,
    },
    failureOccurrence: {
      type: String,
      default: 'First Occurrence',
      trim: true,
      maxlength: 80,
    },
    workingCondition: {
      type: String,
      default: '',
      trim: true,
      maxlength: 140,
    },
    issueTitle: {
      type: String,
      default: '',
      trim: true,
      maxlength: 200,
    },
    severity: {
      type: String,
      enum: COMPLAINT_SEVERITIES,
      default: 'Medium',
    },
    defectCategory: {
      type: String,
      enum: COMPLAINT_CATEGORIES,
      default: 'Hardware Failure',
    },
    affectedQty: {
      type: Number,
      min: 1,
      default: 1,
    },
    failureDescription: {
      type: String,
      required: [true, 'Failure / complaint description is required'],
      trim: true,
      maxlength: 4000,
    },
    immediateContainment: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
    },
    rootCause: {
      type: String,
      default: '',
      trim: true,
      maxlength: 3000,
    },
    correctiveAction: {
      type: String,
      default: '',
      trim: true,
      maxlength: 3000,
    },
    preventiveAction: {
      type: String,
      default: '',
      trim: true,
      maxlength: 3000,
    },
    linkedRef: {
      type: String,
      default: '',
      trim: true,
      maxlength: 80,
    },
    status: {
      type: String,
      enum: COMPLAINT_STATUSES,
      default: 'Registered',
      index: true,
    },
    assignedToEmail: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
    },
    assignedToName: {
      type: String,
      default: '',
      trim: true,
    },
    departmentRoutes: {
      type: [departmentRouteSchema],
      default: [],
    },
    registeredByEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    registeredByName: {
      type: String,
      default: '',
      trim: true,
    },
    registeredByRole: {
      type: String,
      default: '',
      trim: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    resolvedByEmail: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
    },
    resolvedByName: {
      type: String,
      default: '',
      trim: true,
    },
    activityLog: {
      type: [complaintActivitySchema],
      default: [],
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

complaintSchema.index({ status: 1, updatedAt: -1 });
complaintSchema.index({ updatedAt: -1, createdAt: -1 });

export const Complaint =
  mongoose.models.Complaint || mongoose.model('Complaint', complaintSchema);
