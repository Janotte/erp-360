import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { eq } from 'drizzle-orm';

import { openPosDb } from '../src/db/client.js';
import { certificateVault } from '../src/db/schema.js';
import {
  importCertificate,
  loadSigningMaterial,
  openPem,
  sealPem,
} from '../src/vault.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true }),
    ),
  );
});

test('seals and opens PEM text with AES-256-GCM', () => {
  const secret = Buffer.alloc(32, 7);
  const plain = '-----BEGIN CERTIFICATE-----\ncertificate\n-----END CERTIFICATE-----';

  const sealed = sealPem(plain, secret);

  assert.notEqual(sealed, plain);
  assert.equal(openPem(sealed, secret), plain);
  assert.throws(() => openPem(sealed, Buffer.alloc(32, 8)));
});

test('imports encrypted certificate material and loads the original PEM', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'erp-360-vault-'));
  temporaryDirectories.push(directory);
  const connection = openPosDb(join(directory, 'pos.sqlite'));
  const secret = Buffer.from('0123456789abcdef0123456789abcdef');
  const certificatePem = '-----BEGIN CERTIFICATE-----\ncert\n-----END CERTIFICATE-----';
  const privateKeyPem = '-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----';

  importCertificate(connection.db, {
    certificatePem,
    privateKeyPem,
    taxId: '12345678000199',
    validUntil: '2027-12-11T00:00:00.000Z',
    secret,
  });

  const stored = connection.db
    .select()
    .from(certificateVault)
    .where(eq(certificateVault.id, 'default'))
    .get();
  const loaded = loadSigningMaterial(connection.db, secret);
  connection.close();

  assert.ok(stored);
  assert.notEqual(stored.certificatePemEnc, certificatePem);
  assert.notEqual(stored.privateKeyPemEnc, privateKeyPem);
  assert.deepEqual(loaded, {
    certificatePem,
    privateKeyPem,
    taxId: '12345678000199',
  });
});
