import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { eq } from 'drizzle-orm';

import { openPosDb } from '../src/db/client.js';
import {
  catalogItems,
  deviceConfig,
  localSales,
  numberRanges,
  stockBalances,
} from '../src/db/schema.js';
import { buildLocalServer } from '../src/server.js';
import { importCertificate } from '../src/vault.js';

const temporaryDirectories: string[] = [];
const ITEM_ID = '11111111-1111-4111-8111-111111111112';
const SECRET = Buffer.from('0123456789abcdef0123456789abcdef');

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true }),
    ),
  );
});

async function createFixture(options?: {
  tracksStock?: boolean;
  stockQuantity?: string | null;
}) {
  const tracksStock = options?.tracksStock ?? true;
  const stockQuantity = options?.stockQuantity === undefined ? '10.0000' : options.stockQuantity;

  const directory = await mkdtemp(join(tmpdir(), 'erp-360-sales-stock-'));
  temporaryDirectories.push(directory);
  const connection = openPosDb(join(directory, 'pos.sqlite'));

  connection.db
    .insert(deviceConfig)
    .values({
      id: 'default',
      cloudBaseUrl: 'https://erp.example.com/api',
      deviceId: '11111111-1111-4111-8111-111111111111',
      accessToken: 'secret-token',
      series: 1,
      updatedAt: '2026-12-11T18:00:00.000Z',
    })
    .run();

  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  importCertificate(connection.db, {
    certificatePem:
      '-----BEGIN CERTIFICATE-----\nY2VydGlmaWNhdGU=\n-----END CERTIFICATE-----',
    privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    taxId: '12345678000195',
    validUntil: '2027-12-11T00:00:00.000Z',
    secret: SECRET,
  });

  connection.db
    .insert(numberRanges)
    .values({
      id: 'range-1',
      series: 1,
      startNumber: 10,
      endNumber: 59,
      nextNumber: 10,
    })
    .run();

  connection.db
    .insert(catalogItems)
    .values({
      itemId: ITEM_ID,
      code: '000001',
      sku: 'SKU-1',
      barcode: null,
      name: 'PRODUTO',
      unitPrice: 1234,
      tracksStock,
      updatedAt: '2026-12-11T18:00:00.000Z',
    })
    .run();

  if (stockQuantity !== null) {
    connection.db
      .insert(stockBalances)
      .values({
        itemId: ITEM_ID,
        quantity: stockQuantity,
        averageCost: 500,
        updatedAt: '2026-12-11T18:00:00.000Z',
      })
      .run();
  }

  const server = buildLocalServer({
    db: connection.db,
    vaultSecret: SECRET,
  });

  return { connection, server };
}

function salePayload(quantity = 2) {
  return {
    localSaleId: 'sale-stock-1',
    occurredOn: '2026-12-11',
    environment: 'homologation' as const,
    issuer: {
      cnpj: '12345678000195',
      ie: '1234567890',
      name: 'Mercado',
      address: {
        street: 'Rua A',
        number: '1',
        neighborhood: 'Centro',
        cityCode: '4106902',
        cityName: 'Curitiba',
        state: 'PR',
        postalCode: '80000000',
      },
    },
    items: [
      {
        lineNumber: 1,
        itemId: ITEM_ID,
        code: '000001',
        description: 'PRODUTO',
        quantity,
        unitPrice: 1234,
        totalAmount: Math.round(1234 * quantity),
        ncm: '12345678',
        cfop: '5102',
        unit: 'UN',
      },
    ],
    payments: [{ meansCode: '01', amount: Math.round(1234 * quantity) }],
    discountAmount: 0,
    cUf: '41',
    cNf: '12345678',
  };
}

async function openCashSession(server: {
  inject: (options: {
    method: string;
    url: string;
    payload: unknown;
  }) => Promise<{ statusCode: number; body: string }>;
}) {
  const opened = await server.inject({
    method: 'POST',
    url: '/cash/sessions/open',
    payload: {
      openingAmountCents: 0,
      operatorName: 'Operador',
      issuer: {
        name: 'Mercado',
        taxId: '12345678000195',
        ie: '',
        addressLine: '',
      },
    },
  });
  assert.equal(opened.statusCode, 201, opened.body);
}

test('sign-and-queue debita estoque de item com tracksStock', async () => {
  const { connection, server } = await createFixture({
    tracksStock: true,
    stockQuantity: '10.0000',
  });

  await openCashSession(server);

  const response = await server.inject({
    method: 'POST',
    url: '/sales/sign-and-queue',
    payload: salePayload(2),
  });

  assert.equal(response.statusCode, 201, response.body);
  const body = response.json() as {
    localSaleId: string;
    accessKey: string;
    danfeHtml: string;
  };
  assert.equal(typeof body.accessKey, 'string');
  assert.ok(body.accessKey.length >= 44);
  assert.match(body.danfeHtml, new RegExp(body.accessKey));
  assert.match(body.danfeHtml, /24,68|VALOR A PAGAR/);
  assert.equal(
    connection.db.select().from(stockBalances).where(eq(stockBalances.itemId, ITEM_ID)).get()
      ?.quantity,
    '8.0000',
  );

  const danfeResponse = await server.inject({
    method: 'GET',
    url: `/sales/${body.localSaleId}/danfe`,
  });
  assert.equal(danfeResponse.statusCode, 200, danfeResponse.body);
  const danfeBody = danfeResponse.json() as { danfeHtml: string; accessKey: string | null };
  assert.match(danfeBody.danfeHtml, new RegExp(body.accessKey));

  await server.close();
  connection.close();
});

test('sign-and-queue com estoque insuficiente retorna 409 e não consome número', async () => {
  const { connection, server } = await createFixture({
    tracksStock: true,
    stockQuantity: '1.0000',
  });

  await openCashSession(server);

  const response = await server.inject({
    method: 'POST',
    url: '/sales/sign-and-queue',
    payload: salePayload(2),
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.deepEqual(response.json(), {
    error: 'insufficient_stock',
    itemId: ITEM_ID,
    code: '000001',
    message: 'Estoque insuficiente para o item 000001.',
  });
  assert.equal(
    connection.db.select().from(numberRanges).where(eq(numberRanges.id, 'range-1')).get()
      ?.nextNumber,
    10,
  );
  assert.equal(
    connection.db
      .select()
      .from(localSales)
      .where(eq(localSales.localSaleId, 'sale-stock-1'))
      .get(),
    undefined,
  );
  assert.equal(
    connection.db.select().from(stockBalances).where(eq(stockBalances.itemId, ITEM_ID)).get()
      ?.quantity,
    '1.0000',
  );

  await server.close();
  connection.close();
});

test('sign-and-queue com item !tracksStock não exige saldo e conclui a venda', async () => {
  const { connection, server } = await createFixture({
    tracksStock: false,
    stockQuantity: null,
  });

  await openCashSession(server);

  const response = await server.inject({
    method: 'POST',
    url: '/sales/sign-and-queue',
    payload: salePayload(1),
  });

  assert.equal(response.statusCode, 201, response.body);
  assert.equal(
    connection.db
      .select()
      .from(localSales)
      .where(eq(localSales.localSaleId, 'sale-stock-1'))
      .get()?.status,
    'signed_local',
  );
  assert.equal(
    connection.db.select().from(stockBalances).where(eq(stockBalances.itemId, ITEM_ID)).get(),
    undefined,
  );

  await server.close();
  connection.close();
});

test('venda em dinheiro sem caixa aberto não consome número nem estoque', async () => {
  const { connection, server } = await createFixture({
    tracksStock: true,
    stockQuantity: '10.0000',
  });

  const response = await server.inject({
    method: 'POST',
    url: '/sales/sign-and-queue',
    payload: salePayload(1),
  });

  assert.equal(response.statusCode, 409);
  const body = response.json() as { error?: string };
  assert.equal(body.error, 'cash_session_required');
  assert.equal(connection.db.select().from(numberRanges).all()[0]?.nextNumber, 10);
  assert.equal(
    connection.db.select().from(stockBalances).where(eq(stockBalances.itemId, ITEM_ID)).get()
      ?.quantity,
    '10.0000',
  );

  await server.close();
  connection.close();
});
