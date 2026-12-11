import mongoose from 'mongoose';
import { ROLES } from '../config/rbac.js';

export function buildDefaultRoleMcpPolicy() {
  const map = {};
  for (const role of ROLES) {
    const isAdminOrManager = ['Administration', 'QC Manager'].includes(role);
    const isComplaintsOnly = [
      'Customer Support Manager (CSM)',
      'Current Product Support Manager (CPSM)',
    ].includes(role);
    map[role] = {
      enabled: !isComplaintsOnly,
      allowRead: !isComplaintsOnly,
      allowReports: isAdminOrManager || ['QC Engineer', 'QC Engineer Vendor Line'].includes(role),
      allowAutomation: isAdminOrManager,
    };
  }
  return map;
}

const mcpToolSettingsSchema = new mongoose.Schema(
  {
    organizationId: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
      trim: true,
      index: true,
    },
    enabled: {
      type: Boolean,
      default: true,
    },
    rateLimitPerMinute: {
      type: Number,
      default: 60,
      min: 5,
      max: 600,
    },
    toolTimeoutMs: {
      type: Number,
      default: 15000,
      min: 1000,
      max: 60000,
    },
    maxResultSize: {
      type: Number,
      default: 50,
      min: 5,
      max: 200,
    },
    auditRetentionDays: {
      type: Number,
      default: 90,
      min: 7,
      max: 365,
    },
    disabledTools: {
      type: [String],
      default: [],
    },
    rolePolicies: {
      type: mongoose.Schema.Types.Mixed,
      default: buildDefaultRoleMcpPolicy,
    },
    updatedBy: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
    },
    updatedByName: {
      type: String,
      default: '',
      trim: true,
    },
  },
  { timestamps: true }
);

export const McpToolSettings =
  mongoose.models.McpToolSettings || mongoose.model('McpToolSettings', mcpToolSettingsSchema);
