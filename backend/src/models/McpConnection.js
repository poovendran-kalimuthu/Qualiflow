import mongoose from 'mongoose';

const mcpConnectionSchema = new mongoose.Schema(
  {
    connectionId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    organizationId: {
      type: String,
      default: 'default',
      trim: true,
      index: true,
    },
    clientId: {
      type: String,
      required: true,
      trim: true,
    },
    clientName: {
      type: String,
      default: 'ChatGPT Connector',
      trim: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    userEmail: {
      type: String,
      required: true,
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
    scopes: {
      type: [String],
      default: ['qms:read'],
    },
    refreshTokenHash: {
      type: String,
      default: '',
      select: false,
    },
    status: {
      type: String,
      enum: ['active', 'revoked', 'expired'],
      default: 'active',
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    lastUsedAt: {
      type: Date,
      default: null,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedBy: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
    },
    revokeReason: {
      type: String,
      default: '',
      trim: true,
    },
  },
  { timestamps: true }
);

mcpConnectionSchema.index({ organizationId: 1, userEmail: 1, status: 1 });

export const McpConnection =
  mongoose.models.McpConnection || mongoose.model('McpConnection', mcpConnectionSchema);
