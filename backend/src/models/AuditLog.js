import mongoose from 'mongoose';

export const AUDIT_EVENT_TYPES = [
  'LOGIN',
  'LOGOUT',
  'CONCURRENT_LOGIN_ALERT',
  'LOGIN_FAILED',
  'PASSWORD_CHANGED',
];

const auditLogSchema = new mongoose.Schema(
  {
    userId: { type: String, default: '', trim: true },
    email: { type: String, required: true, trim: true, lowercase: true, index: true },
    name: { type: String, default: '', trim: true },
    role: { type: String, default: '', trim: true },
    eventType: {
      type: String,
      enum: AUDIT_EVENT_TYPES,
      required: true,
      index: true,
    },
    authMethod: { type: String, default: 'jwt', trim: true },
    sessionId: { type: String, default: '', trim: true, index: true },
    ipAddress: { type: String, default: '', trim: true },
    userAgent: { type: String, default: '', trim: true },
    device: { type: String, default: '', trim: true },
    status: {
      type: String,
      enum: ['Success', 'Warning', 'Failed'],
      default: 'Success',
    },
    details: { type: String, default: '', trim: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

auditLogSchema.index({ createdAt: -1 });

export const AuditLog =
  mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);
