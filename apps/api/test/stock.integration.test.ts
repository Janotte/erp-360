import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { catalogItems, measures } from '@erp-360/mod-catalog';
import {
  stockAdjustmentLines,
  stockAdjustments,
  stockBalances,
  stockMovements,
} from '@erp-360/mod-inbound';
import { eq } from 'drizzle-orm';

import { buildApp } from '../src/app.ts';
import { env } from '../src/config/index.ts';
import { db } from '../src/db/index.ts';
import { createCompany, removeCompany } from './fixtures.ts';

type StockListPage = {
  data: Array<{
    itemId: string;
    name: string;
    code: string;
    sku: string | null;
    quantity: number;
    averageCost: number;
    stockValue: number;
  }>;
  meta: { total: number; page: number; limit: number; totalPages: number };
};

type AdjustmentResponse = {
  id: string;
  balances: Array<{
    itemId: string;
    quantity: number;
    averageCost: number;
  }>;
};

type MovementList = {
  data: Array<{
    source: 'inbound' | 'adjustment';
    direction: 'in' | 'out';
    quantity: number;
    unitCost: number;
    reference: string;
  }>;
};

describe('ajustes de estoque', { concurrency: false }, () => {
  const app = buildApp({ logger: false });
  let token = '';
  let tenantId = '';
  let stockItemId = '';
  let stockItemBId = '';

  before(async () => {
    assert.equal(env.database.name, 'erp360_test', 'Os testes só rodam no banco erp360_test.');
    await app.ready();
    const company = await createCompany('Ajuste estoque');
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
    const [stockItem] = await db
      .insert(catalogItems)
      .values({
        tenantId,
        code: '000001',
        sku: 'EST-1',
        type: 'product',
        fiscalItemType: 'resale',
        tracksStock: true,
        measureId: measure.id,
        name: 'ITEM ESTOQUE',
      })
      .returning({ id: catalogItems.id });
    const [stockItemB] = await db
      .insert(catalogItems)
      .values({
        tenantId,
        code: '000003',
        sku: 'EST-3',
        type: 'product',
        fiscalItemType: 'resale',
        tracksStock: true,
        measureId: measure.id,
        name: 'AAA ORDEM',
      })
      .returning({ id: catalogItems.id });
    await db.insert(catalogItems).values({
      tenantId,
      code: '000002',
      type: 'product',
      fiscalItemType: 'consumable',
      tracksStock: false,
      measureId: measure.id,
      name: 'ITEM SEM ESTOQUE',
    });
    stockItemId = stockItem.id;
    stockItemBId = stockItemB.id;
  });

  after(async () => {
    if (tenantId) {
      await db.delete(stockMovements).where(eq(stockMovements.tenantId, tenantId));
      await db
        .delete(stockAdjustmentLines)
        .where(eq(stockAdjustmentLines.tenantId, tenantId));
      await db.delete(stockAdjustments).where(eq(stockAdjustments.tenantId, tenantId));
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

  it('lista apenas itens que controlam estoque com saldo inicial zero', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/stock',
      headers: headers(),
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as StockListPage;
    assert.equal(body.meta.total, 2);
    assert.deepEqual(
      body.data.map((row) => row.code),
      ['000001', '000003'],
    );
    assert.deepEqual(body.data[0], {
      itemId: stockItemId,
      name: 'ITEM ESTOQUE',
      code: '000001',
      sku: 'EST-1',
      quantity: 0,
      averageCost: 0,
      stockValue: 0,
    });
  });

  it('ordena a lista por nome e por valor de estoque', async () => {
    await db.insert(stockBalances).values([
      {
        tenantId,
        itemId: stockItemId,
        quantity: '2.0000',
        averageCost: '10.0000',
      },
      {
        tenantId,
        itemId: stockItemBId,
        quantity: '1.0000',
        averageCost: '50.0000',
      },
    ]);

    const byName = await app.inject({
      method: 'GET',
      url: '/stock?sortField=name&sortOrder=asc',
      headers: headers(),
    });
    assert.equal(byName.statusCode, 200, byName.body);
    assert.deepEqual(
      (byName.json() as StockListPage).data.map((row) => row.name),
      ['AAA ORDEM', 'ITEM ESTOQUE'],
    );

    const byValue = await app.inject({
      method: 'GET',
      url: '/stock?sortField=stockValue&sortOrder=desc',
      headers: headers(),
    });
    assert.equal(byValue.statusCode, 200, byValue.body);
    assert.deepEqual(
      (byValue.json() as StockListPage).data.map((row) => ({
        code: row.code,
        stockValue: row.stockValue,
      })),
      [
        { code: '000003', stockValue: 50 },
        { code: '000001', stockValue: 20 },
      ],
    );

    await db.delete(stockBalances).where(eq(stockBalances.tenantId, tenantId));
  });

  it('confirma carga inicial absoluta e grava movimento de ajuste', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/stock/adjustments',
      headers: headers(),
      payload: {
        type: 'opening',
        occurredOn: '2026-12-10',
        reason: 'Carga inicial',
        lines: [
          {
            itemId: stockItemId,
            mode: 'absolute',
            quantity: 10,
            unitCost: 5,
          },
        ],
      },
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as AdjustmentResponse;
    assert.deepEqual(body.balances, [
      { itemId: stockItemId, quantity: 10, averageCost: 5 },
    ]);

    const [balance] = await db
      .select({
        quantity: stockBalances.quantity,
        averageCost: stockBalances.averageCost,
      })
      .from(stockBalances)
      .where(eq(stockBalances.itemId, stockItemId));
    assert.equal(Number(balance?.quantity), 10);
    assert.equal(Number(balance?.averageCost), 5);

    const [movement] = await db
      .select({
        source: stockMovements.source,
        direction: stockMovements.direction,
      })
      .from(stockMovements)
      .where(eq(stockMovements.adjustmentId, body.id));
    assert.deepEqual(movement, { source: 'adjustment', direction: 'in' });
  });

  it('recusa data civil inexistente no ajuste', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/stock/adjustments',
      headers: headers(),
      payload: {
        type: 'opening',
        occurredOn: '2026-99-99',
        reason: 'Data inválida',
        lines: [
          {
            itemId: stockItemId,
            mode: 'absolute',
            quantity: 10,
            unitCost: 5,
          },
        ],
      },
    });

    assert.equal(response.statusCode, 400, response.body);
    assert.match(response.body, /A data do ajuste é inválida\./);
  });

  it('aplica correção relativa de entrada com custo médio ponderado', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/stock/adjustments',
      headers: headers(),
      payload: {
        type: 'correction',
        occurredOn: '2026-12-10',
        reason: 'Correção positiva',
        lines: [
          {
            itemId: stockItemId,
            mode: 'relative',
            quantity: 5,
            unitCost: 7,
          },
        ],
      },
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as AdjustmentResponse;
    assert.deepEqual(body.balances, [
      { itemId: stockItemId, quantity: 15, averageCost: 5.6667 },
    ]);

    const [movement] = await db
      .select({ direction: stockMovements.direction })
      .from(stockMovements)
      .where(eq(stockMovements.adjustmentId, body.id));
    assert.equal(movement?.direction, 'in');
  });

  it('aplica correção relativa de saída sem exigir custo unitário', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/stock/adjustments',
      headers: headers(),
      payload: {
        type: 'correction',
        occurredOn: '2026-12-10',
        reason: 'Correção negativa',
        lines: [
          {
            itemId: stockItemId,
            mode: 'relative',
            quantity: -3,
          },
        ],
      },
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as AdjustmentResponse;
    assert.deepEqual(body.balances, [
      { itemId: stockItemId, quantity: 12, averageCost: 5.6667 },
    ]);

    const [line] = await db
      .select({ unitCost: stockAdjustmentLines.unitCost })
      .from(stockAdjustmentLines)
      .where(eq(stockAdjustmentLines.adjustmentId, body.id));
    assert.equal(Number(line?.unitCost), 5.6667);
  });

  it('exige custo unitário na correção relativa de entrada', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/stock/adjustments',
      headers: headers(),
      payload: {
        type: 'correction',
        occurredOn: '2026-12-10',
        reason: 'Entrada sem custo',
        lines: [
          {
            itemId: stockItemId,
            mode: 'relative',
            quantity: 1,
          },
        ],
      },
    });

    assert.equal(response.statusCode, 400, response.body);
    assert.match(response.body, /custo unitário é obrigatório/i);
  });

  it('exige custo unitário no ajuste absoluto', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/stock/adjustments',
      headers: headers(),
      payload: {
        type: 'count',
        occurredOn: '2026-12-10',
        reason: 'Contagem sem custo',
        lines: [
          {
            itemId: stockItemId,
            mode: 'absolute',
            quantity: 12,
          },
        ],
      },
    });

    assert.equal(response.statusCode, 400, response.body);
    assert.match(response.body, /custo unitário é obrigatório/i);
  });

  it('recusa correção de saída maior que o saldo', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/stock/adjustments',
      headers: headers(),
      payload: {
        type: 'correction',
        occurredOn: '2026-12-10',
        reason: 'Saída inválida',
        lines: [
          {
            itemId: stockItemId,
            mode: 'relative',
            quantity: -20,
            unitCost: 0,
          },
        ],
      },
    });

    assert.equal(response.statusCode, 400, response.body);
    assert.match(response.body, /estoque negativo/);
  });

  it('lista movimentos com o motivo do ajuste na referência', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/stock/${stockItemId}/movements`,
      headers: headers(),
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as MovementList;
    assert.equal(body.data.length, 3);
    assert.equal(body.data[0]?.source, 'adjustment');
    assert.equal(body.data[0]?.reference, 'Correção negativa');
    assert.equal(body.data[1]?.reference, 'Correção positiva');
    assert.equal(body.data[2]?.reference, 'Carga inicial');
  });
});
