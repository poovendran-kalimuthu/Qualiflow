import fs from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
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

export function generateDriveAuthUrl({
  organizationId = 'default',
  userEmail = '',
  returnTo = '/automation',
}) {
  const safeReturnTo =
    returnTo === '/admin/database-backup' ? '/admin/database-backup' : '/automation';
  const oauth2Client = createOAuthClient();
  const state = jwt.sign(
    { organizationId, userEmail, returnTo: safeReturnTo, purpose: 'google-drive-oauth' },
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
    returnTo:
      decoded.returnTo === '/admin/database-backup' ? '/admin/database-backup' : '/automation',
  };
}

export async function handleDriveOAuthCallback({ code, state }) {
  const { organizationId, userEmail, returnTo } = verifyDriveOAuthState(state);
  const oauth2Client = createOAuthClient();
  let tokens;
  try {
    const tokenRes = await oauth2Client.getToken(String(code || ''));
    tokens = tokenRes.tokens;
  } catch (err) {
    const errCode = String(err?.response?.data?.error || err?.message || '');
    const errDesc = String(err?.response?.data?.error_description || '');
    if (/invalid_client/i.test(errCode)) {
      throw new Error(
        `Google Drive OAuth client credentials failed (invalid_client${errDesc ? `: ${errDesc}` : ''}). Verify GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET in backend .env match your active Google Cloud Console OAuth 2.0 client.`
      );
    }
    throw err;
  }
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

  return {
    ...updated?.toObject?.(),
    returnTo,
  };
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
    const apiErr = String(err?.response?.data?.error || '');
    const apiDesc = String(err?.response?.data?.error_description || '');
    const msg = String(apiErr || err?.message || '');
    const isInvalidClient = /invalid_client/i.test(msg);
    const isRevoked = /invalid_grant|unauthorized_client|token has been expired or revoked/i.test(
      msg
    );
    const readableError = isInvalidClient
      ? `Google Drive OAuth client credentials are invalid (invalid_client${apiDesc ? `: ${apiDesc}` : ''}). Update GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET in .env / Render Environment to match Google Cloud Console, then reconnect Google Drive.`
      : isRevoked
        ? 'Google Drive authorization expired or was revoked. Please reconnect Google Drive.'
        : msg || 'Failed to refresh Google Drive access token.';

    await GoogleDriveIntegration.updateOne(
      { _id: integration._id },
      {
        $set: {
          status: isRevoked ? 'expired' : 'error',
          lastError: readableError,
        },
      }
    );
    throw new Error(readableError);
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

/**
 * Reuses stored GoogleDriveIntegration OAuth tokens first, with optional
 * GOOGLE_DRIVE_REFRESH_TOKEN fallback so standalone GitHub Actions backups
 * work even independently of database token decrypt state.
 */
export async function getAuthorizedDriveClientForBackup(organizationId = 'default') {
  try {
    return await getAuthorizedDriveClient(organizationId);
  } catch (dbErr) {
    const envRefresh = String(process.env.GOOGLE_DRIVE_REFRESH_TOKEN || '').trim();
    if (
      envRefresh &&
      process.env.GOOGLE_DRIVE_CLIENT_ID &&
      process.env.GOOGLE_DRIVE_CLIENT_SECRET
    ) {
      const oauth2Client = createOAuthClient();
      oauth2Client.setCredentials({ refresh_token: envRefresh });
      try {
        await oauth2Client.getAccessToken();
      } catch (envErr) {
        const apiErr = String(envErr?.response?.data?.error || envErr?.message || '');
        const apiDesc = String(envErr?.response?.data?.error_description || '');
        if (/invalid_client/i.test(apiErr)) {
          throw new Error(
            `Google Drive OAuth client credentials are invalid (invalid_client${apiDesc ? `: ${apiDesc}` : ''}). Check GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET.`
          );
        }
        throw envErr;
      }
      return {
        drive: google.drive({ version: 'v3', auth: oauth2Client }),
        integration: null,
        authSource: 'env-refresh-token',
      };
    }
    throw dbErr;
  }
}

export async function ensureBackupDateHierarchy({
  drive,
  rootFolderId = '',
  rootFolderName = 'QMS Database Backups',
  isoDate,
}) {
  return ensureDateFolderHierarchy({
    drive,
    rootFolderId,
    rootFolderName,
    reportDate: isoDate,
  });
}

export async function uploadBackupStreamToDrive({
  drive,
  folderId,
  fileName,
  filePath,
  expectedMd5 = '',
  mimeType = 'application/gzip',
  skipIfDuplicate = true,
  appProperties = {},
}) {
  const existing = await drive.files.list({
    q: `name = '${escapeDriveQuery(fileName)}' and '${escapeDriveQuery(
      folderId
    )}' in parents and trashed = false`,
    fields: 'files(id, name, webViewLink, size, md5Checksum)',
    pageSize: 5,
  });

  if (existing?.data?.files?.length > 0 && skipIfDuplicate) {
    const existingFile = existing.data.files[0];
    return {
      driveFileId: existingFile.id,
      driveFileName: existingFile.name,
      driveFileUrl:
        existingFile.webViewLink || `https://drive.google.com/file/d/${existingFile.id}/view`,
      sizeBytes: Number(existingFile.size || 0),
      md5Checksum: existingFile.md5Checksum || expectedMd5 || '',
      verified: true,
      duplicatePrevented: true,
    };
  }

  let createdFile = null;
  const media = {
    mimeType,
    body: fs.createReadStream(filePath),
  };

  if (existing?.data?.files?.length > 0) {
    const res = await drive.files.update({
      fileId: existing.data.files[0].id,
      media,
      fields: 'id, name, webViewLink, size, md5Checksum',
    });
    createdFile = res.data;
  } else {
    const res = await drive.files.create({
      requestBody: {
        name: fileName,
        parents: [folderId],
        appProperties: {
          qmsBackup: 'true',
          ...appProperties,
        },
      },
      media,
      fields: 'id, name, webViewLink, size, md5Checksum',
    });
    createdFile = res.data;
  }

  if (!createdFile?.id) {
    throw new Error('Google Drive did not return a file ID after upload.');
  }

  // Verify uploaded archive metadata cleanly in Google Drive
  const verifiedRes = await drive.files.get({
    fileId: createdFile.id,
    fields: 'id, name, webViewLink, size, md5Checksum, trashed',
  });
  const verified = verifiedRes?.data;
  if (!verified?.id || verified.trashed || Number(verified.size || 0) <= 0) {
    throw new Error('Google Drive upload verification failed: file missing or empty.');
  }
  if (
    expectedMd5 &&
    verified.md5Checksum &&
    expectedMd5.toLowerCase() !== String(verified.md5Checksum).toLowerCase()
  ) {
    throw new Error(
      `Google Drive upload verification failed: MD5 mismatch (expected ${expectedMd5}, got ${verified.md5Checksum}).`
    );
  }

  return {
    driveFileId: verified.id,
    driveFileName: verified.name || fileName,
    driveFileUrl: verified.webViewLink || `https://drive.google.com/file/d/${verified.id}/view`,
    sizeBytes: Number(verified.size || 0),
    md5Checksum: verified.md5Checksum || expectedMd5 || '',
    verified: true,
    duplicatePrevented: false,
  };
}

export async function downloadDriveFileToPath({ drive, fileId, destPath }) {
  const metaRes = await drive.files.get({
    fileId,
    fields: 'id, name, size, md5Checksum, trashed',
  });
  const meta = metaRes?.data;
  if (!meta?.id || meta.trashed) {
    throw new Error(`Backup file ${fileId} not found or moved to trash in Google Drive.`);
  }

  const downloadRes = await drive.files.get(
    { fileId, alt: 'media' },
    { responseType: 'stream' }
  );
  await pipeline(downloadRes.data, fs.createWriteStream(destPath));
  return {
    fileId: meta.id,
    name: meta.name || '',
    sizeBytes: Number(meta.size || 0),
    md5Checksum: meta.md5Checksum || '',
  };
}

export async function listDriveBackupFiles({
  drive,
  rootFolderId = '',
  rootFolderName = 'QMS Database Backups',
  pageSize = 100,
}) {
  let resolvedRootId = rootFolderId;
  if (!resolvedRootId) {
    const rootRes = await drive.files.list({
      q: `name = '${escapeDriveQuery(rootFolderName)}' and mimeType = 'application/vnd.google-apps.folder' and 'root' in parents and trashed = false`,
      fields: 'files(id, name, webViewLink)',
      pageSize: 5,
    });
    resolvedRootId = rootRes?.data?.files?.[0]?.id || '';
  }
  if (!resolvedRootId) return [];

  // Walk Year -> Month -> Date -> .gz cleanly
  const listChildren = async (parentId, extraQ = '') => {
    const res = await drive.files.list({
      q: `'${escapeDriveQuery(parentId)}' in parents and trashed = false${extraQ ? ` and ${extraQ}` : ''}`,
      fields: 'files(id, name, mimeType, webViewLink, size, md5Checksum, createdTime, appProperties)',
      pageSize,
    });
    return res?.data?.files || [];
  };

  const results = [];
  const folderMime = `mimeType = 'application/vnd.google-apps.folder'`;
  const years = await listChildren(resolvedRootId, folderMime);
  for (const yearDir of years) {
    const months = await listChildren(yearDir.id, folderMime);
    for (const monthDir of months) {
      const days = await listChildren(monthDir.id, folderMime);
      for (const dayDir of days) {
        const files = await listChildren(dayDir.id, `mimeType != 'application/vnd.google-apps.folder'`);
        for (const f of files) {
          if (String(f.name || '').endsWith('.gz')) {
            results.push({
              ...f,
              folderId: dayDir.id,
              folderUrl: dayDir.webViewLink || `https://drive.google.com/drive/folders/${dayDir.id}`,
              dayFolder: dayDir.name,
              monthFolder: monthDir.name,
              yearFolder: yearDir.name,
              rootFolderName,
            });
          }
        }
      }
    }
  }
  return results;
}
