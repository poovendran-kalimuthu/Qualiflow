import mongoose from 'mongoose';
import { DEFAULT_ROLE, ROLES } from '../config/rbac.js';

const userSchema = new mongoose.Schema(
  {
    googleId: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
    },
    passwordHash: {
      type: String,
      default: '',
      select: false,
    },
    picture: {
      type: String,
      default: '',
      trim: true,
    },
    role: {
      type: String,
      enum: ROLES,
      default: DEFAULT_ROLE,
    },
    designation: {
      type: String,
      default: '',
      trim: true,
    },
    dateOfJoining: {
      type: Date,
      default: Date.now,
    },
    authMethods: {
      emailPassword: { type: Boolean, default: true },
      googleOAuth: { type: Boolean, default: true },
    },
    lastLoginAt: {
      type: Date,
      default: Date.now,
    },
    lastLogoutAt: {
      type: Date,
      default: null,
    },
    activeSessionId: {
      type: String,
      default: '',
      trim: true,
    },
    activeSessionIp: {
      type: String,
      default: '',
      trim: true,
    },
    activeSessionDevice: {
      type: String,
      default: '',
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

export const User = mongoose.model('User', userSchema);
