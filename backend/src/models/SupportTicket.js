import mongoose from 'mongoose';

const supportCounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { versionKey: false }
);

export const SupportCounter =
  mongoose.models.SupportCounter ||
  mongoose.model('SupportCounter', supportCounterSchema);

export const SUPPORT_AUDIENCES = ['Administration', 'Team'];
export const SUPPORT_CATEGORIES = [
  'Task / Inspection Workflow',
  'RBAC / Access Request',
  'PDF / Report Issue',
  'Account / Password',
  'Bug / UI Feedback',
  'Other',
];
export const SUPPORT_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
export const SUPPORT_STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];

const replySchema = new mongoose.Schema(
  {
    authorEmail: { type: String, default: '', trim: true, lowercase: true },
    authorName: { type: String, default: '', trim: true },
    authorRole: { type: String, default: '', trim: true },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    isResolutionNote: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const supportTicketSchema = new mongoose.Schema(
  {
    ticketNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    subject: {
      type: String,
      required: [true, 'Subject is required'],
      trim: true,
      maxlength: 180,
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
      trim: true,
      maxlength: 4000,
    },
    category: {
      type: String,
      enum: SUPPORT_CATEGORIES,
      default: 'Task / Inspection Workflow',
    },
    priority: {
      type: String,
      enum: SUPPORT_PRIORITIES,
      default: 'Medium',
    },
    audience: {
      type: String,
      enum: SUPPORT_AUDIENCES,
      default: 'Administration',
    },
    status: {
      type: String,
      enum: SUPPORT_STATUSES,
      default: 'Open',
      index: true,
    },
    linkedRef: {
      type: String,
      default: '',
      trim: true,
      maxlength: 80,
    },
    createdByEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    createdByName: {
      type: String,
      default: '',
      trim: true,
    },
    createdByRole: {
      type: String,
      default: '',
      trim: true,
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
    replies: {
      type: [replySchema],
      default: [],
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export const SupportTicket =
  mongoose.models.SupportTicket ||
  mongoose.model('SupportTicket', supportTicketSchema);
