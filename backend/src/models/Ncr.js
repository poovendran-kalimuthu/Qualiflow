import mongoose from 'mongoose';

export const NCR_STATUSES = [
  'Review',
  'Pending Approval',
  'DRN Issued',
  'Accepted with Deviation',
  'Conditionally Approved',
  'Approved',
  'Closed',
];

const ncrSchema = new mongoose.Schema(
  {
    ncrNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    taskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      required: true,
      index: true,
    },
    taskCode: { type: String, default: '', trim: true },
    iirNumber: { type: String, default: '', trim: true },
    title: { type: String, required: true, trim: true },
    category: { type: String, default: '', trim: true },
    subCategory: { type: String, default: '', trim: true },
    partName: { type: String, default: '', trim: true },
    partNumber: { type: String, default: '', trim: true },
    vendorName: { type: String, default: '', trim: true },
    grnNumber: { type: String, default: '', trim: true },
    receivedQty: { type: Number, default: 0 },
    sampledQty: { type: Number, default: 0 },
    acceptedQty: { type: Number, default: 0 },
    rejectedQty: { type: Number, default: 0 },
    rejections: [
      {
        qty: { type: Number, default: 0 },
        reason: { type: String, default: '', trim: true },
        observedMeasurement: { type: String, default: '', trim: true },
      },
    ],
    remarks: { type: String, default: '', trim: true },
    status: {
      type: String,
      enum: NCR_STATUSES,
      default: 'Review',
    },
    assignedToRole: { type: String, default: 'QC Manager', trim: true },
    assignedToEmail: { type: String, default: '', trim: true, lowercase: true },
    assignedToName: { type: String, default: '', trim: true },
    createdBy: { type: String, default: '', trim: true, lowercase: true },
    createdByName: { type: String, default: '', trim: true },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: String, default: '', trim: true, lowercase: true },
    reviewedByName: { type: String, default: '', trim: true },
    managerDecision: { type: String, default: '', trim: true },
    managerNotes: { type: String, default: '', trim: true },
    capa: {
      type: new mongoose.Schema(
        {
          rootCause: { type: String, default: '', trim: true },
          correctiveAction: { type: String, default: '', trim: true },
          preventiveAction: { type: String, default: '', trim: true },
          addedBy: { type: String, default: '', trim: true },
          addedByName: { type: String, default: '', trim: true },
          addedAt: { type: Date },
        },
        { _id: false }
      ),
      default: () => ({}),
    },
    capaActivities: [
      {
        _id: false,
        rejectionReason: { type: String, default: '', trim: true },
        rootCause: { type: String, default: '', trim: true },
        correctiveAction: { type: String, default: '', trim: true },
        preventiveAction: { type: String, default: '', trim: true },
        addedBy: { type: String, default: '', trim: true },
        addedByName: { type: String, default: '', trim: true },
        addedAt: { type: Date },
      },
    ],
    dispositionPath: {
      type: String,
      enum: ['', 'DRN', 'Accepted with Deviation', 'Conditionally Approved', 'Approved'],
      default: '',
    },
    proposedDisposition: {
      type: String,
      enum: ['', 'DRN', 'Move to IIR', 'Conditionally Approved', 'Accepted with Deviation'],
      default: '',
    },
    proposedConditionalQty: { type: Number, default: 0 },
    engineerNotes: { type: String, default: '', trim: true },
    submittedForApprovalAt: { type: Date, default: null },
    submittedForApprovalBy: { type: String, default: '', trim: true, lowercase: true },
    submittedForApprovalByName: { type: String, default: '', trim: true },
    conditionallyApprovedQty: { type: Number, default: 0 },
    rejectedToDrnQty: { type: Number, default: 0 },
    inspectorAcceptedQty: { type: Number, default: null },
    inspectorRejectedQty: { type: Number, default: null },
    postNcrActions: [
      {
        _id: false,
        type: { type: String, default: '', trim: true },
        label: { type: String, default: '', trim: true },
        qty: { type: Number, default: 0 },
        docNumber: { type: String, default: '', trim: true },
        ncrNumber: { type: String, default: '', trim: true },
        actorEmail: { type: String, default: '', trim: true },
        actorName: { type: String, default: '', trim: true },
        actedAt: { type: Date },
        notes: { type: String, default: '', trim: true },
      },
    ],
    conditionalApprovals: [
      {
        _id: false,
        qty: { type: Number, default: 0 },
        approvedBy: { type: String, default: '', trim: true },
        approvedByName: { type: String, default: '', trim: true },
        approvedAt: { type: Date },
        notes: { type: String, default: '', trim: true },
      },
    ],
    drnNumber: { type: String, default: '', trim: true, index: true },
    drnStatus: {
      type: String,
      enum: ['', 'Pending Approval', 'Approved'],
      default: '',
    },
    drnApprovedAt: { type: Date, default: null },
    drnApprovedBy: { type: String, default: '', trim: true, lowercase: true },
    drnApprovedByName: { type: String, default: '', trim: true },
    invoiceNumber: { type: String, default: '', trim: true },
    poNumber: { type: String, default: '', trim: true },
    drnApprovalConfirmation: {
      partName: { type: String, default: '', trim: true },
      partNumber: { type: String, default: '', trim: true },
      vendorName: { type: String, default: '', trim: true },
      rejectionReason: { type: String, default: '', trim: true },
      invoiceNumber: { type: String, default: '', trim: true },
      poNumber: { type: String, default: '', trim: true },
      confirmedBy: { type: String, default: '', trim: true, lowercase: true },
      confirmedByName: { type: String, default: '', trim: true },
      confirmedAt: { type: Date, default: null },
    },
    deviationRef: { type: String, default: '', trim: true },
    grnClosed: { type: Boolean, default: false },
    grnClosedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

ncrSchema.index({ status: 1, createdAt: -1 });
ncrSchema.index({ taskId: 1 });
ncrSchema.index({ grnClosed: 1, status: 1 });
ncrSchema.index({ drnStatus: 1, createdAt: -1 });

export const Ncr = mongoose.model('Ncr', ncrSchema);

const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

export const NcrCounter = mongoose.model('NcrCounter', counterSchema);
export const DrnCounter = mongoose.model('DrnCounter', counterSchema);
