const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

let _cachedKey = null;
let _cachedRawKey = null;

function getKey() {
  const key = process.env.ENCRYPTION_KEY;
  if (!key) return null;
  if (_cachedRawKey === key) return _cachedKey;
  _cachedRawKey = key;
  _cachedKey = crypto.createHash('sha256').update(key).digest();
  return _cachedKey;
}

function encrypt(plaintext) {
  if (!plaintext) return plaintext;
  const key = getKey();
  if (!key) {
    if (process.env.NODE_ENV === 'production' || (process.env.APP_ENV || '').toLowerCase() === 'production') {
      throw new Error('ENCRYPTION_KEY is required in production');
    }
    console.warn('[Crypto] WARNING: ENCRYPTION_KEY not set, storing value as plaintext. Set ENCRYPTION_KEY before deploying to production.');
    return plaintext;
  }

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return 'enc:' + Buffer.concat([iv, tag, encrypted]).toString('base64');
}

function decrypt(ciphertext) {
  if (!ciphertext) return ciphertext;
  const key = getKey();
  if (!key) {
    if (process.env.NODE_ENV === 'production' || (process.env.APP_ENV || '').toLowerCase() === 'production') {
      console.error('[Crypto] ENCRYPTION_KEY is required in production for decryption');
      return null;
    }
    return ciphertext;
  }

  try {
    // Handle both prefixed (new) and non-prefixed (legacy) ciphertext
    const raw = ciphertext.startsWith('enc:') ? ciphertext.slice(4) : ciphertext;
    const buf = Buffer.from(raw, 'base64');
    if (buf.length < IV_LENGTH + TAG_LENGTH) return ciphertext;

    const iv = buf.subarray(0, IV_LENGTH);
    const tag = buf.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
    const encrypted = buf.subarray(IV_LENGTH + TAG_LENGTH);

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });
    decipher.setAuthTag(tag);
    return decipher.update(encrypted, null, 'utf8') + decipher.final('utf8');
  } catch (err) {
    console.error('[Crypto] Decryption failed:', err.message);
    return null;
  }
}

module.exports = { encrypt, decrypt };
