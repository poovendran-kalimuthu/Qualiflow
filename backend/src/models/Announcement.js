import mongoose from 'mongoose';

const announcementCounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { versionKey: false }
);

export const AnnouncementCounter =
  mongoose.models.AnnouncementCounter ||
  mongoose.model('AnnouncementCounter', announcementCounterSchema);

export const ANNOUNCEMENT_CATEGORIES = [
  'Quality Alert',
  'General Notice',
  'SOP / Policy Update',
  'Maintenance / Downtime',
  'Safety / Compliance',
];

export const ANNOUNCEMENT_PRIORITIES = ['Info', 'Important', 'Critical'];

const acknowledgementEntrySchema = new mongoose.Schema(
  {
    userEmail: { type: String, required: true, trim: true, lowercase: true },
    userName: { type: String, default: '', trim: true },
    userRole: { type: String, default: '', trim: true },
    acknowledgedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const announcementSchema = new mongoose.Schema(
  {
    announcementNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Announcement title is required'],
      trim: true,
      maxlength: 200,
    },
    message: {
      type: String,
      required: [true, 'Announcement message is required'],
      trim: true,
      maxlength: 6000,
    },
    category: {
      type: String,
      enum: ANNOUNCEMENT_CATEGORIES,
      default: 'General Notice',
    },
    priority: {
      type: String,
      enum: ANNOUNCEMENT_PRIORITIES,
      default: 'Important',
    },
    targetRoles: {
      type: [String],
      default: ['All'],
    },
    active: {
      type: Boolean,
      default: true,
      index: true,
    },
    createdByEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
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
    acknowledgements: {
      type: [acknowledgementEntrySchema],
      default: [],
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export const Announcement =
  mongoose.models.Announcement ||
  mongoose.model('Announcement', announcementSchema);
