import mongoose from 'mongoose';

export const MASTER_REFERENCE_TYPES = ['vendor', 'part', 'device'];

const masterReferenceSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: MASTER_REFERENCE_TYPES,
      required: true,
      index: true,
    },
    value: {
      type: String,
      required: true,
      trim: true,
    },
    normalizedValue: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    createdBy: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true }
);

masterReferenceSchema.index({ type: 1, normalizedValue: 1 }, { unique: true });

export const MasterReference = mongoose.model('MasterReference', masterReferenceSchema);
