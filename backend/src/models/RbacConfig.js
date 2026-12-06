import mongoose from 'mongoose';

const rbacConfigSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'default' },
    rolePermissions: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    updatedBy: { type: String, default: '', trim: true, lowercase: true },
    updatedByName: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

export const RbacConfig = mongoose.model('RbacConfig', rbacConfigSchema);
