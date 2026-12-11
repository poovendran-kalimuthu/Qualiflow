import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';

function getDerivedKey() {
  const rawSecret =
    process.env.AUTOMATION_TOKEN_ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    'qualiflow-dev-encryption-key-change-in-production';
  return crypto.scryptSync(rawSecret, 'qualiflow-qms-drive-salt', 32);
}

export function encryptSecret(plainText = '') {
  const value = String(plainText || '');
  if (!value) return '';
  const iv = crypto.randomBytes(12);
  const key = getDerivedKey();
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload = '') {
  const raw = String(payload || '').trim();
  if (!raw) return '';
  const parts = raw.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted secret format.');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const encrypted = Buffer.from(dataHex, 'hex');
  const key = getDerivedKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}
