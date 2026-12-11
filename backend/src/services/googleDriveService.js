import { Readable } from 'node:stream';
import jwt from 'jsonwebtoken';
import { google } from 'googleapis';
import { GoogleDriveIntegration } from '../models/GoogleDriveIntegration.js';
import { decryptSecret, encryptSecret } from '../utils/cryptoVault.js';
import { getJwtSecret } from '../middleware/auth.js';

const DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function isDriveOAuthConfigured() {
  return Boolean(
    process.env.GOOGLE_DRIVE_CLIENT_ID &&
      process.env.GOOGLE_DRIVE_CLIENT_SECRET &&
      process.env.GOOGLE_DRIVE_REDIRECT_URI
  );
}

export function createOAuthClient() {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID || '';
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET || '';
  const redirectUri = process.env.GOOGLE_DRIVE_REDIRECT_URI || '';
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error(
      'Google Drive OAuth is not configured. Set GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, and GOOGLE_DRIVE_REDIRECT_URI.'
    );
  }
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

export function generateDriveAuthUrl({ organizationId = 'default', userEmail = '' }) {
  const oauth2Client = createOAuthClient();
  const state = jwt.sign(
    { organizationId, userEmail, purpose: 'google-drive-oauth' },
    getJwtSecret(),
    { expiresIn: '15m' }
  );
  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: DRIVE_SCOPES,
    state,
  });
}

export function verifyDriveOAuthState(stateToken) {
  const decoded = jwt.verify(String(stateToken || ''), getJwtSecret());
  if (decoded?.purpose !== 'google-drive-oauth') {
    throw new Error('Invalid OAuth state.');
  }
  return {
    organizationId: decoded.organizationId || 'default',
    userEmail: decoded.userEmail || '',
  };
}

export async function handleDriveOAuthCallback({ code, state }) {
  const { organizationId, userEmail } = verifyDriveOAuthState(state);
  const oauth2Client = createOAuthClient();
  const { tokens } = await oauth2Client.getToken(String(code || ''));
  oauth2Client.setCredentials(tokens);

  const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
  const userInfoRes = await oauth2.userinfo.get();
  const profile = userInfoRes?.data || {};

  const existing = await GoogleDriveIntegration.findOne({ organizationId }).select(
    '+encryptedRefreshToken +encryptedAccessToken'
  );

  const refreshToStore = tokens.refresh_token
    ? encryptSecret(tokens.refresh_token)
    : existing?.encryptedRefreshToken || '';
  const accessToStore = tokens.access_token ? encryptSecret(tokens.access_token) : '';

  if (!refreshToStore) {
    throw new Error(
      'Google did not return a refresh token. Revoke app access in Google Account and reconnect with consent.'
    );
  }

  const updated = await GoogleDriveIntegration.findOneAndUpdate(
    { organizationId },
    {
      $set: {
        organizationId,
        status: 'connected',
        accountEmail: String(profile.email || '').toLowerCase(),
        accountName: String(profile.name || ''),
        accountPicture: String(profile.picture || ''),
        encryptedRefreshToken: refreshToStore,
        encryptedAccessToken: accessToStore,
        tokenExpiryDate: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        scope: Array.isArray(DRIVE_SCOPES) ? DRIVE_SCOPES.join(' ') : '',
        lastError: '',
        lastTestedAt: new Date(),
        connectedBy: userEmail,
        connectedAt: new Date(),
      },
    },
    { new: true, upsert: true }
  );

  return updated;
}

export async function getAuthorizedDriveClient(organizationId = 'default') {
  const integration = await GoogleDriveIntegration.findOne({ organizationId }).select(
    '+encryptedRefreshToken +encryptedAccessToken'
  );
  if (!integration || integration.status === 'disconnected' || !integration.encryptedRefreshToken) {
    throw new Error('Google Drive is not connected.');
  }

  const oauth2Client = createOAuthClient();
  const refreshToken = decryptSecret(integration.encryptedRefreshToken);
  const accessToken = integration.encryptedAccessToken
    ? decryptSecret(integration.encryptedAccessToken)
    : '';

  oauth2Client.setCredentials({
    refresh_token: refreshToken,
    ...(accessToken ? { access_token: accessToken } : {}),
    ...(integration.tokenExpiryDate ? { expiry_date: integration.tokenExpiryDate.getTime() } : {}),
  });

  oauth2Client.on('tokens', async (newTokens) => {
    try {
      const patch = {};
      if (newTokens.access_token) {
        patch.encryptedAccessToken = encryptSecret(newTokens.access_token);
      }
      if (newTokens.refresh_token) {
        patch.encryptedRefreshToken = encryptSecret(newTokens.refresh_token);
      }
      if (newTokens.expiry_date) {
        patch.tokenExpiryDate = new Date(newTokens.expiry_date);
      }
      if (Object.keys(patch).length > 0) {
        patch.status = 'connected';
        patch.lastError = '';
        await GoogleDriveIntegration.updateOne({ _id: integration._id }, { $set: patch });
      }
    } catch {
      // Non-fatal token cache update
    }
  });

  // Proactively refresh if expired or missing
  try {
    await oauth2Client.getAccessToken();
  } catch (err) {
    const msg = String(err?.message || '');
    const isRevoked = /invalid_grant|unauthorized_client|token has been expired or revoked/i.test(
      msg
    );
    await GoogleDriveIntegration.updateOne(
      { _id: integration._id },
      {
        $set: {
          status: isRevoked ? 'expired' : 'error',
          lastError: isRevoked
            ? 'Google Drive authorization expired or was revoked. Please reconnect.'
            : msg || 'Failed to refresh Google Drive access token.',
        },
      }
    );
    throw new Error(
      isRevoked
        ? 'Google Drive authorization expired or revoked. Please reconnect in Automation Center.'
        : msg || 'Google Drive token refresh failed.'
    );
  }

  return {
    drive: google.drive({ version: 'v3', auth: oauth2Client }),
    integration,
  };
}

export async function testDriveConnection(organizationId = 'default') {
  const { drive, integration } = await getAuthorizedDriveClient(organizationId);
  const about = await drive.about.get({ fields: 'user(displayName,emailAddress),storageQuota' });
  const updated = await GoogleDriveIntegration.findByIdAndUpdate(
    integration._id,
    {
      $set: {
        status: 'connected',
        lastTestedAt: new Date(),
        lastError: '',
      },
    },
    { new: true }
  );
  return {
    integration: updated,
    driveUser: about?.data?.user || null,
    storageQuota: about?.data?.storageQuota || null,
  };
}

export async function listDriveFolders(organizationId = 'default', parentId = 'root') {
  const { drive } = await getAuthorizedDriveClient(organizationId);
  const cleanParent = String(parentId || 'root').replace(/'/g, "\\'");
  const res = await drive.files.list({
    q: `mimeType = 'application/vnd.google-apps.folder' and '${cleanParent}' in parents and trashed = false`,
    fields: 'files(id, name, webViewLink)',
    orderBy: 'name',
    pageSize: 100,
  });
  return res?.data?.files || [];
}

function escapeDriveQuery(val = '') {
  return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function findOrCreateFolder({ drive, name, parentId = null }) {
  const cleanName = String(name || '').trim();
  const qParts = [
    `name = '${escapeDriveQuery(cleanName)}'`,
    `mimeType = 'application/vnd.google-apps.folder'`,
    `trashed = false`,
  ];
  if (parentId) {
    qParts.push(`'${escapeDriveQuery(parentId)}' in parents`);
  }

  const existing = await drive.files.list({
    q: qParts.join(' and '),
    fields: 'files(id, name, webViewLink)',
    pageSize: 5,
  });

  if (existing?.data?.files?.length > 0) {
    return existing.data.files[0];
  }

  const created = await drive.files.create({
    requestBody: {
      name: cleanName,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    },
    fields: 'id, name, webViewLink',
  });

  return created.data;
}

export async function ensureDateFolderHierarchy({
  drive,
  rootFolderId = '',
  rootFolderName = 'Qualiflow - Daily Reports',
  reportDate,
}) {
  const match = String(reportDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid reportDate "${reportDate}". Expected YYYY-MM-DD.`);
  }
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = match[3];
  const monthName = MONTH_NAMES[monthIdx] || match[2];
  const dayFolderName = `${day}-${match[2]}-${year}`; // DD-MM-YYYY

  let rootFolder = null;
  if (rootFolderId) {
    try {
      const check = await drive.files.get({
        fileId: rootFolderId,
        fields: 'id, name, webViewLink, trashed',
      });
      if (check?.data?.id && !check.data.trashed) {
        rootFolder = check.data;
      }
    } catch {
      rootFolder = null;
    }
  }
  if (!rootFolder) {
    rootFolder = await findOrCreateFolder({
      drive,
      name: rootFolderName || 'Qualiflow - Daily Reports',
      parentId: 'root',
    });
  }

  const yearFolder = await findOrCreateFolder({
    drive,
    name: year,
    parentId: rootFolder.id,
  });

  const monthFolder = await findOrCreateFolder({
    drive,
    name: monthName,
    parentId: yearFolder.id,
  });

  const dateFolder = await findOrCreateFolder({
    drive,
    name: dayFolderName,
    parentId: monthFolder.id,
  });

  return {
    rootFolder,
    yearFolder,
    monthFolder,
    dateFolder,
    folderId: dateFolder.id,
    folderUrl:
      dateFolder.webViewLink || `https://drive.google.com/drive/folders/${dateFolder.id}`,
  };
}

export async function uploadOrReplaceReportFile({
  drive,
  folderId,
  fileName,
  mimeType,
  buffer,
}) {
  const existing = await drive.files.list({
    q: `name = '${escapeDriveQuery(fileName)}' and '${escapeDriveQuery(
      folderId
    )}' in parents and trashed = false`,
    fields: 'files(id, name, webViewLink, size)',
    pageSize: 5,
  });

  const media = {
    mimeType,
    body: Readable.from(buffer),
  };

  let res;
  if (existing?.data?.files?.length > 0) {
    const fileId = existing.data.files[0].id;
    res = await drive.files.update({
      fileId,
      media,
      fields: 'id, name, webViewLink, size',
    });
  } else {
    res = await drive.files.create({
      requestBody: {
        name: fileName,
        parents: [folderId],
      },
      media,
      fields: 'id, name, webViewLink, size',
    });
  }

  const file = res.data;
  return {
    driveFileId: file.id,
    driveFileUrl: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
    sizeBytes: Number(file.size || buffer.length || 0),
  };
}
