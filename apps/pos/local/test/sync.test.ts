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
  outbox,
  stockBalances,
} from '../src/db/schema.js';
import { buildLocalServer } from '../src/server.js';
import { pullSnapshot } from '../src/sync/pull.js';
import { pushOutbox } from '../src/sync/push.js';
import { importCertificate } from '../src/vault.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true }),
    ),
  );
});

async function createConnection() {
  const directory = await mkdtemp(join(tmpdir(), 'erp-360-sync-'));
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
  return connection;
}

test('pull allocates a range and upserts catalog and stock with bearer auth', async () => {
  const connection = await createConnection();
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith('/nfce/devices/11111111-1111-4111-8111-111111111111/ranges/current')) {
      return Response.json({ message: 'not found' }, { status: 404 });
    }
    if (url.endsWith('/nfce/devices/11111111-1111-4111-8111-111111111111/ranges')) {
      return Response.json({
        id: 'range-1',
        series: '1',
        startNumber: 10,
        endNumber: 59,
        nextNumber: 10,
      });
    }
    if (url.includes('/catalog/items?')) {
      return Response.json({
        data: [
          {
            id: 'item-1',
            code: '000001',
            sku: 'SKU-1',
            barcode: '7890000000000',
            name: 'PRODUTO',
            listPrice: '12.34',
            tracksStock: true,
          },
        ],
        meta: { totalPages: 1 },
      });
    }
    if (url.includes('/stock?')) {
      return Response.json({
        data: [{ itemId: 'item-1', quantity: 3.5, averageCost: 7.89 }],
        meta: { totalPages: 1 },
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  const result = await pullSnapshot(connection.db, fakeFetch);

  assert.deepEqual(result, {
    rangeId: 'range-1',
    catalogItems: 1,
    stockBalances: 1,
  });
  assert.equal(requests.length, 4);
  for (const request of requests) {
    assert.equal(new Headers(request.init?.headers).get('authorization'), 'Bearer secret-token');
    assert.match(request.url, /^https:\/\/erp\.example\.com\/api\//);
  }
  assert.equal(
    connection.db.select().from(numberRanges).where(eq(numberRanges.id, 'range-1')).get()
      ?.nextNumber,
    10,
  );
  assert.equal(
    connection.db.select().from(catalogItems).where(eq(catalogItems.itemId, 'item-1')).get()
      ?.unitPrice,
    1234,
  );
  assert.deepEqual(
    connection.db
      .select()
      .from(stockBalances)
      .where(eq(stockBalances.itemId, 'item-1'))
      .get(),
    {
      itemId: 'item-1',
      quantity: '3.5000',
      averageCost: 789,
      updatedAt:
        connection.db
          .select()
          .from(stockBalances)
          .where(eq(stockBalances.itemId, 'item-1'))
          .get()?.updatedAt,
    },
  );
  connection.close();
});

test('push sends pending sales and marks accepted rows as synced', async () => {
  const connection = await createConnection();
  const sale = {
    localSaleId: 'sale-1',
    series: '1',
    number: 10,
    occurredOn: '2026-12-11',
    signedXml: '<NFe />',
    discountAmount: 0,
    items: [],
    payments: [],
  };
  connection.db
    .insert(localSales)
    .values({
      localSaleId: 'sale-1',
      series: 1,
      number: 10,
      status: 'signed_local',
      signedXml: '<NFe />',
      payloadJson: JSON.stringify(sale),
      createdAt: '2026-12-11T18:00:00.000Z',
    })
    .run();
  connection.db
    .insert(outbox)
    .values({
      id: 'outbox-1',
      kind: 'sale',
      localId: 'sale-1',
      bodyJson: JSON.stringify(sale),
      status: 'pending',
      attempts: 0,
      updatedAt: '2026-12-11T18:00:00.000Z',
    })
    .run();
  let sentBody: unknown;
  const fakeFetch: typeof fetch = async (_input, init) => {
    sentBody = JSON.parse(String(init?.body));
    return Response.json({
      sales: [{ localSaleId: 'sale-1', status: 'accepted', documentId: 'doc-1' }],
      cashMovements: [],
    });
  };

  const result = await pushOutbox(connection.db, fakeFetch);

    assert.deepEqual(sentBody, {
    deviceId: '11111111-1111-4111-8111-111111111111',
    sales: [sale],
    cashMovements: [],
    sessions: [],
    nonFiscalDocuments: [],
    documentPrints: [],
  });
  assert.deepEqual(result, { sent: 1, synced: 1, errors: 0, reasons: [] });
  assert.equal(
    connection.db.select().from(outbox).where(eq(outbox.id, 'outbox-1')).get()?.status,
    'done',
  );
  assert.equal(
    connection.db
      .select()
      .from(localSales)
      .where(eq(localSales.localSaleId, 'sale-1'))
      .get()?.status,
    'synced',
  );
  connection.close();
});

test('reenvia registro da outbox que já está em erro', async () => {
  const connection = await createConnection();
  const sale = {
    localSaleId: 'sale-error',
    series: '1',
    number: 2,
    occurredOn: '2026-12-11',
    signedXml: '<NFe />',
    discountAmount: 0,
    items: [],
    payments: [],
  };
  connection.db
    .insert(localSales)
    .values({
      localSaleId: 'sale-error',
      series: 1,
      number: 2,
      status: 'sync_error',
      signedXml: '<NFe />',
      payloadJson: JSON.stringify(sale),
      createdAt: '2026-12-11T18:00:00.000Z',
      lastError: 'A série da venda não corresponde à série do dispositivo.',
    })
    .run();
  connection.db
    .insert(outbox)
    .values({
      id: 'outbox-error',
      kind: 'sale',
      localId: 'sale-error',
      bodyJson: JSON.stringify(sale),
      status: 'error',
      attempts: 1,
      updatedAt: '2026-12-11T18:05:00.000Z',
    })
    .run();
  const fakeFetch: typeof fetch = async () =>
    Response.json({
      sales: [{ localSaleId: 'sale-error', status: 'accepted' }],
      cashMovements: [],
    });

  const result = await pushOutbox(connection.db, fakeFetch);

  assert.deepEqual(result, { sent: 1, synced: 1, errors: 0, reasons: [] });
  assert.equal(
    connection.db.select().from(outbox).where(eq(outbox.id, 'outbox-error')).get()
      ?.status,
    'done',
  );
  connection.close();
});

test('sign-and-queue consumes the local number and creates sale and outbox rows', async () => {
  const connection = await createConnection();
  const secret = Buffer.from('0123456789abcdef0123456789abcdef');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  importCertificate(connection.db, {
    certificatePem:
      '-----BEGIN CERTIFICATE-----\nY2VydGlmaWNhdGU=\n-----END CERTIFICATE-----',
    privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    taxId: '12345678000195',
    validUntil: '2027-12-11T00:00:00.000Z',
    secret,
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
  const server = buildLocalServer({
    db: connection.db,
    vaultSecret: secret,
  });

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

  const response = await server.inject({
    method: 'POST',
    url: '/sales/sign-and-queue',
    payload: {
      localSaleId: 'sale-1',
      occurredOn: '2026-12-11',
      environment: 'homologation',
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
          itemId: '11111111-1111-4111-8111-111111111112',
          code: '000001',
          description: 'PRODUTO',
          quantity: 1,
          unitPrice: 1234,
          totalAmount: 1234,
          ncm: '12345678',
          cfop: '5102',
          unit: 'UN',
        },
      ],
      payments: [{ meansCode: '01', amount: 1234 }],
      discountAmount: 0,
      cUf: '41',
      cNf: '12345678',
    },
  });

  assert.equal(response.statusCode, 201, response.body);
  const signed = response.json() as {
    localSaleId: string;
    series: number;
    number: number;
    status: string;
    accessKey: string;
    danfeHtml: string;
  };
  assert.equal(signed.localSaleId, 'sale-1');
  assert.equal(signed.series, 1);
  assert.equal(signed.number, 10);
  assert.equal(signed.status, 'signed_local');
  assert.match(signed.danfeHtml, new RegExp(signed.accessKey));
  assert.equal(
    connection.db.select().from(numberRanges).where(eq(numberRanges.id, 'range-1')).get()
      ?.nextNumber,
    11,
  );
  assert.match(
    connection.db
      .select()
      .from(localSales)
      .where(eq(localSales.localSaleId, 'sale-1'))
      .get()?.signedXml ?? '',
    /<Signature /,
  );
  const outboxRow = connection.db
    .select()
    .from(outbox)
    .where(eq(outbox.localId, 'sale-1'))
    .get();
  assert.ok(outboxRow);
  assert.doesNotMatch(outboxRow.bodyJson, /danfeHtml/);
  assert.equal(
    outboxRow.status,
    'pending',
  );

  await server.close();
  connection.close();
});
