import { eq } from 'drizzle-orm';

import type { PosDatabase } from '../db/client.js';
import { catalogItems, stockBalances } from '../db/schema.js';

export class InsufficientLocalStockError extends Error {
  readonly itemId: string;
  readonly code: string;
  /** Nome do item no catálogo. */
  readonly itemName: string;
  readonly available: number;
  readonly requested: number;

  constructor(params: {
    itemId: string;
    code: string;
    name: string;
    available: number;
    requested: number;
  }) {
    super(
      `Insufficient local stock for ${params.code}: available ${params.available}, requested ${params.requested}`,
    );
    this.name = 'InsufficientLocalStockError';
    this.itemId = params.itemId;
    this.code = params.code;
    this.itemName = params.name;
    this.available = params.available;
    this.requested = params.requested;
  }
}

type StockSaleItem = {
  itemId: string;
  quantity: number;
};

type Transaction = Parameters<Parameters<PosDatabase['transaction']>[0]>[0];

export function applyLocalStockOut(tx: Transaction, items: StockSaleItem[]): void {
  const requestedByItem = new Map<string, number>();
  for (const item of items) {
    requestedByItem.set(item.itemId, (requestedByItem.get(item.itemId) ?? 0) + item.quantity);
  }

  const now = new Date().toISOString();

  for (const [itemId, requested] of requestedByItem) {
    const catalogItem = tx
      .select()
      .from(catalogItems)
      .where(eq(catalogItems.itemId, itemId))
      .get();
    if (!catalogItem || !catalogItem.tracksStock) continue;

    const balance = tx
      .select()
      .from(stockBalances)
      .where(eq(stockBalances.itemId, itemId))
      .get();
    const available = balance ? Number(balance.quantity) : Number.NaN;
    if (!balance || !(available >= requested)) {
      throw new InsufficientLocalStockError({
        itemId,
        code: catalogItem.code,
        name: catalogItem.name,
        available: balance ? available : 0,
        requested,
      });
    }

    tx.update(stockBalances)
      .set({
        quantity: (available - requested).toFixed(4),
        updatedAt: now,
      })
      .where(eq(stockBalances.itemId, itemId))
      .run();
  }
}
