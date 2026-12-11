import mongoose from 'mongoose';

const googleDriveIntegrationSchema = new mongoose.Schema(
  {
    organizationId: {
      type: String,
      default: 'default',
      trim: true,
      unique: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['disconnected', 'connected', 'expired', 'error'],
      default: 'disconnected',
      index: true,
    },
    accountEmail: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
    },
    accountName: {
      type: String,
      default: '',
      trim: true,
    },
    accountPicture: {
      type: String,
      default: '',
      trim: true,
    },
    encryptedRefreshToken: {
      type: String,
      default: '',
      select: false,
    },
    encryptedAccessToken: {
      type: String,
      default: '',
      select: false,
    },
    tokenExpiryDate: {
      type: Date,
      default: null,
    },
    scope: {
      type: String,
      default: '',
      trim: true,
    },
    rootFolderId: {
      type: String,
      default: '',
      trim: true,
    },
    rootFolderName: {
      type: String,
      default: 'Qualiflow - Daily Reports',
      trim: true,
    },
    lastTestedAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
      default: '',
      trim: true,
    },
    connectedBy: {
      type: String,
      default: '',
      trim: true,
    },
    connectedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

export const GoogleDriveIntegration = mongoose.model(
  'GoogleDriveIntegration',
  googleDriveIntegrationSchema
);
