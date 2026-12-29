import mongoose from 'mongoose';

export const MASTER_REFERENCE_TYPES = [
  'vendor',
  'part',
  'device',
  'partNumber',
  'parameter',
  'rejectionReason',
];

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
    linkedValue: {
      type: String,
      trim: true,
      default: '',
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

export const DEFAULT_FORMAT_VARS = {
  companyName: 'Sectorqube Technolabs Pvt. Ltd.',
  departmentName: 'Quality Control (QC)',
  iirPrefix: 'IIR',
  firPrefix: 'FIR',
  virPrefix: 'VIR',
  ncrPrefix: 'NCR',
  drnPrefix: 'DRN',
  dirPrefix: 'DIR',
};

const masterFormatConfigSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'default' },
    companyName: { type: String, default: DEFAULT_FORMAT_VARS.companyName, trim: true },
    departmentName: { type: String, default: DEFAULT_FORMAT_VARS.departmentName, trim: true },
    iirPrefix: { type: String, default: DEFAULT_FORMAT_VARS.iirPrefix, trim: true, uppercase: true },
    firPrefix: { type: String, default: DEFAULT_FORMAT_VARS.firPrefix, trim: true, uppercase: true },
    virPrefix: { type: String, default: DEFAULT_FORMAT_VARS.virPrefix, trim: true, uppercase: true },
    ncrPrefix: { type: String, default: DEFAULT_FORMAT_VARS.ncrPrefix, trim: true, uppercase: true },
    drnPrefix: { type: String, default: DEFAULT_FORMAT_VARS.drnPrefix, trim: true, uppercase: true },
    dirPrefix: { type: String, default: DEFAULT_FORMAT_VARS.dirPrefix, trim: true, uppercase: true },
    updatedBy: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

export const MasterFormatConfig = mongoose.model(
  'MasterFormatConfig',
  masterFormatConfigSchema
);
