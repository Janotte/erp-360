import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import forge from 'node-forge';

import { openPosDb } from '../src/db/client.js';
import { deviceConfig } from '../src/db/schema.js';
import { openPfx } from '../src/pfx.js';
import { buildLocalServer } from '../src/server.js';

const cnpj = '11222333000181';
const otherCnpj = '18371298000101';
const password = 'senha-teste';
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true }),
    ),
  );
});

function makePfx(taxId: string, validUntil: Date) {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const certificate = forge.pki.createCertificate();
  certificate.publicKey = keys.publicKey;
  certificate.serialNumber = '01';
  certificate.validity.notBefore = new Date(Date.now() - 60_000);
  certificate.validity.notAfter = validUntil;
  const attributes = [{ name: 'commonName', value: `EMPRESA ${taxId}` }];
  certificate.setSubject(attributes);
  certificate.setIssuer(attributes);
  certificate.sign(keys.privateKey);
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [certificate], password, {
    algorithm: '3des',
  });
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary');
}

test('reads CNPJ and validity from a pfx file', () => {
  const validUntil = new Date('2028-06-01T00:00:00.000Z');
  const opened = openPfx(makePfx(cnpj, validUntil), password);

  assert.equal(opened.taxId, cnpj);
  assert.match(opened.certificatePem, /BEGIN CERTIFICATE/);
  assert.match(opened.privateKeyPem, /BEGIN PRIVATE KEY|BEGIN RSA PRIVATE KEY/);
  assert.equal(opened.validUntil.toISOString(), validUntil.toISOString());
});

test('imports a pfx when the CNPJ matches the emitter and rejects a mismatch', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'erp-360-pfx-'));
  temporaryDirectories.push(directory);
  const connection = openPosDb(join(directory, 'pos.sqlite'));
  connection.db
    .insert(deviceConfig)
    .values({
      id: 'default',
      cloudBaseUrl: 'http://127.0.0.1:9',
      deviceId: '11111111-1111-4111-8111-111111111111',
      deviceCode: 'PDV-1',
      operatorEmail: 'caixa@erp.test',
      emitterTaxId: cnpj,
      accessToken: 'jwt',
      series: 1,
      updatedAt: '2026-12-14T00:00:00.000Z',
    })
    .run();
  const server = buildLocalServer({
    db: connection.db,
    vaultSecret: Buffer.from('0123456789abcdef0123456789abcdef'),
  });
  const validUntil = new Date('2028-06-01T00:00:00.000Z');

  const imported = await server.inject({
    method: 'POST',
    url: '/vault/import-pfx',
    payload: {
      pfxBase64: makePfx(cnpj, validUntil).toString('base64'),
      password,
    },
  });
  assert.equal(imported.statusCode, 200, imported.body);
  assert.equal(imported.json().taxId, cnpj);

  connection.db
    .update(deviceConfig)
    .set({ emitterTaxId: otherCnpj })
    .run();
  const rejected = await server.inject({
    method: 'POST',
    url: '/vault/import-pfx',
    payload: {
      pfxBase64: makePfx(cnpj, validUntil).toString('base64'),
      password,
    },
  });
  assert.equal(rejected.statusCode, 409, rejected.body);
  assert.match(rejected.json().message, /não é o do emitente/);

  await server.close();
  connection.close();
});
