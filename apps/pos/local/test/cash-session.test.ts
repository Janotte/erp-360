import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { eq } from 'drizzle-orm';

import { openPosDb } from '../src/db/client.js';
import { documentPrints, nonFiscalDocuments } from '../src/db/schema.js';
import { buildLocalServer } from '../src/server.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { force: true, recursive: true }),
    ),
  );
});

const issuer = {
  name: 'EMPRESA DEMONSTRAÇÃO LTDA.',
  taxId: '00000000000100',
  ie: '000000001',
  addressLine: 'Avenida Demonstração, 1111 - Iririú - Joinville - SC',
};

async function createServer() {
  const directory = await mkdtemp(join(tmpdir(), 'erp-360-cash-session-'));
  temporaryDirectories.push(directory);
  const connection = openPosDb(join(directory, 'pos.sqlite'));
  const server = buildLocalServer({
    db: connection.db,
    vaultSecret: Buffer.from('0123456789abcdef0123456789abcdef'),
  });
  return { connection, server };
}

async function openSession(server: {
  inject: (options: {
    method: string;
    url: string;
    payload?: unknown;
  }) => Promise<{ statusCode: number; body: string; json: () => unknown }>;
}) {
  const opened = await server.inject({
    method: 'POST',
    url: '/cash/sessions/open',
    payload: { openingAmountCents: 10_000, operatorName: 'Maria', issuer },
  });
  assert.equal(opened.statusCode, 201, opened.body);
  return opened.json() as { localSessionId: string; number: number; receipt: { number: number } };
}

test('movimento exige sessão aberta e motivo', async () => {
  const { connection, server } = await createServer();
  const blocked = await server.inject({
    method: 'POST',
    url: '/cash/supply',
    payload: { amountCents: 100, reason: 'Troco' },
  });
  assert.equal(blocked.statusCode, 409);
  assert.equal(blocked.json().error, 'cash_session_required');

  await openSession(server);
  const missingReason = await server.inject({
    method: 'POST',
    url: '/cash/withdraw',
    payload: { amountCents: 100, reason: '   ' },
  });
  assert.equal(missingReason.statusCode, 400);

  await server.close();
  connection.close();
});

test('conferência pode ser refeita e o fechamento trava a sessão', async () => {
  const { connection, server } = await createServer();
  await openSession(server);
  await server.inject({
    method: 'POST',
    url: '/cash/supply',
    payload: { amountCents: 5_000, reason: 'Reforço de troco' },
  });

  const earlyClose = await server.inject({
    method: 'POST',
    url: '/cash/sessions/close',
  });
  assert.equal(earlyClose.statusCode, 409);
  assert.equal(earlyClose.json().error, 'cash_session_not_reconciled');

  const first = await server.inject({
    method: 'POST',
    url: '/cash/sessions/reconcile',
    payload: { countedAmountCents: 14_000 },
  });
  assert.equal(first.statusCode, 200, first.body);
  assert.equal(first.json().differenceAmount, -1_000);

  const again = await server.inject({
    method: 'POST',
    url: '/cash/sessions/reconcile',
    payload: { countedAmountCents: 15_000 },
  });
  assert.equal(again.statusCode, 200, again.body);
  assert.equal(again.json().differenceAmount, 0);

  const conferences = connection.db
    .select()
    .from(nonFiscalDocuments)
    .where(eq(nonFiscalDocuments.kind, 'reconciliation'))
    .all();
  assert.equal(conferences.length, 1);

  const closed = await server.inject({
    method: 'POST',
    url: '/cash/sessions/close',
  });
  assert.equal(closed.statusCode, 200, closed.body);
  assert.equal(closed.json().status, 'closed');

  const afterClose = await server.inject({
    method: 'POST',
    url: '/cash/withdraw',
    payload: { amountCents: 100, reason: 'Depois do fechamento' },
  });
  assert.equal(afterClose.statusCode, 409);

  const beforeReprint = connection.db.select().from(documentPrints).all().length;
  const documents = connection.db.select().from(nonFiscalDocuments).all();
  const opening = documents.find((row) => row.kind === 'opening');
  assert.ok(opening);
  const reprinted = await server.inject({
    method: 'POST',
    url: `/cash/documents/${opening.localDocumentId}/reprint`,
  });
  assert.equal(reprinted.statusCode, 200, reprinted.body);
  assert.equal(reprinted.json().copyNumber, 2);
  assert.equal(connection.db.select().from(nonFiscalDocuments).all().length, documents.length);
  assert.equal(connection.db.select().from(documentPrints).all().length, beforeReprint + 1);

  await server.close();
  connection.close();
});
