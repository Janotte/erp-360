import { eq, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { PosDatabase } from '../db/client.js';
import { catalogItems, stockBalances } from '../db/schema.js';

const searchQuerySchema = z.object({
  q: z.string().optional().default(''),
});

export function registerCatalogRoutes(
  server: FastifyInstance,
  db: PosDatabase,
): void {
  server.get('/catalog/search', async (request, reply) => {
    const parsed = searchQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'invalid_request',
        issues: parsed.error.issues,
      });
    }

    const q = parsed.data.q.trim();
    if (!q) {
      return reply.send([]);
    }

    const pattern = `%${q.toLowerCase()}%`;
    const rows = db
      .select({
        itemId: catalogItems.itemId,
        code: catalogItems.code,
        sku: catalogItems.sku,
        barcode: catalogItems.barcode,
        name: catalogItems.name,
        unitPrice: catalogItems.unitPrice,
        tracksStock: catalogItems.tracksStock,
        stockQuantity: stockBalances.quantity,
      })
      .from(catalogItems)
      .leftJoin(stockBalances, eq(stockBalances.itemId, catalogItems.itemId))
      .where(
        or(
          sql`lower(${catalogItems.code}) like ${pattern}`,
          sql`lower(coalesce(${catalogItems.sku}, '')) like ${pattern}`,
          sql`lower(coalesce(${catalogItems.barcode}, '')) like ${pattern}`,
          sql`lower(${catalogItems.name}) like ${pattern}`,
        ),
      )
      .all()
      .sort(
        (left, right) =>
          left.name.localeCompare(right.name, 'pt-BR', {
            sensitivity: 'base',
          }) ||
          left.code.localeCompare(right.code, 'pt-BR', {
            sensitivity: 'base',
          }),
      )
      .slice(0, 20);

    return reply.send(
      rows.map((row) => ({
        ...row,
        stockQuantity: row.stockQuantity ?? null,
      })),
    );
  });
}
