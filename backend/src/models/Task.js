import mongoose from 'mongoose';

export const TASK_CATEGORIES = [
  'Inward Inspection',
  'Device Inspection',
  'Vendor-line Inspection',
];

export const TASK_SUBCATEGORIES_BY_CATEGORY = {
  'Inward Inspection': [
    'Mechanical components Inward',
    'Electrical & Electronics components Inward',
    'Bought - out (Consumables)',
    'Sub - Assembly QC',
  ],
  'Device Inspection': [
    'Intermediate QC',
    'Final QC',
    'Final Visual Inspection',
  ],
  'Vendor-line Inspection': [],
};

export const CHECKPOINT_SUBCATEGORIES = [
  'Electrical & Electronics components Inward',
  'Bought - out (Consumables)',
  'Sub - Assembly QC',
];

export const TASK_SUBCATEGORIES = Object.values(TASK_SUBCATEGORIES_BY_CATEGORY).flat();

export const TASK_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
export const TASK_STATUSES = ['To Do', 'In Progress', 'Review', 'Complete'];

const taskSchema = new mongoose.Schema(
  {
    taskCode: {
      type: String,
      required: [true, 'Task code is required'],
      unique: true,
      trim: true,
      uppercase: true,
    },
    title: {
      type: String,
      required: [true, 'Task title is required'],
      trim: true,
    },
    category: {
      type: String,
      enum: {
        values: TASK_CATEGORIES,
        message: `Category must be one of: ${TASK_CATEGORIES.join(', ')}`,
      },
      required: [true, 'Task category is required'],
    },
    subCategory: {
      type: String,
      default: '',
      trim: true,
    },
    priority: {
      type: String,
      enum: TASK_PRIORITIES,
      default: 'Medium',
    },
    status: {
      type: String,
      enum: TASK_STATUSES,
      default: 'To Do',
    },
    assignedTo: {
      type: String,
      default: 'Unassigned',
      trim: true,
    },
    assignedToEmail: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
    },
    assignedInspectors: [
      {
        _id: false,
        name: { type: String, default: '', trim: true },
        email: { type: String, default: '', trim: true, lowercase: true },
      },
    ],
    assignedBy: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
    },
    assignedByName: {
      type: String,
      default: '',
      trim: true,
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
    acceptedBy: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
    },
    acceptedByName: {
      type: String,
      default: '',
      trim: true,
    },
    iirNumber: {
      type: String,
      default: '',
      trim: true,
      index: true,
    },
    dueDate: {
      type: Date,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    splitGroup: {
      batchId: { type: String, default: '' },
      part: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
      totalLotQty: { type: Number, default: 0 },
    },
    createdBy: {
      type: String,
      default: '',
      trim: true,
    },
    createdByRole: {
      type: String,
      default: '',
      trim: true,
    },
    requiresTaskApproval: {
      type: Boolean,
      default: false,
    },
    taskApprovedAt: {
      type: Date,
      default: null,
    },
    taskApprovedBy: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
    },
    taskApprovedByName: {
      type: String,
      default: '',
      trim: true,
    },
    taskApprovalNotes: {
      type: String,
      default: '',
      trim: true,
    },
    iirReport: {
      type: new mongoose.Schema(
        {
          inspectionDate: { type: String, default: '' },
          sampleCount: { type: Number, default: 1 },
          receivedQty: { type: Number, default: 0 },
          sampledQty: { type: Number, default: 0 },
          acceptedQty: { type: Number, default: 0 },
          rejectedQty: { type: Number, default: 0 },
          inspectorAcceptedQty: { type: Number, default: null },
          inspectorRejectedQty: { type: Number, default: null },
          inspectorDisposition: { type: String, default: '' },
          conditionallyApprovedQty: { type: Number, default: 0 },
          rejectedToDrnQty: { type: Number, default: 0 },
          deviationRef: { type: String, default: '', trim: true },
          postNcrDisposition: { type: String, default: '', trim: true },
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
              ncrNumber: { type: String, default: '', trim: true },
              approvedBy: { type: String, default: '', trim: true },
              approvedByName: { type: String, default: '', trim: true },
              approvedAt: { type: Date },
              notes: { type: String, default: '', trim: true },
            },
          ],
          disposition: { type: String, default: 'Accepted' },
          ncrNumber: { type: String, default: '', trim: true },
          ncrId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ncr', default: null },
          drnNumber: { type: String, default: '', trim: true },
          grnClosed: { type: Boolean, default: false },
          grnClosedAt: { type: Date },
          reviewAssignedRole: { type: String, default: '', trim: true },
          submittedForReviewAt: { type: Date },
          submittedForReviewBy: { type: String, default: '', trim: true },
          submittedForReviewByName: { type: String, default: '', trim: true },
          inspectorCompletedAt: { type: Date },
          inspectorCompletedBy: { type: String, default: '', trim: true },
          inspectorCompletedByName: { type: String, default: '', trim: true },
          managerReviewNotes: { type: String, default: '', trim: true },
          reviewedAt: { type: Date },
          reviewedBy: { type: String, default: '', trim: true },
          reviewedByName: { type: String, default: '', trim: true },
          rejections: [
            {
              qty: { type: Number, default: 0 },
              reason: { type: String, default: '', trim: true },
              observedMeasurement: { type: String, default: '', trim: true },
            },
          ],
          virParts: [
            {
              _id: false,
              partKey: { type: String, default: '', trim: true },
              partName: { type: String, default: '', trim: true },
              deviceName: { type: String, default: '', trim: true },
              poNumber: { type: String, default: '', trim: true },
              receivedQty: { type: Number, default: 0 },
              drawingNumber: { type: String, default: '', trim: true },
              revNumber: { type: String, default: '', trim: true },
              sampledQty: { type: Number, default: 0 },
              acceptedQty: { type: Number, default: 0 },
              rejectedQty: { type: Number, default: 0 },
              disposition: { type: String, default: '', trim: true },
              rejectionReason: { type: String, default: '', trim: true },
              approvedForDispatch: { type: Boolean, default: false },
              dispatchedAt: { type: Date, default: null },
              dispatchedBy: { type: String, default: '', trim: true },
              dispatchedByName: { type: String, default: '', trim: true },
              returnedToVendor: { type: Boolean, default: false },
              returnedToVendorAt: { type: Date, default: null },
              returnedToVendorBy: { type: String, default: '', trim: true },
              returnedToVendorByName: { type: String, default: '', trim: true },
              dispatchApproved: { type: Boolean, default: false },
              dispatchUpdatedAt: { type: Date, default: null },
              dispatchUpdatedBy: { type: String, default: '', trim: true },
              dispatchUpdatedByName: { type: String, default: '', trim: true },
              dispatchNotes: { type: String, default: '', trim: true },
            },
          ],
          checks: [
            {
              partKey: { type: String, default: '', trim: true },
              partName: { type: String, default: '', trim: true },
              deviceName: { type: String, default: '', trim: true },
              parameter: { type: String, default: '', trim: true },
              specification: { type: String, default: '', trim: true },
              tolerancePlus: { type: String, default: '', trim: true },
              toleranceMinus: { type: String, default: '', trim: true },
              instrument: { type: String, default: '', trim: true },
              uom: { type: String, default: '', trim: true },
              sampleCount: { type: Number, default: 0 },
              samples: [{ type: String, default: '', trim: true }],
              testedQty: { type: Number, default: 0 },
              passedQty: { type: Number, default: 0 },
              rejectedQty: { type: Number, default: 0 },
              productId: { type: String, default: '', trim: true },
              reason: { type: String, default: '', trim: true },
              observed: { type: String, default: '', trim: true },
              result: { type: String, enum: ['', 'Pass', 'Fail', 'N/A'], default: '' },
              remarks: { type: String, default: '', trim: true },
            },
          ],
          remarks: { type: String, default: '', trim: true },
          completedAt: { type: Date },
          completedBy: { type: String, default: '', trim: true },
          completedByName: { type: String, default: '', trim: true },
          updatedAt: { type: Date },
        },
        { _id: false }
      ),
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

taskSchema.index({ category: 1, status: 1, createdAt: -1 });
taskSchema.index({ assignedToEmail: 1, status: 1, createdAt: -1 });
taskSchema.index({ 'assignedInspectors.email': 1, status: 1, createdAt: -1 });
taskSchema.index({ status: 1, updatedAt: -1 });
taskSchema.index({ createdAt: -1 });

export const Task = mongoose.model('Task', taskSchema);

const iirCounterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

export const IirCounter = mongoose.model('IirCounter', iirCounterSchema);
