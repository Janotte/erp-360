import '../../types/fastify.ts';

import { catalogItems } from '@erp-360/mod-catalog';
import {
  inboundDocuments,
  stockAdjustmentLines,
  stockAdjustments,
  stockBalances,
  stockMovements,
} from '@erp-360/mod-inbound';
import {
  applyStockAbsolute,
  applyStockRelative,
  escapeIlike,
  listPageMeta,
} from '@erp-360/shared';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { db } from '../../db/index.ts';
import { listPageQuery } from '../../lib/list-page.ts';

const stockSortFields = [
  'code',
  'name',
  'quantity',
  'averageCost',
  'stockValue',
] as const;

const stockListQuery = z.object({
  ...listPageQuery,
  q: z.string().max(120).optional(),
  sortField: z.enum(stockSortFields).default('code'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
});

function isValidCivilDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const adjustmentBody = z.object({
  type: z.enum(['opening', 'count', 'correction']),
  occurredOn: z
    .string()
    .refine(isValidCivilDate, { message: 'A data do ajuste é inválida.' }),
  reason: z.string().trim().min(1).max(500),
  lines: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        mode: z.enum(['absolute', 'relative']),
        quantity: z.number(),
        unitCost: z.number().nonnegative().optional(),
      }),
    )
    .min(1),
});

const itemParams = z.object({
  itemId: z.string().uuid(),
});

function httpError(status: 400 | 404, message: string): never {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  throw error;
}

function calculationError(error: unknown): never {
  if (error instanceof Error) {
    (error as Error & { status: number }).status = 400;
    throw error;
  }
  httpError(400, 'Não foi possível calcular o ajuste de estoque.');
}

export const stockRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook('preHandler', fastify.autenticarETenant);

  fastify.get('/', { schema: { querystring: stockListQuery } }, async (request) => {
    const { tenantId } = request.user;
    const { page, limit: rawLimit, q, sortField, sortOrder } = request.query;
    const limit = rawLimit ?? 10;
    const offset = (page - 1) * limit;
    const filters = [
      eq(catalogItems.tenantId, tenantId),
      eq(catalogItems.tracksStock, true),
    ];
    const term = q?.trim();
    if (term) {
      const like = `%${escapeIlike(term)}%`;
      const match = or(
        sql`unaccent(${catalogItems.name}) ilike unaccent(${like})`,
        ilike(catalogItems.code, like),
        ilike(catalogItems.sku, like),
      );
      if (match) filters.push(match);
    }

    const balanceJoin = and(
      eq(stockBalances.tenantId, catalogItems.tenantId),
      eq(stockBalances.itemId, catalogItems.id),
    );
    const quantitySql = sql`coalesce(${stockBalances.quantity}, 0)`;
    const averageCostSql = sql`coalesce(${stockBalances.averageCost}, 0)`;
    const stockValueSql = sql`${quantitySql} * ${averageCostSql}`;
    const direction = sortOrder === 'asc' ? 'ASC' : 'DESC';
    const sortSql = {
      code: sql`${catalogItems.code} ${sql.raw(direction)}`,
      name: sql`${catalogItems.name} ${sql.raw(direction)}`,
      quantity: sql`${quantitySql} ${sql.raw(direction)}`,
      averageCost: sql`${averageCostSql} ${sql.raw(direction)}`,
      stockValue: sql`${stockValueSql} ${sql.raw(direction)}`,
    } as const;
    const where = and(...filters);
    const rows = await db
      .select({
        itemId: catalogItems.id,
        name: catalogItems.name,
        code: catalogItems.code,
        sku: catalogItems.sku,
        quantity: sql<string>`${quantitySql}`,
        averageCost: sql<string>`${averageCostSql}`,
      })
      .from(catalogItems)
      .leftJoin(stockBalances, balanceJoin)
      .where(where)
      .orderBy(sortSql[sortField], asc(catalogItems.id))
      .limit(limit)
      .offset(offset);
    const [totalRow] = await db
      .select({ count: sql<number>`count(*)` })
      .from(catalogItems)
      .where(where);
    const total = Number(totalRow?.count || 0);

    return {
      data: rows.map((row) => {
        const quantity = Number(row.quantity);
        const averageCost = Number(row.averageCost);
        return {
          itemId: row.itemId,
          name: row.name,
          code: row.code,
          sku: row.sku,
          quantity,
          averageCost,
          stockValue: quantity * averageCost,
        };
      }),
      meta: listPageMeta(total, page, limit),
    };
  });

  fastify.post(
    '/adjustments',
    { schema: { body: adjustmentBody } },
    async (request) => {
      const { tenantId, userId } = request.user;
      const input = request.body;
      const expectedMode = input.type === 'correction' ? 'relative' : 'absolute';
      if (input.lines.some((line) => line.mode !== expectedMode)) {
        httpError(
          400,
          input.type === 'correction'
            ? 'Correções devem usar o modo relativo.'
            : 'Carga inicial e contagem devem usar o modo absoluto.',
        );
      }
      if (
        input.lines.some(
          (line) =>
            (line.mode === 'absolute' || line.quantity > 0) &&
            line.unitCost === undefined,
        )
      ) {
        httpError(
          400,
          'O custo unitário é obrigatório para entradas e ajustes absolutos.',
        );
      }

      return db.transaction(async (tx) => {
        const [adjustment] = await tx
          .insert(stockAdjustments)
          .values({
            tenantId,
            type: input.type,
            occurredOn: input.occurredOn,
            reason: input.reason,
            createdByUserId: userId,
          })
          .returning({ id: stockAdjustments.id });
        if (!adjustment) httpError(400, 'Não foi possível criar o ajuste.');

        const balances: Array<{
          itemId: string;
          quantity: number;
          averageCost: number;
        }> = [];
        const orderedLines = [...input.lines].sort((left, right) =>
          left.itemId.localeCompare(right.itemId),
        );

        for (const line of orderedLines) {
          const [item] = await tx
            .select({ id: catalogItems.id, tracksStock: catalogItems.tracksStock })
            .from(catalogItems)
            .where(
              and(
                eq(catalogItems.id, line.itemId),
                eq(catalogItems.tenantId, tenantId),
              ),
            )
            .for('update');
          if (!item) httpError(404, 'Item não encontrado.');
          if (!item.tracksStock) {
            httpError(400, 'O item informado não controla estoque.');
          }

          await tx
            .insert(stockBalances)
            .values({
              tenantId,
              itemId: line.itemId,
              quantity: '0.0000',
              averageCost: '0.0000',
            })
            .onConflictDoNothing();
          const [balance] = await tx
            .select({
              quantity: stockBalances.quantity,
              averageCost: stockBalances.averageCost,
            })
            .from(stockBalances)
            .where(
              and(
                eq(stockBalances.tenantId, tenantId),
                eq(stockBalances.itemId, line.itemId),
              ),
            )
            .for('update');
          if (!balance) httpError(400, 'Não foi possível ler o saldo do item.');

          const quantityBefore = Number(balance.quantity);
          const averageCostBefore = Number(balance.averageCost);
          const unitCost = line.unitCost ?? 0;
          let result;
          try {
            result =
              line.mode === 'absolute'
                ? applyStockAbsolute({
                    quantityBefore,
                    averageCostBefore,
                    quantityAfter: line.quantity,
                    averageCostAfter: unitCost,
                  })
                : applyStockRelative({
                    quantityBefore,
                    averageCostBefore,
                    delta: line.quantity,
                    unitCost,
                  });
          } catch (error) {
            calculationError(error);
          }

          await tx
            .update(stockBalances)
            .set({
              quantity: result.quantityAfter.toFixed(4),
              averageCost: result.averageCostAfter.toFixed(4),
            })
            .where(
              and(
                eq(stockBalances.tenantId, tenantId),
                eq(stockBalances.itemId, line.itemId),
              ),
            );
          const lineUnitCost =
            line.mode === 'relative' && line.quantity < 0
              ? (result.movement?.unitCost ?? averageCostBefore)
              : unitCost;
          const [savedLine] = await tx
            .insert(stockAdjustmentLines)
            .values({
              tenantId,
              adjustmentId: adjustment.id,
              itemId: line.itemId,
              mode: line.mode,
              quantity: line.quantity.toFixed(4),
              unitCost: lineUnitCost.toFixed(4),
              quantityBefore: quantityBefore.toFixed(4),
              averageCostBefore: averageCostBefore.toFixed(4),
              quantityAfter: result.quantityAfter.toFixed(4),
              averageCostAfter: result.averageCostAfter.toFixed(4),
            })
            .returning({ id: stockAdjustmentLines.id });
          if (!savedLine) httpError(400, 'Não foi possível gravar a linha do ajuste.');

          if (result.movement) {
            await tx.insert(stockMovements).values({
              tenantId,
              itemId: line.itemId,
              source: 'adjustment',
              documentId: null,
              lineId: null,
              adjustmentId: adjustment.id,
              adjustmentLineId: savedLine.id,
              direction: result.movement.direction,
              quantity: result.movement.quantity.toFixed(4),
              unitCost: result.movement.unitCost.toFixed(4),
              occurredOn: input.occurredOn,
            });
          }
          balances.push({
            itemId: line.itemId,
            quantity: result.quantityAfter,
            averageCost: result.averageCostAfter,
          });
        }

        return {
          id: adjustment.id,
          type: input.type,
          occurredOn: input.occurredOn,
          reason: input.reason,
          balances,
        };
      });
    },
  );

  fastify.get(
    '/:itemId/movements',
    { schema: { params: itemParams } },
    async (request) => {
      const { tenantId } = request.user;
      const { itemId } = request.params;
      const [item] = await db
        .select({ id: catalogItems.id })
        .from(catalogItems)
        .where(
          and(
            eq(catalogItems.id, itemId),
            eq(catalogItems.tenantId, tenantId),
            eq(catalogItems.tracksStock, true),
          ),
        )
        .limit(1);
      if (!item) httpError(404, 'Item não encontrado.');

      const rows = await db
        .select({
          id: stockMovements.id,
          occurredOn: stockMovements.occurredOn,
          createdAt: stockMovements.createdAt,
          source: stockMovements.source,
          direction: stockMovements.direction,
          quantity: stockMovements.quantity,
          unitCost: stockMovements.unitCost,
          adjustmentReason: stockAdjustments.reason,
          documentNumber: inboundDocuments.number,
          accessKey: inboundDocuments.accessKey,
        })
        .from(stockMovements)
        .leftJoin(
          stockAdjustments,
          and(
            eq(stockAdjustments.id, stockMovements.adjustmentId),
            eq(stockAdjustments.tenantId, stockMovements.tenantId),
          ),
        )
        .leftJoin(
          inboundDocuments,
          and(
            eq(inboundDocuments.id, stockMovements.documentId),
            eq(inboundDocuments.tenantId, stockMovements.tenantId),
          ),
        )
        .where(
          and(
            eq(stockMovements.tenantId, tenantId),
            eq(stockMovements.itemId, itemId),
          ),
        )
        .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
        .limit(50);

      return {
        data: rows.map((row) => ({
          id: row.id,
          occurredOn: row.occurredOn,
          createdAt: row.createdAt.toISOString(),
          source: row.source,
          direction: row.direction,
          quantity: Number(row.quantity),
          unitCost: Number(row.unitCost),
          reference:
            row.adjustmentReason ?? row.documentNumber ?? row.accessKey ?? '',
        })),
      };
    },
  );
};
