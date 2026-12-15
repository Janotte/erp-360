import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { catalogItems, measures } from '@erp-360/mod-catalog';
import { receivables } from '@erp-360/mod-financial';
import { stockBalances, stockMovements } from '@erp-360/mod-inbound';
import { persons } from '@erp-360/mod-persons';
import {
  nfceCashMovements,
  nfceCashSessions,
  nfceDevices,
  nfceDocumentPrints,
  nfceNonFiscalDocuments,
  nfceDocumentItems,
  nfceDocumentPayments,
  nfceDocuments,
  nfceNumberRanges,
  nfceStockDivergences,
} from '@erp-360/mod-nfce';
import { and, eq } from 'drizzle-orm';

import { buildApp } from '../src/app.ts';
import { env } from '../src/config/index.ts';
import { db } from '../src/db/index.ts';
import { createCompany, removeCompany } from './fixtures.ts';

type DeviceResponse = {
  id: string;
};

type RangeResponse = {
  startNumber: number;
  endNumber: number;
  nextNumber: number;
};

type SyncResponse = {
  sales: Array<{
    localSaleId: string;
    status: 'accepted' | 'duplicate' | 'rejected';
    reason?: string;
    documentId?: string;
    divergences?: Array<{
      itemId: string;
      quantityRequested: string;
      quantityAvailable: string;
      quantityShort: string;
    }>;
  }>;
  cashMovements: Array<{
    localMovementId: string;
    status: 'accepted' | 'duplicate' | 'rejected';
  }>;
};

describe('fundação NFC-e', { concurrency: false }, () => {
  const app = buildApp({ logger: false });
  let tenantId = '';
  let token = '';
  let deviceId = '';
  let itemId = '';

  before(async () => {
    assert.equal(
      env.database.name,
      'erp360_test',
      'Os testes só rodam no banco erp360_test.',
    );
    await app.ready();

    const company = await createCompany('Fundação NFC-e');
    tenantId = company.tenantId;
    token = app.jwt.sign({ userId: company.userId, tenantId });

    const [measure] = await db
      .insert(measures)
      .values({
        tenantId,
        name: 'Unidade',
        abbreviation: 'UN',
        measureType: 'unit',
        showOnProduct: true,
      })
      .returning({ id: measures.id });
    const [item] = await db
      .insert(catalogItems)
      .values({
        tenantId,
        code: '000001',
        type: 'product',
        fiscalItemType: 'resale',
        tracksStock: true,
        measureId: measure.id,
        name: 'ITEM NFC-E',
      })
      .returning({ id: catalogItems.id });
    itemId = item.id;

    await db.insert(stockBalances).values({
      tenantId,
      itemId,
      quantity: '10.0000',
      averageCost: '5.0000',
    });
  });

  after(async () => {
    if (tenantId) {
      await db.delete(nfceDocumentPrints).where(eq(nfceDocumentPrints.tenantId, tenantId));
      await db
        .delete(nfceNonFiscalDocuments)
        .where(eq(nfceNonFiscalDocuments.tenantId, tenantId));
      await db.delete(receivables).where(eq(receivables.tenantId, tenantId));
      await db.delete(stockMovements).where(eq(stockMovements.tenantId, tenantId));
      await db
        .delete(nfceStockDivergences)
        .where(eq(nfceStockDivergences.tenantId, tenantId));
      await db
        .delete(nfceDocumentPayments)
        .where(eq(nfceDocumentPayments.tenantId, tenantId));
      await db.delete(nfceDocumentItems).where(eq(nfceDocumentItems.tenantId, tenantId));
      await db.delete(nfceDocuments).where(eq(nfceDocuments.tenantId, tenantId));
      await db.delete(nfceCashMovements).where(eq(nfceCashMovements.tenantId, tenantId));
      await db.delete(nfceCashSessions).where(eq(nfceCashSessions.tenantId, tenantId));
      await db.delete(nfceNumberRanges).where(eq(nfceNumberRanges.tenantId, tenantId));
      await db.delete(nfceDevices).where(eq(nfceDevices.tenantId, tenantId));
      await db.delete(stockBalances).where(eq(stockBalances.tenantId, tenantId));
      await db.delete(catalogItems).where(eq(catalogItems.tenantId, tenantId));
      await db.delete(measures).where(eq(measures.tenantId, tenantId));
      await removeCompany(tenantId);
    }
    await app.close();
  });

  function headers() {
    return { authorization: `Bearer ${token}` };
  }

  function salePayload({
    localSaleId = 'venda-local-1',
    series = '001',
    number = 1,
    quantity = 3,
    payments,
  }: {
    localSaleId?: string;
    series?: string;
    number?: number;
    quantity?: number;
    payments?: Array<{
      meansCode: string;
      amount: number;
      generateReceivable?: boolean;
      dueDays?: number;
    }>;
  } = {}) {
    return {
      deviceId,
      sales: [
        {
          localSaleId,
          series,
          number,
          occurredOn: '2026-12-11',
          signedXml: '<nfeProc/>',
          items: [
            {
              lineNumber: 1,
              itemId,
              code: '000001',
              description: 'ITEM NFC-E',
              quantity,
              unitPrice: 1_000,
              totalAmount: quantity * 1_000,
            },
          ],
          payments: payments ?? [{ meansCode: '01', amount: quantity * 1_000 }],
        },
      ],
      cashMovements: [],
    };
  }

  it('cria dispositivo NFC-e', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/nfce/devices',
      headers: headers(),
      payload: { code: 'PDV-1', name: 'Caixa principal', series: '001' },
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as DeviceResponse;
    assert.ok(body.id);
    deviceId = body.id;
  });

  it('aloca faixa de dez números com o próximo no início', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/nfce/devices/${deviceId}/ranges`,
      headers: headers(),
      payload: { size: 10 },
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as RangeResponse;
    assert.equal(body.endNumber - body.startNumber + 1, 10);
    assert.equal(body.nextNumber, body.startNumber);
  });

  it('rejeita venda com série diferente da série do dispositivo', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload: salePayload({
        localSaleId: 'venda-serie-incorreta',
        series: '002',
      }),
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as SyncResponse;
    assert.equal(body.sales[0]?.status, 'rejected');
    assert.equal(
      body.sales[0]?.reason,
      'A série da venda não corresponde à série do dispositivo.',
    );
  });

  it('trata a série 1 como a série 001 do dispositivo', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload: salePayload({
        localSaleId: 'venda-serie-sem-zeros',
        series: '1',
        number: 9_999,
      }),
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as SyncResponse;
    assert.equal(body.sales[0]?.status, 'rejected');
    assert.match(
      body.sales[0]?.reason ?? '',
      /não pertence a uma faixa aberta/,
    );
  });

  it('rejeita venda cujo número não seja o próximo da faixa', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload: salePayload({
        localSaleId: 'venda-fora-de-sequencia',
        number: 2,
      }),
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as SyncResponse;
    assert.equal(body.sales[0]?.status, 'rejected');
    assert.equal(
      body.sales[0]?.reason,
      'O número da venda não corresponde ao próximo número da faixa (1).',
    );
  });

  it('sincroniza venda e baixa o estoque com movimento NFC-e', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload: salePayload(),
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as SyncResponse;
    assert.equal(body.sales[0]?.status, 'accepted');

    const [balance] = await db
      .select({ quantity: stockBalances.quantity })
      .from(stockBalances)
      .where(and(eq(stockBalances.tenantId, tenantId), eq(stockBalances.itemId, itemId)));
    assert.equal(Number(balance?.quantity), 7);

    const [movement] = await db
      .select({
        source: stockMovements.source,
        direction: stockMovements.direction,
        quantity: stockMovements.quantity,
        nfceDocumentId: stockMovements.nfceDocumentId,
        nfceDocumentItemId: stockMovements.nfceDocumentItemId,
      })
      .from(stockMovements)
      .where(eq(stockMovements.tenantId, tenantId));
    assert.deepEqual(
      movement && {
        source: movement.source,
        direction: movement.direction,
        quantity: movement.quantity,
      },
      {
        source: 'nfce',
        direction: 'out',
        quantity: '3.0000',
      },
    );
    assert.equal(movement?.nfceDocumentId, body.sales[0]?.documentId);
    assert.ok(movement?.nfceDocumentItemId);

    const [range] = await db
      .select({ nextNumber: nfceNumberRanges.nextNumber })
      .from(nfceNumberRanges)
      .where(
        and(
          eq(nfceNumberRanges.tenantId, tenantId),
          eq(nfceNumberRanges.deviceId, deviceId),
        ),
      );
    assert.equal(range?.nextNumber, 2);
  });

  it('trata replay da venda como duplicado sem nova baixa', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload: salePayload(),
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as SyncResponse;
    assert.equal(body.sales[0]?.status, 'duplicate');

    const [balance] = await db
      .select({ quantity: stockBalances.quantity })
      .from(stockBalances)
      .where(and(eq(stockBalances.tenantId, tenantId), eq(stockBalances.itemId, itemId)));
    assert.equal(Number(balance?.quantity), 7);

    const movements = await db
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .where(eq(stockMovements.tenantId, tenantId));
    assert.equal(movements.length, 1);

    const [range] = await db
      .select({ nextNumber: nfceNumberRanges.nextNumber })
      .from(nfceNumberRanges)
      .where(
        and(
          eq(nfceNumberRanges.tenantId, tenantId),
          eq(nfceNumberRanges.deviceId, deviceId),
        ),
      );
    assert.equal(range?.nextNumber, 2);
  });

  it('aceita venda com estoque parcial e registra divergência', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload: salePayload({
        localSaleId: 'venda-sem-estoque',
        number: 2,
        quantity: 8,
      }),
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as SyncResponse;
    assert.equal(body.sales[0]?.status, 'accepted');
    assert.deepEqual(body.sales[0]?.divergences, [
      {
        itemId,
        quantityRequested: '8.0000',
        quantityAvailable: '7.0000',
        quantityShort: '1.0000',
      },
    ]);

    const [balance] = await db
      .select({ quantity: stockBalances.quantity })
      .from(stockBalances)
      .where(and(eq(stockBalances.tenantId, tenantId), eq(stockBalances.itemId, itemId)));
    assert.equal(Number(balance?.quantity), 0);

    const [document] = await db
      .select({ id: nfceDocuments.id, status: nfceDocuments.status })
      .from(nfceDocuments)
      .where(
        and(
          eq(nfceDocuments.tenantId, tenantId),
          eq(nfceDocuments.localSaleId, 'venda-sem-estoque'),
        ),
      );
    assert.ok(document?.id);
    assert.equal(document.status, 'accepted');
    assert.equal(body.sales[0]?.documentId, document.id);

    const [movement] = await db
      .select({
        quantity: stockMovements.quantity,
        nfceDocumentId: stockMovements.nfceDocumentId,
      })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.tenantId, tenantId),
          eq(stockMovements.nfceDocumentId, document.id),
        ),
      );
    assert.equal(movement?.quantity, '7.0000');

    const [divergence] = await db
      .select({
        itemId: nfceStockDivergences.itemId,
        quantityRequested: nfceStockDivergences.quantityRequested,
        quantityAvailable: nfceStockDivergences.quantityAvailable,
        quantityShort: nfceStockDivergences.quantityShort,
      })
      .from(nfceStockDivergences)
      .where(
        and(
          eq(nfceStockDivergences.tenantId, tenantId),
          eq(nfceStockDivergences.documentId, document.id),
        ),
      );
    assert.deepEqual(divergence, {
      itemId,
      quantityRequested: '8.0000',
      quantityAvailable: '7.0000',
      quantityShort: '1.0000',
    });

    const [range] = await db
      .select({ nextNumber: nfceNumberRanges.nextNumber })
      .from(nfceNumberRanges)
      .where(
        and(
          eq(nfceNumberRanges.tenantId, tenantId),
          eq(nfceNumberRanges.deviceId, deviceId),
        ),
      );
    assert.equal(range?.nextNumber, 3);
  });

  it('aceita venda sem saldo disponível e grava só a divergência', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload: salePayload({
        localSaleId: 'venda-estoque-zerado',
        number: 3,
        quantity: 2,
      }),
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as SyncResponse;
    assert.equal(body.sales[0]?.status, 'accepted');
    assert.deepEqual(body.sales[0]?.divergences, [
      {
        itemId,
        quantityRequested: '2.0000',
        quantityAvailable: '0.0000',
        quantityShort: '2.0000',
      },
    ]);

    const [balance] = await db
      .select({ quantity: stockBalances.quantity })
      .from(stockBalances)
      .where(and(eq(stockBalances.tenantId, tenantId), eq(stockBalances.itemId, itemId)));
    assert.equal(Number(balance?.quantity), 0);

    const movements = await db
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .where(
        and(
          eq(stockMovements.tenantId, tenantId),
          eq(stockMovements.nfceDocumentId, body.sales[0]!.documentId!),
        ),
      );
    assert.equal(movements.length, 0);

    const [divergence] = await db
      .select({
        quantityShort: nfceStockDivergences.quantityShort,
      })
      .from(nfceStockDivergences)
      .where(
        and(
          eq(nfceStockDivergences.tenantId, tenantId),
          eq(nfceStockDivergences.documentId, body.sales[0]!.documentId!),
        ),
      );
    assert.equal(divergence?.quantityShort, '2.0000');
  });

  it('gera receber com vencimento somado aos dias da forma', async () => {
    const payload = salePayload({
      localSaleId: 'venda-receber',
      number: 4,
      quantity: 1,
      payments: [
        {
          meansCode: '03',
          amount: 1_000,
          generateReceivable: true,
          dueDays: 30,
        },
      ],
    });

    const response = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload,
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as SyncResponse;
    assert.equal(body.sales[0]?.status, 'accepted');

    const titles = await db
      .select({
        description: receivables.description,
        issueOn: receivables.issueOn,
        dueOn: receivables.dueOn,
        installmentAmount: receivables.installmentAmount,
        status: receivables.status,
        documentNumber: receivables.documentNumber,
        debtorName: persons.name,
      })
      .from(receivables)
      .innerJoin(persons, eq(persons.id, receivables.debtorId))
      .where(eq(receivables.tenantId, tenantId));

    assert.equal(titles.length, 1);
    assert.equal(titles[0]?.issueOn, '2026-12-11');
    assert.equal(titles[0]?.dueOn, '2027-01-10');
    assert.equal(titles[0]?.installmentAmount, 1_000);
    assert.equal(titles[0]?.status, 'pendente');
    assert.equal(titles[0]?.documentNumber, 'NFC-e 001/4');
    assert.equal(titles[0]?.debtorName, 'Consumidor Final');
    assert.match(titles[0]?.description ?? '', /NFC-e série 001 nº 4/);

    const replay = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload,
    });
    assert.equal(replay.statusCode, 200, replay.body);
    assert.equal((replay.json() as SyncResponse).sales[0]?.status, 'duplicate');

    const afterReplay = await db
      .select({ id: receivables.id })
      .from(receivables)
      .where(eq(receivables.tenantId, tenantId));
    assert.equal(afterReplay.length, 1);
  });

  it('aceita suprimento e trata o replay como duplicado', async () => {
    const payload = {
      deviceId,
      sales: [],
      cashMovements: [
        {
          localMovementId: 'suprimento-local-1',
          type: 'supply',
          amount: 5_000,
          occurredAt: '2026-12-11T15:00:00.000Z',
        },
      ],
    };

    const accepted = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload,
    });
    assert.equal(accepted.statusCode, 200, accepted.body);
    assert.equal((accepted.json() as SyncResponse).cashMovements[0]?.status, 'accepted');

    const duplicate = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload,
    });
    assert.equal(duplicate.statusCode, 200, duplicate.body);
    assert.equal(
      (duplicate.json() as SyncResponse).cashMovements[0]?.status,
      'duplicate',
    );

    const movements = await db
      .select({ id: nfceCashMovements.id })
      .from(nfceCashMovements)
      .where(eq(nfceCashMovements.tenantId, tenantId));
    assert.equal(movements.length, 1);
  });

  it('sincroniza a sessão e a reimpressão sem abrir outro comprovante', async () => {
    const issuer = {
      name: 'EMPRESA',
      taxId: '12345678000195',
      ie: 'ISENTO',
      addressLine: 'Rua 1',
    };
    const payload = {
      deviceId,
      sales: [],
      cashMovements: [
        {
          localMovementId: 'movimento-sessao-1',
          type: 'supply' as const,
          amount: 2_000,
          occurredAt: '2026-12-14T15:05:00.000Z',
          localSessionId: 'sessao-local-1',
          reason: 'Reforço de troco',
          meansCode: '01',
        },
      ],
      sessions: [
        {
          localSessionId: 'sessao-local-1',
          number: 1,
          status: 'open' as const,
          operatorName: 'Maria',
          openingAmount: 1_000,
          openedAt: '2026-12-14T15:00:00.000Z',
          closedAt: null,
          countedAmount: null,
          differenceAmount: null,
          reconciledAt: null,
          issuer,
        },
      ],
      nonFiscalDocuments: [
        {
          localDocumentId: 'doc-local-1',
          localSessionId: 'sessao-local-1',
          number: 1,
          kind: 'opening' as const,
          sourceLocalId: 'sessao-local-1',
          issuedAt: '2026-12-14T15:00:00.000Z',
          payload: { title: 'ABERTURA DE CAIXA' },
        },
      ],
      documentPrints: [
        {
          localPrintId: 'print-local-1',
          localDocumentId: 'doc-local-1',
          printedAt: '2026-12-14T15:00:01.000Z',
          copyNumber: 1,
        },
      ],
    };

    const accepted = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload,
    });
    assert.equal(accepted.statusCode, 200, accepted.body);
    const acceptedBody = accepted.json() as {
      sessions: Array<{ status: string }>;
      nonFiscalDocuments: Array<{ status: string }>;
      documentPrints: Array<{ status: string }>;
      cashMovements: Array<{ status: string }>;
    };
    assert.equal(acceptedBody.sessions[0]?.status, 'accepted');
    assert.equal(acceptedBody.nonFiscalDocuments[0]?.status, 'accepted');
    assert.equal(acceptedBody.documentPrints[0]?.status, 'accepted');
    assert.equal(acceptedBody.cashMovements[0]?.status, 'accepted');

    const replay = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload,
    });
    assert.equal(replay.statusCode, 200, replay.body);
    const replayBody = replay.json() as typeof acceptedBody;
    assert.equal(replayBody.sessions[0]?.status, 'duplicate');
    assert.equal(replayBody.nonFiscalDocuments[0]?.status, 'duplicate');
    assert.equal(replayBody.documentPrints[0]?.status, 'duplicate');

    const closed = await app.inject({
      method: 'POST',
      url: '/nfce/sync',
      headers: headers(),
      payload: {
        ...payload,
        cashMovements: [],
        nonFiscalDocuments: [],
        documentPrints: [
          {
            localPrintId: 'print-local-2',
            localDocumentId: 'doc-local-1',
            printedAt: '2026-12-14T18:00:00.000Z',
            copyNumber: 2,
          },
        ],
        sessions: [
          {
            ...payload.sessions[0],
            status: 'closed',
            closedAt: '2026-12-14T18:00:00.000Z',
            countedAmount: 3_000,
            differenceAmount: 0,
            reconciledAt: '2026-12-14T17:50:00.000Z',
          },
        ],
      },
    });
    assert.equal(closed.statusCode, 200, closed.body);
    const closedBody = closed.json() as typeof acceptedBody;
    assert.equal(closedBody.sessions[0]?.status, 'accepted');
    assert.equal(closedBody.documentPrints[0]?.status, 'accepted');

    const sessions = await db
      .select({
        status: nfceCashSessions.status,
        countedAmount: nfceCashSessions.countedAmount,
      })
      .from(nfceCashSessions)
      .where(eq(nfceCashSessions.tenantId, tenantId));
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0]?.status, 'closed');
    assert.equal(sessions[0]?.countedAmount, 3_000);

    const documents = await db
      .select({ id: nfceNonFiscalDocuments.id })
      .from(nfceNonFiscalDocuments)
      .where(eq(nfceNonFiscalDocuments.tenantId, tenantId));
    assert.equal(documents.length, 1);

    const prints = await db
      .select({ id: nfceDocumentPrints.id })
      .from(nfceDocumentPrints)
      .where(eq(nfceDocumentPrints.tenantId, tenantId));
    assert.equal(prints.length, 2);

    const [movement] = await db
      .select({ sessionId: nfceCashMovements.sessionId })
      .from(nfceCashMovements)
      .where(eq(nfceCashMovements.localMovementId, 'movimento-sessao-1'));
    assert.ok(movement?.sessionId);
  });
});
