import mongoose from 'mongoose';

const mcpOAuthClientSchema = new mongoose.Schema(
  {
    clientId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    clientName: {
      type: String,
      default: 'ChatGPT Custom Connector',
      trim: true,
    },
    redirectUris: {
      type: [String],
      required: true,
      default: [],
    },
    grantTypes: {
      type: [String],
      default: ['authorization_code', 'refresh_token'],
    },
    responseTypes: {
      type: [String],
      default: ['code'],
    },
    tokenEndpointAuthMethod: {
      type: String,
      default: 'none',
      trim: true,
    },
    scope: {
      type: String,
      default: 'qms:read qms:reports qms:automation',
      trim: true,
    },
  },
  { timestamps: true }
);

const mcpAuthCodeSchema = new mongoose.Schema(
  {
    codeHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    clientId: {
      type: String,
      required: true,
      trim: true,
    },
    redirectUri: {
      type: String,
      required: true,
      trim: true,
    },
    codeChallenge: {
      type: String,
      required: true,
      trim: true,
    },
    codeChallengeMethod: {
      type: String,
      enum: ['S256'],
      default: 'S256',
    },
    organizationId: {
      type: String,
      default: 'default',
      trim: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    userEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    scopes: {
      type: [String],
      default: ['qms:read'],
    },
    resource: {
      type: String,
      default: '',
      trim: true,
    },
    used: {
      type: Boolean,
      default: false,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expires: 0 },
    },
  },
  { timestamps: true }
);

export const McpOAuthClient =
  mongoose.models.McpOAuthClient || mongoose.model('McpOAuthClient', mcpOAuthClientSchema);
export const McpAuthCode =
  mongoose.models.McpAuthCode || mongoose.model('McpAuthCode', mcpAuthCodeSchema);
