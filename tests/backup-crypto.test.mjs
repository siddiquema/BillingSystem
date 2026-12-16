import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encryptBackup, decryptBackup, isEncryptedBackup } from '../js/lib/backup-crypto.js';

const plain = { app: 'Universal Exports Billing', clients: [{ id: 'c1', name: 'George', phone: '9999999999' }] };

test('an encrypted backup decrypts back to the same data', async () => {
  const enc = await encryptBackup(plain, 'correct horse battery');
  assert.equal(isEncryptedBackup(enc), true);
  assert.equal(JSON.stringify(enc).includes('George'), false, 'customer name must not appear in clear text');
  const back = await decryptBackup(JSON.parse(JSON.stringify(enc)), 'correct horse battery');
  assert.deepEqual(back, plain);
});

test('a wrong passphrase is refused', async () => {
  const enc = await encryptBackup(plain, 'correct horse battery');
  await assert.rejects(decryptBackup(enc, 'wrong passphrase!!'), /Wrong passphrase/);
});

test('a changed encrypted file is refused', async () => {
  const enc = await encryptBackup(plain, 'correct horse battery');
  const bytes = Buffer.from(enc.data, 'base64');
  bytes[0] ^= 0xff;
  enc.data = bytes.toString('base64');
  await assert.rejects(decryptBackup(enc, 'correct horse battery'), /Wrong passphrase, or the file was changed/);
});

test('short passphrases are refused', async () => {
  await assert.rejects(encryptBackup(plain, 'short'), /at least 8 characters/);
});

test('a plain backup is not treated as encrypted', () => {
  assert.equal(isEncryptedBackup(plain), false);
});
