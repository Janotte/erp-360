import { eq } from 'drizzle-orm';

import {
  cloudFetch,
  cloudJson,
  loadDeviceConfig,
  type CloudFetch,
} from '../cloud.js';
import type { PosDatabase } from '../db/client.js';
import {
  catalogItems,
  numberRanges,
  stockBalances,
} from '../db/schema.js';

type CloudRange = {
  id: string;
  series: string | number;
  startNumber: number;
  endNumber: number;
  nextNumber: number;
};

type CloudCatalogItem = {
  id: string;
  code: string;
  sku: string | null;
  barcode: string | null;
  name: string;
  listPrice: string | null;
  tracksStock: boolean;
};

type CloudStockBalance = {
  itemId: string;
  quantity: number;
  averageCost: number;
};

type Page<T> = {
  data: T[];
  meta: { totalPages: number };
};

async function fetchRange(
  db: PosDatabase,
  deviceId: string,
  fetchImpl: CloudFetch,
): Promise<CloudRange> {
  const path = `/nfce/devices/${encodeURIComponent(deviceId)}/ranges/current`;
  const current = await cloudFetch(db, path, {}, fetchImpl);
  if (current.ok) return cloudJson<CloudRange>(current);
  if (current.status !== 404) return cloudJson<CloudRange>(current);

  return cloudJson<CloudRange>(
    await cloudFetch(
      db,
      `/nfce/devices/${encodeURIComponent(deviceId)}/ranges`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ size: 50 }),
      },
      fetchImpl,
    ),
  );
}

async function fetchPages<T>(
  db: PosDatabase,
  path: string,
  limit: number,
  fetchImpl: CloudFetch,
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; ; page += 1) {
    const separator = path.includes('?') ? '&' : '?';
    const response = await cloudJson<Page<T>>(
      await cloudFetch(
        db,
        `${path}${separator}page=${page}&limit=${limit}`,
        {},
        fetchImpl,
      ),
    );
    rows.push(...response.data);
    if (page >= response.meta.totalPages) return rows;
  }
}

function cents(value: string | number | null): number {
  return Math.round(Number(value ?? 0) * 100);
}

export async function pullSnapshot(
  db: PosDatabase,
  fetchImpl: CloudFetch = fetch,
): Promise<{
  rangeId: string;
  catalogItems: number;
  stockBalances: number;
}> {
  const config = loadDeviceConfig(db);
  const range = await fetchRange(db, config.deviceId, fetchImpl);
  const cloudCatalog = await fetchPages<CloudCatalogItem>(
    db,
    '/catalog/items?isActive=true',
    100,
    fetchImpl,
  );

  let cloudStock: CloudStockBalance[] = [];
  const firstStock = await cloudFetch(
    db,
    '/stock?page=1&limit=50',
    {},
    fetchImpl,
  );
  if (firstStock.status !== 404) {
    const firstPage = await cloudJson<Page<CloudStockBalance>>(firstStock);
    cloudStock.push(...firstPage.data);
    for (let page = 2; page <= firstPage.meta.totalPages; page += 1) {
      const nextPage = await cloudJson<Page<CloudStockBalance>>(
        await cloudFetch(db, `/stock?page=${page}&limit=50`, {}, fetchImpl),
      );
      cloudStock.push(...nextPage.data);
    }
  }

  const now = new Date().toISOString();
  db.transaction((tx) => {
    const localRange = tx
      .select()
      .from(numberRanges)
      .where(eq(numberRanges.id, range.id))
      .get();
    const nextNumber = Math.max(localRange?.nextNumber ?? 0, range.nextNumber);
    tx.insert(numberRanges)
      .values({
        id: range.id,
        series: Number(range.series),
        startNumber: range.startNumber,
        endNumber: range.endNumber,
        nextNumber,
      })
      .onConflictDoUpdate({
        target: numberRanges.id,
        set: {
          series: Number(range.series),
          startNumber: range.startNumber,
          endNumber: range.endNumber,
          nextNumber,
        },
      })
      .run();

    for (const item of cloudCatalog) {
      const values = {
        itemId: item.id,
        code: item.code,
        sku: item.sku,
        barcode: item.barcode,
        name: item.name,
        unitPrice: cents(item.listPrice),
        tracksStock: item.tracksStock,
        updatedAt: now,
      };
      tx.insert(catalogItems)
        .values(values)
        .onConflictDoUpdate({
          target: catalogItems.itemId,
          set: values,
        })
        .run();
    }

    for (const balance of cloudStock) {
      const values = {
        itemId: balance.itemId,
        quantity: Number(balance.quantity).toFixed(4),
        averageCost: cents(balance.averageCost),
        updatedAt: now,
      };
      tx.insert(stockBalances)
        .values(values)
        .onConflictDoUpdate({
          target: stockBalances.itemId,
          set: values,
        })
        .run();
    }
  });

  return {
    rangeId: range.id,
    catalogItems: cloudCatalog.length,
    stockBalances: cloudStock.length,
  };
}
