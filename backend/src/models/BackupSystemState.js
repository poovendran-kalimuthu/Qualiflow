import mongoose from 'mongoose';

const backupSystemStateSchema = new mongoose.Schema(
  {
    organizationId: {
      type: String,
      default: 'default',
      trim: true,
      unique: true,
      index: true,
    },
    activeOperation: {
      operationType: {
        type: String,
        enum: ['', 'backup', 'restore', 'rollback'],
        default: '',
      },
      operationId: { type: String, default: '', trim: true },
      lockOwner: { type: String, default: '', trim: true },
      initiatedBy: { type: String, default: '', trim: true },
      startedAt: { type: Date, default: null },
      expiresAt: { type: Date, default: null },
    },
    maintenanceMode: {
      enabled: { type: Boolean, default: false },
      reason: { type: String, default: '', trim: true },
      restoreId: { type: String, default: '', trim: true },
      enabledBy: { type: String, default: '', trim: true },
      enabledAt: { type: Date, default: null },
    },
    schedule: {
      enabled: { type: Boolean, default: true },
      cronExpression: { type: String, default: '25 18 * * *', trim: true }, // 11:55 PM IST
      executionTimeIst: { type: String, default: '23:55', trim: true },
      timezone: { type: String, default: 'Asia/Kolkata', trim: true },
      lastScheduledDateIst: { type: String, default: '', trim: true },
    },
  },
  { timestamps: true }
);

export const BackupSystemState =
  mongoose.models.BackupSystemState ||
  mongoose.model('BackupSystemState', backupSystemStateSchema);
