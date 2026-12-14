import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

import { openPosDb } from '../src/db/client.js';
import {
  LOCAL_HOST,
  buildLocalServer,
  resolveLocalPort,
} from '../src/server.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true }),
    ),
  );
});

test('uses the loopback host and configured local port', () => {
  assert.equal(LOCAL_HOST, '127.0.0.1');
  assert.equal(resolveLocalPort({}), 47831);
  assert.equal(resolveLocalPort({ POS_LOCAL_PORT: '48000' }), 48000);
  assert.throws(() => resolveLocalPort({ POS_LOCAL_PORT: 'invalid' }));
});

test('serves health, masked config and vault routes with inject', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'erp-360-server-'));
  temporaryDirectories.push(directory);
  const connection = openPosDb(join(directory, 'pos.sqlite'));
  const server = buildLocalServer({
    db: connection.db,
    vaultSecret: Buffer.from('0123456789abcdef0123456789abcdef'),
  });

  const health = await server.inject({ method: 'GET', url: '/health' });
  assert.equal(health.statusCode, 200);
  assert.deepEqual(health.json(), {
    ok: true,
    cloud: 'unknown',
  });

  const savedConfig = await server.inject({
    method: 'PUT',
    url: '/config',
    payload: {
      cloudBaseUrl: 'https://erp.example.com',
      deviceId: 'caixa-01',
      accessToken: 'token-secret-value',
      series: 1,
    },
  });
  assert.equal(savedConfig.statusCode, 200);

  const config = await server.inject({ method: 'GET', url: '/config' });
  assert.equal(config.statusCode, 200);
  assert.deepEqual(config.json(), {
    cloudBaseUrl: 'https://erp.example.com',
    deviceId: 'caixa-01',
    deviceCode: null,
    operatorEmail: null,
    emitterTaxId: null,
    accessToken: 'toke…alue',
    series: 1,
    updatedAt: config.json().updatedAt,
  });

  const imported = await server.inject({
    method: 'POST',
    url: '/vault/import',
    payload: {
      certificatePem:
        '-----BEGIN CERTIFICATE-----\ncert\n-----END CERTIFICATE-----',
      privateKeyPem:
        '-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----',
      taxId: '12345678000199',
      validUntil: '2027-12-11T00:00:00.000Z',
    },
  });
  assert.equal(imported.statusCode, 204);

  const vaultStatus = await server.inject({
    method: 'GET',
    url: '/vault/status',
  });
  assert.equal(vaultStatus.statusCode, 200);
  assert.deepEqual(vaultStatus.json(), {
    configured: true,
    taxId: '12345678000199',
    validUntil: '2027-12-11T00:00:00.000Z',
  });

  await server.close();
  connection.close();
});
