import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { eq } from 'drizzle-orm';

import { openPosDb } from '../src/db/client.js';
import { deviceConfig } from '../src/db/schema.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true }),
    ),
  );
});

test('creates the local schema and persists device config in a file', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'erp-360-pos-'));
  temporaryDirectories.push(directory);
  const filePath = join(directory, 'pos.sqlite');

  const firstConnection = openPosDb(filePath);
  firstConnection.db
    .insert(deviceConfig)
    .values({
      id: 'default',
      cloudBaseUrl: 'https://erp.example.com',
      deviceId: 'caixa-01',
      accessToken: 'secret-token',
      series: 1,
      updatedAt: '2026-12-11T18:00:00.000Z',
    })
    .run();
  firstConnection.close();

  const secondConnection = openPosDb(filePath);
  const saved = secondConnection.db
    .select()
    .from(deviceConfig)
    .where(eq(deviceConfig.id, 'default'))
    .get();
  secondConnection.close();

  assert.equal(saved?.deviceId, 'caixa-01');
  assert.equal(saved?.series, 1);
});

test('migration creates every local POS table', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'erp-360-pos-'));
  temporaryDirectories.push(directory);
  const connection = openPosDb(join(directory, 'pos.sqlite'));

  const names = connection.sqlite
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    )
    .all()
    .map((row) => (row as { name: string }).name);
  connection.close();

  assert.deepEqual(names, [
    'cash_movements',
    'cash_sessions',
    'catalog_items',
    'certificate_vault',
    'device_config',
    'document_prints',
    'local_sales',
    'non_fiscal_documents',
    'number_ranges',
    'outbox',
    'stock_balances',
  ]);
});
