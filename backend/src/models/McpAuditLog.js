import mongoose from 'mongoose';

const mcpAuditLogSchema = new mongoose.Schema(
  {
    requestId: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },
    organizationId: {
      type: String,
      default: 'default',
      trim: true,
      index: true,
    },
    connectionId: {
      type: String,
      default: '',
      trim: true,
    },
    userEmail: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
      index: true,
    },
    userName: {
      type: String,
      default: '',
      trim: true,
    },
    userRole: {
      type: String,
      default: '',
      trim: true,
    },
    toolName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    category: {
      type: String,
      enum: ['system', 'read', 'report', 'automation'],
      default: 'read',
    },
    status: {
      type: String,
      enum: ['success', 'denied', 'error', 'timeout'],
      default: 'success',
      index: true,
    },
    durationMs: {
      type: Number,
      default: 0,
    },
    redactedArgs: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    resultSummary: {
      type: String,
      default: '',
      trim: true,
    },
    errorMessage: {
      type: String,
      default: '',
      trim: true,
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
      index: { expires: 0 },
    },
  },
  { timestamps: true }
);

mcpAuditLogSchema.index({ organizationId: 1, createdAt: -1 });
mcpAuditLogSchema.index({ toolName: 1, status: 1 });

export const McpAuditLog =
  mongoose.models.McpAuditLog || mongoose.model('McpAuditLog', mcpAuditLogSchema);
