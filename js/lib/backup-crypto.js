// Passphrase encryption for backup files. Uses the browser's built-in Web Crypto API:
//   PBKDF2 (SHA-256, many iterations) turns the passphrase into a 256-bit key,
//   AES-GCM encrypts the backup and detects any tampering or a wrong passphrase.
// Pure JavaScript with no Firebase code, so it can be tested with Node.

export const ENCRYPTED_FORMAT = 'universal-exports-encrypted-backup';
const ITERATIONS = 250000;

function toB64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromB64(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

async function deriveKey(passphrase, salt, iterations) {
  const material = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function isEncryptedBackup(obj) {
  return !!obj && obj.format === ENCRYPTED_FORMAT;
}

/** Returns a JSON-safe object holding the encrypted backup. */
export async function encryptBackup(backup, passphrase) {
  if (!passphrase || passphrase.length < 8) throw new Error('Use a passphrase of at least 8 characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, ITERATIONS);
  const plain = new TextEncoder().encode(JSON.stringify(backup));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  return {
    format: ENCRYPTED_FORMAT,
    version: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: toB64(salt) },
    cipher: { name: 'AES-GCM', iv: toB64(iv) },
    data: toB64(cipher),
  };
}

/** Returns the plain backup object. Throws if the passphrase is wrong or the file was changed. */
export async function decryptBackup(enc, passphrase) {
  if (!isEncryptedBackup(enc) || enc.version !== 1) throw new Error('This is not an encrypted Universal Exports backup.');
  const salt = fromB64(enc.kdf.salt);
  const iv = fromB64(enc.cipher.iv);
  const key = await deriveKey(passphrase, salt, enc.kdf.iterations);
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, fromB64(enc.data));
  } catch {
    throw new Error('Wrong passphrase, or the file was changed.');
  }
  return JSON.parse(new TextDecoder().decode(plain));
}
