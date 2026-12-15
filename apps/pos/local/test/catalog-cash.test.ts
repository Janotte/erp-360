import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { eq } from 'drizzle-orm';

import { openPosDb } from '../src/db/client.js';
import {
  cashMovements,
  catalogItems,
  outbox,
  stockBalances,
} from '../src/db/schema.js';
import { pafInfo } from '../src/paf.js';
import { buildLocalServer } from '../src/server.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true }),
    ),
  );
});

async function createServer() {
  const directory = await mkdtemp(join(tmpdir(), 'erp-360-catalog-cash-'));
  temporaryDirectories.push(directory);
  const connection = openPosDb(join(directory, 'pos.sqlite'));
  const server = buildLocalServer({
    db: connection.db,
    vaultSecret: Buffer.from('0123456789abcdef0123456789abcdef'),
  });
  return { connection, server };
}

test('busca catálogo por q com saldo opcional e q vazio retorna lista vazia', async () => {
  const { connection, server } = await createServer();

  connection.db
    .insert(catalogItems)
    .values([
      {
        itemId: '11111111-1111-4111-8111-111111111111',
        code: 'ABC-01',
        sku: 'SKU-REFRI',
        barcode: '7891000100103',
        name: 'Refrigerante Cola 2L',
        unitPrice: 899,
        tracksStock: true,
        updatedAt: '2026-12-11T10:00:00.000Z',
      },
      {
        itemId: '22222222-2222-4222-8222-222222222222',
        code: 'XYZ-99',
        sku: null,
        barcode: null,
        name: 'Água Mineral',
        unitPrice: 250,
        tracksStock: false,
        updatedAt: '2026-12-11T10:00:00.000Z',
      },
    ])
    .run();

  connection.db
    .insert(stockBalances)
    .values({
      itemId: '11111111-1111-4111-8111-111111111111',
      quantity: '12.5',
      averageCost: 400,
      updatedAt: '2026-12-11T10:00:00.000Z',
    })
    .run();

  const empty = await server.inject({
    method: 'GET',
    url: '/catalog/search?q=',
  });
  assert.equal(empty.statusCode, 200);
  assert.deepEqual(empty.json(), []);

  const byName = await server.inject({
    method: 'GET',
    url: '/catalog/search?q=refrigerante',
  });
  assert.equal(byName.statusCode, 200);
  assert.deepEqual(byName.json(), [
    {
      itemId: '11111111-1111-4111-8111-111111111111',
      code: 'ABC-01',
      sku: 'SKU-REFRI',
      barcode: '7891000100103',
      name: 'Refrigerante Cola 2L',
      unitPrice: 899,
      tracksStock: true,
      stockQuantity: '12.5',
    },
  ]);

  const byBarcode = await server.inject({
    method: 'GET',
    url: '/catalog/search?q=7891000100103',
  });
  assert.equal(byBarcode.statusCode, 200);
  assert.equal(byBarcode.json().length, 1);

  const byCode = await server.inject({
    method: 'GET',
    url: '/catalog/search?q=ABC-01',
  });
  assert.equal(byCode.statusCode, 200);
  assert.equal(byCode.json().length, 1);
  assert.equal(byCode.json()[0].itemId, '11111111-1111-4111-8111-111111111111');
  assert.equal(byCode.json()[0].code, 'ABC-01');

  const bySku = await server.inject({
    method: 'GET',
    url: '/catalog/search?q=SKU-REFRI',
  });
  assert.equal(bySku.statusCode, 200);
  assert.equal(bySku.json().length, 1);
  assert.equal(bySku.json()[0].itemId, '11111111-1111-4111-8111-111111111111');
  assert.equal(bySku.json()[0].sku, 'SKU-REFRI');

  connection.db
    .insert(catalogItems)
    .values([
      {
        itemId: '33333333-3333-4333-8333-333333333333',
        code: 'Z-01',
        sku: null,
        barcode: null,
        name: 'Zebra Massa',
        unitPrice: 500,
        tracksStock: false,
        updatedAt: '2026-12-11T10:00:00.000Z',
      },
      {
        itemId: '44444444-4444-4444-8444-444444444444',
        code: 'A-01',
        sku: null,
        barcode: null,
        name: 'Alfa Pao',
        unitPrice: 300,
        tracksStock: false,
        updatedAt: '2026-12-11T10:00:00.000Z',
      },
    ])
    .run();

  const ordered = await server.inject({
    method: 'GET',
    url: '/catalog/search?q=a',
  });
  assert.equal(ordered.statusCode, 200);
  assert.deepEqual(
    ordered.json().map((item: { name: string }) => item.name),
    ['Água Mineral', 'Alfa Pao', 'Refrigerante Cola 2L', 'Zebra Massa'],
  );

  const upper = await server.inject({
    method: 'GET',
    url: '/catalog/search?q=ALFA',
  });
  assert.equal(upper.statusCode, 200);
  assert.equal(upper.json().length, 1);
  assert.equal(upper.json()[0].name, 'Alfa Pao');

  const withoutStock = await server.inject({
    method: 'GET',
    url: '/catalog/search?q=mineral',
  });
  assert.equal(withoutStock.statusCode, 200);
  assert.deepEqual(withoutStock.json(), [
    {
      itemId: '22222222-2222-4222-8222-222222222222',
      code: 'XYZ-99',
      sku: null,
      barcode: null,
      name: 'Água Mineral',
      unitPrice: 250,
      tracksStock: false,
      stockQuantity: null,
    },
  ]);

  await server.close();
  connection.close();
});

test('suprimento e sangria gravam movimento e outbox', async () => {
  const { connection, server } = await createServer();

  const opened = await server.inject({
    method: 'POST',
    url: '/cash/sessions/open',
    payload: {
      openingAmountCents: 1000,
      operatorName: 'Maria',
      issuer: {
        name: 'EMPRESA',
        taxId: '12345678000195',
        ie: 'ISENTO',
        addressLine: 'Rua Teste, 100',
      },
    },
  });
  assert.equal(opened.statusCode, 201, opened.body);

  const blocked = await server.inject({
    method: 'POST',
    url: '/cash/sessions/open',
    payload: {
      openingAmountCents: 0,
      issuer: {
        name: 'EMPRESA',
        taxId: '12345678000195',
        ie: '',
        addressLine: '',
      },
    },
  });
  assert.equal(blocked.statusCode, 409);

  const supply = await server.inject({
    method: 'POST',
    url: '/cash/supply',
    payload: { amountCents: 5000, reason: 'Reforço de troco' },
  });
  assert.equal(supply.statusCode, 201);
  const supplyBody = supply.json() as {
    localMovementId: string;
    type: string;
    amount: number;
    amountCents: number;
    occurredAt: string;
  };
  assert.equal(supplyBody.type, 'supply');
  assert.equal(supplyBody.amount, 5000);
  assert.equal(supplyBody.amountCents, 5000);
  assert.ok(supplyBody.localMovementId);
  assert.ok(supplyBody.occurredAt);

  const withdraw = await server.inject({
    method: 'POST',
    url: '/cash/withdraw',
    payload: { amountCents: 1500, reason: 'Excesso de numerário' },
  });
  assert.equal(withdraw.statusCode, 201);
  const withdrawBody = withdraw.json() as {
    localMovementId: string;
    type: string;
    amount: number;
    amountCents: number;
    occurredAt: string;
  };
  assert.equal(withdrawBody.type, 'withdraw');
  assert.equal(withdrawBody.amount, 1500);
  assert.equal(withdrawBody.amountCents, 1500);

  const movements = connection.db.select().from(cashMovements).all();
  assert.equal(movements.length, 2);
  assert.deepEqual(
    movements.map((row) => ({
      type: row.type,
      amount: row.amount,
      synced: row.synced,
    })),
    [
      { type: 'supply', amount: 5000, synced: false },
      { type: 'withdraw', amount: 1500, synced: false },
    ],
  );

  const pending = connection.db
    .select()
    .from(outbox)
    .where(eq(outbox.status, 'pending'))
    .all();
  assert.ok(pending.some((row) => row.kind === 'cash_supply'));
  assert.ok(pending.some((row) => row.kind === 'cash_withdraw'));
  assert.ok(pending.some((row) => row.kind === 'cash_session'));

  const supplyOutbox = pending.find((row) => row.kind === 'cash_supply');
  assert.ok(supplyOutbox);
  assert.equal(supplyOutbox.localId, supplyBody.localMovementId);
  const supplyPayload = JSON.parse(supplyOutbox.bodyJson) as {
    localMovementId: string;
    type: string;
    amount: number;
    reason: string;
    meansCode: string;
    localSessionId: string;
  };
  assert.equal(supplyPayload.localMovementId, supplyBody.localMovementId);
  assert.equal(supplyPayload.type, 'supply');
  assert.equal(supplyPayload.amount, 5000);
  assert.equal(supplyPayload.reason, 'Reforço de troco');
  assert.equal(supplyPayload.meansCode, '01');
  assert.ok(supplyPayload.localSessionId);

  const invalid = await server.inject({
    method: 'POST',
    url: '/cash/supply',
    payload: { amountCents: 0 },
  });
  assert.equal(invalid.statusCode, 400);

  await server.close();
  connection.close();
});

test('lista movimentos de caixa por intervalo from/to', async () => {
  const { connection, server } = await createServer();

  connection.db
    .insert(cashMovements)
    .values([
      {
        localMovementId: 'mov-1',
        type: 'supply',
        amount: 1000,
        occurredAt: '2026-12-10T08:00:00.000Z',
        synced: false,
      },
      {
        localMovementId: 'mov-2',
        type: 'withdraw',
        amount: 300,
        occurredAt: '2026-12-11T12:00:00.000Z',
        synced: false,
      },
      {
        localMovementId: 'mov-3',
        type: 'supply',
        amount: 200,
        occurredAt: '2026-12-12T09:00:00.000Z',
        synced: false,
      },
    ])
    .run();

  const listed = await server.inject({
    method: 'GET',
    url: '/cash/movements?from=2026-12-11&to=2026-12-11T23:59:59.999Z',
  });
  assert.equal(listed.statusCode, 200);
  assert.deepEqual(listed.json(), [
    {
      localMovementId: 'mov-2',
      type: 'withdraw',
      amount: 300,
      occurredAt: '2026-12-11T12:00:00.000Z',
      localSessionId: null,
      reason: null,
      meansCode: null,
      synced: false,
    },
  ]);

  await server.close();
  connection.close();
});

test('retorna informações estáticas do PAF', async () => {
  const { connection, server } = await createServer();

  const response = await server.inject({
    method: 'GET',
    url: '/paf/info',
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), pafInfo);
  assert.equal(typeof pafInfo.developer.legalName, 'string');
  assert.equal(typeof pafInfo.paf.commercialName, 'string');
  assert.equal(typeof pafInfo.architecture.pafStorageType, 'string');

  await server.close();
  connection.close();
});
