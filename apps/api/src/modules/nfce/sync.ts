import '../../types/fastify.ts';

import { catalogItems } from '@erp-360/mod-catalog';
import { paymentMethods } from '@erp-360/mod-financial';
import { stockBalances, stockMovements } from '@erp-360/mod-inbound';
import {
  nfceCashMovements,
  nfceDevices,
  nfceDocumentItems,
  nfceDocumentPayments,
  nfceDocuments,
  nfceNumberRanges,
  nfceStockDivergences,
} from '@erp-360/mod-nfce';
import { round4 } from '@erp-360/shared';
import { and, eq, gte, inArray, lte } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { db } from '../../db/index.ts';
import { findPgError, uniqueViolation } from '../../lib/postgres-errors.ts';
import {
  ingestCashSessions,
  ingestDocumentPrints,
  ingestNonFiscalDocuments,
  resolveCashSessionId,
} from './cash-sync.ts';
import { createNfceReceivables } from './receivable.ts';

const saleSchema = z.object({
  localSaleId: z.string().min(1).max(64),
  series: z.string(),
  number: z.number().int().positive(),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  signedXml: z.string().min(1),
  discountAmount: z.number().int().nonnegative().default(0),
  localSessionId: z.string().min(1).max(64).optional(),
  items: z
    .array(
      z.object({
        lineNumber: z.number().int().positive(),
        itemId: z.string().uuid(),
        code: z.string(),
        description: z.string(),
        quantity: z.number().positive(),
        unitPrice: z.number().int().nonnegative(),
        totalAmount: z.number().int().nonnegative(),
      }),
    )
    .min(1),
  payments: z
    .array(
      z.object({
        paymentMethodId: z.string().uuid().optional(),
        meansCode: z.string().regex(/^[0-9]{2}$/),
        amount: z.number().int().positive(),
        generateReceivable: z.boolean().optional().default(false),
        dueDays: z.number().int().min(0).max(365).optional().default(0),
      }),
    )
    .min(1),
});

const cashMovementSchema = z.object({
  localMovementId: z.string().min(1).max(64),
  type: z.enum(['supply', 'withdraw']),
  amount: z.number().int().positive(),
  occurredAt: z.string().datetime(),
  localSessionId: z.string().min(1).max(64).optional(),
  reason: z.string().max(255).optional(),
  meansCode: z.string().regex(/^[0-9]{2}$/).optional(),
});

const issuerSchema = z.object({
  name: z.string().min(1).max(120),
  taxId: z.string().min(1).max(20),
  ie: z.string().max(20),
  addressLine: z.string().max(200),
});

const cashSessionSchema = z.object({
  localSessionId: z.string().min(1).max(64),
  number: z.number().int().positive(),
  status: z.enum(['open', 'closed']),
  operatorName: z.string().min(1).max(120),
  openingAmount: z.number().int().nonnegative(),
  openedAt: z.string().datetime(),
  closedAt: z.string().datetime().nullable().optional(),
  countedAmount: z.number().int().nonnegative().nullable().optional(),
  differenceAmount: z.number().int().nullable().optional(),
  reconciledAt: z.string().datetime().nullable().optional(),
  issuer: issuerSchema,
});

const nonFiscalDocumentSchema = z.object({
  localDocumentId: z.string().min(1).max(64),
  localSessionId: z.string().min(1).max(64),
  number: z.number().int().positive(),
  kind: z.enum(['opening', 'supply', 'withdraw', 'reconciliation', 'closing']),
  sourceLocalId: z.string().min(1).max(64).nullable().optional(),
  issuedAt: z.string().datetime(),
  payload: z.unknown(),
});

const documentPrintSchema = z.object({
  localPrintId: z.string().min(1).max(64),
  localDocumentId: z.string().min(1).max(64),
  printedAt: z.string().datetime(),
  copyNumber: z.number().int().positive(),
});

const syncBody = z.object({
  deviceId: z.string().uuid(),
  sales: z.array(saleSchema).default([]),
  cashMovements: z.array(cashMovementSchema).default([]),
  sessions: z.array(cashSessionSchema).default([]),
  nonFiscalDocuments: z.array(nonFiscalDocumentSchema).default([]),
  documentPrints: z.array(documentPrintSchema).default([]),
});

type StockDivergenceResult = {
  itemId: string;
  quantityRequested: string;
  quantityAvailable: string;
  quantityShort: string;
};

function sameSeries(left: string, right: string): boolean {
  const normalize = (value: string) => {
    const digits = value.replace(/\D/g, '');
    if (!/^[0-9]{1,3}$/.test(digits)) return null;
    return String(Number(digits));
  };
  const normalizedLeft = normalize(left);
  const normalizedRight = normalize(right);
  return normalizedLeft != null && normalizedLeft === normalizedRight;
}

type SaleResult = {
  localSaleId: string;
  status: 'accepted' | 'duplicate' | 'rejected';
  reason?: string;
  documentId?: string;
  divergences?: StockDivergenceResult[];
};

type CashMovementResult = {
  localMovementId: string;
  status: 'accepted' | 'duplicate' | 'rejected';
  reason?: string;
};

class SyncRejection extends Error {}

function databaseRejectionReason(error: unknown): string | null {
  const violation = uniqueViolation(error);
  if (violation) {
    const name = violation.constraint ?? '';
    if (name.includes('nfce_documents_tenant_series_number_unique')) {
      return 'A série e o número da NFC-e já foram utilizados.';
    }
    return 'A venda contém dados duplicados.';
  }
  if (findPgError(error, '23503')) {
    return 'A venda referencia um cadastro inexistente.';
  }
  if (
    findPgError(error, '22001') ||
    findPgError(error, '22003') ||
    findPgError(error, '22008')
  ) {
    return 'A venda contém valores fora do formato permitido.';
  }
  return null;
}

export const nfceSyncRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook('preHandler', fastify.autenticarETenant);

  fastify.post('/sync', { schema: { body: syncBody } }, async (request) => {
    const { tenantId } = request.user;
    const { deviceId } = request.body;
    const [device] = await db
      .select({ id: nfceDevices.id, series: nfceDevices.series })
      .from(nfceDevices)
      .where(
        and(
          eq(nfceDevices.id, deviceId),
          eq(nfceDevices.tenantId, tenantId),
          eq(nfceDevices.isActive, true),
        ),
      )
      .limit(1);
    if (!device) {
      const error = new Error('Dispositivo não encontrado ou inativo.') as Error & {
        status: number;
      };
      error.status = 404;
      throw error;
    }

    const sessions = await ingestCashSessions(
      db,
      tenantId,
      deviceId,
      request.body.sessions,
    );

    const sales: SaleResult[] = [];
    for (const sale of request.body.sales) {
      try {
        const result = await db.transaction(async (tx) => {
          const [existing] = await tx
            .select({ id: nfceDocuments.id })
            .from(nfceDocuments)
            .where(
              and(
                eq(nfceDocuments.tenantId, tenantId),
                eq(nfceDocuments.deviceId, deviceId),
                eq(nfceDocuments.localSaleId, sale.localSaleId),
              ),
            )
            .limit(1);
          if (existing) {
            return { status: 'duplicate' as const, documentId: existing.id };
          }

          if (!sameSeries(sale.series, device.series)) {
            throw new SyncRejection(
              'A série da venda não corresponde à série do dispositivo.',
            );
          }

          const [range] = await tx
            .select({
              id: nfceNumberRanges.id,
              endNumber: nfceNumberRanges.endNumber,
              nextNumber: nfceNumberRanges.nextNumber,
            })
            .from(nfceNumberRanges)
            .where(
              and(
                eq(nfceNumberRanges.tenantId, tenantId),
                eq(nfceNumberRanges.deviceId, deviceId),
                eq(nfceNumberRanges.series, device.series),
                lte(nfceNumberRanges.startNumber, sale.number),
                gte(nfceNumberRanges.endNumber, sale.number),
              ),
            )
            .for('update')
            .limit(1);
          if (!range || range.nextNumber > range.endNumber) {
            throw new SyncRejection(
              'O número da venda não pertence a uma faixa aberta do dispositivo.',
            );
          }

          const [duplicateAfterRangeLock] = await tx
            .select({ id: nfceDocuments.id })
            .from(nfceDocuments)
            .where(
              and(
                eq(nfceDocuments.tenantId, tenantId),
                eq(nfceDocuments.deviceId, deviceId),
                eq(nfceDocuments.localSaleId, sale.localSaleId),
              ),
            )
            .limit(1);
          if (duplicateAfterRangeLock) {
            return {
              status: 'duplicate' as const,
              documentId: duplicateAfterRangeLock.id,
            };
          }

          if (sale.number !== range.nextNumber) {
            throw new SyncRejection(
              `O número da venda não corresponde ao próximo número da faixa (${range.nextNumber}).`,
            );
          }

          const totalAmount = sale.items.reduce(
            (total, item) => total + item.totalAmount,
            0,
          );
          const sessionId = await resolveCashSessionId(
            tx,
            tenantId,
            deviceId,
            sale.localSessionId,
          );
          const [document] = await tx
            .insert(nfceDocuments)
            .values({
              tenantId,
              deviceId,
              localSaleId: sale.localSaleId,
              series: device.series,
              number: sale.number,
              status: 'accepted',
              occurredOn: sale.occurredOn,
              signedXml: sale.signedXml,
              totalAmount,
              discountAmount: sale.discountAmount,
              sessionId,
              localSessionId: sale.localSessionId ?? null,
            })
            .onConflictDoNothing({
              target: [
                nfceDocuments.tenantId,
                nfceDocuments.deviceId,
                nfceDocuments.localSaleId,
              ],
            })
            .returning({ id: nfceDocuments.id });
          if (!document) {
            const [duplicate] = await tx
              .select({ id: nfceDocuments.id })
              .from(nfceDocuments)
              .where(
                and(
                  eq(nfceDocuments.tenantId, tenantId),
                  eq(nfceDocuments.deviceId, deviceId),
                  eq(nfceDocuments.localSaleId, sale.localSaleId),
                ),
              )
              .limit(1);
            if (duplicate) {
              return { status: 'duplicate' as const, documentId: duplicate.id };
            }
            throw new SyncRejection('Não foi possível registrar a venda.');
          }

          const paymentMethodIds = [
            ...new Set(
              sale.payments.flatMap((payment) =>
                payment.paymentMethodId ? [payment.paymentMethodId] : [],
              ),
            ),
          ];
          if (paymentMethodIds.length > 0) {
            const methods = await tx
              .select({ id: paymentMethods.id })
              .from(paymentMethods)
              .where(
                and(
                  eq(paymentMethods.tenantId, tenantId),
                  inArray(paymentMethods.id, paymentMethodIds),
                ),
              );
            if (methods.length !== paymentMethodIds.length) {
              throw new SyncRejection('Forma de pagamento não encontrada.');
            }
          }

          const quantities = new Map<string, number>();
          for (const item of sale.items) {
            const quantity = round4(item.quantity);
            if (quantity <= 0) {
              throw new SyncRejection(
                `A quantidade do item ${item.code || item.itemId} é inválida.`,
              );
            }
            quantities.set(
              item.itemId,
              round4((quantities.get(item.itemId) ?? 0) + quantity),
            );
          }

          const stock = new Map<
            string,
            {
              quantityAfter: number;
              averageCost: number;
              quantityAvailable: number;
              quantityRequested: number;
              quantityMoved: number;
              quantityShort: number;
            }
          >();
          for (const itemId of [...quantities.keys()].sort()) {
            const reference = sale.items.find((item) => item.itemId === itemId);
            const [item] = await tx
              .select({
                id: catalogItems.id,
                tracksStock: catalogItems.tracksStock,
              })
              .from(catalogItems)
              .where(
                and(eq(catalogItems.id, itemId), eq(catalogItems.tenantId, tenantId)),
              )
              .for('update');
            if (!item) {
              throw new SyncRejection(
                `O item ${reference?.code || itemId} não foi encontrado.`,
              );
            }
            if (!item.tracksStock) continue;

            await tx
              .insert(stockBalances)
              .values({
                tenantId,
                itemId,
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
                  eq(stockBalances.itemId, itemId),
                ),
              )
              .for('update');
            if (!balance) {
              throw new SyncRejection('Não foi possível ler o saldo do item.');
            }

            const quantityAvailable = round4(Number(balance.quantity));
            const quantityRequested = quantities.get(itemId) ?? 0;
            const quantityMoved = round4(
              Math.min(quantityAvailable, quantityRequested),
            );
            const quantityShort = round4(quantityRequested - quantityMoved);
            stock.set(itemId, {
              quantityAfter: round4(quantityAvailable - quantityMoved),
              averageCost: round4(Number(balance.averageCost)),
              quantityAvailable,
              quantityRequested,
              quantityMoved,
              quantityShort,
            });
          }

          const savedItems = await tx
            .insert(nfceDocumentItems)
            .values(
              sale.items.map((item) => ({
                tenantId,
                documentId: document.id,
                lineNumber: item.lineNumber,
                itemId: item.itemId,
                code: item.code,
                description: item.description,
                quantity: round4(item.quantity).toFixed(4),
                unitPrice: item.unitPrice,
                totalAmount: item.totalAmount,
              })),
            )
            .returning({
              id: nfceDocumentItems.id,
              itemId: nfceDocumentItems.itemId,
              quantity: nfceDocumentItems.quantity,
            });

          await tx.insert(nfceDocumentPayments).values(
            sale.payments.map((payment) => ({
              tenantId,
              documentId: document.id,
              paymentMethodId: payment.paymentMethodId ?? null,
              meansCode: payment.meansCode,
              amount: payment.amount,
            })),
          );

          await createNfceReceivables(tx, {
            tenantId,
            occurredOn: sale.occurredOn,
            series: device.series,
            number: sale.number,
            payments: sale.payments,
          });

          for (const [itemId, balance] of stock) {
            await tx
              .update(stockBalances)
              .set({
                quantity: balance.quantityAfter.toFixed(4),
                averageCost:
                  balance.quantityAfter === 0 ? '0.0000' : balance.averageCost.toFixed(4),
              })
              .where(
                and(
                  eq(stockBalances.tenantId, tenantId),
                  eq(stockBalances.itemId, itemId),
                ),
              );
          }

          const remainingToMove = new Map(
            [...stock.entries()].map(([itemId, balance]) => [
              itemId,
              balance.quantityMoved,
            ]),
          );
          const movements = savedItems.flatMap((item) => {
            const balance = stock.get(item.itemId);
            if (!balance) return [];
            const remaining = remainingToMove.get(item.itemId) ?? 0;
            if (remaining <= 0) return [];
            const lineQuantity = round4(Number(item.quantity));
            const moved = round4(Math.min(lineQuantity, remaining));
            if (moved <= 0) return [];
            remainingToMove.set(item.itemId, round4(remaining - moved));
            return [
              {
                tenantId,
                itemId: item.itemId,
                source: 'nfce' as const,
                nfceDocumentId: document.id,
                nfceDocumentItemId: item.id,
                direction: 'out' as const,
                quantity: moved.toFixed(4),
                unitCost: balance.averageCost.toFixed(4),
                occurredOn: sale.occurredOn,
              },
            ];
          });
          if (movements.length > 0) {
            await tx.insert(stockMovements).values(movements);
          }

          const divergences = [...stock.entries()]
            .filter(([, balance]) => balance.quantityShort > 0)
            .map(([itemId, balance]) => ({
              itemId,
              quantityRequested: balance.quantityRequested.toFixed(4),
              quantityAvailable: balance.quantityAvailable.toFixed(4),
              quantityShort: balance.quantityShort.toFixed(4),
            }));
          if (divergences.length > 0) {
            await tx.insert(nfceStockDivergences).values(
              divergences.map((divergence) => ({
                tenantId,
                documentId: document.id,
                itemId: divergence.itemId,
                quantityRequested: divergence.quantityRequested,
                quantityAvailable: divergence.quantityAvailable,
                quantityShort: divergence.quantityShort,
              })),
            );
          }

          await tx
            .update(nfceNumberRanges)
            .set({ nextNumber: sale.number + 1 })
            .where(
              and(
                eq(nfceNumberRanges.id, range.id),
                eq(nfceNumberRanges.tenantId, tenantId),
              ),
            );

          return {
            status: 'accepted' as const,
            documentId: document.id,
            divergences: divergences.length > 0 ? divergences : undefined,
          };
        });

        sales.push({
          localSaleId: sale.localSaleId,
          status: result.status,
          documentId: result.documentId,
          ...(result.status === 'accepted' && result.divergences
            ? { divergences: result.divergences }
            : {}),
        });
      } catch (error) {
        if (error instanceof SyncRejection) {
          sales.push({
            localSaleId: sale.localSaleId,
            status: 'rejected',
            reason: error.message,
          });
          continue;
        }

        const reason = databaseRejectionReason(error);
        if (reason) {
          sales.push({
            localSaleId: sale.localSaleId,
            status: 'rejected',
            reason,
          });
          continue;
        }
        throw error;
      }
    }

    const cashMovements: CashMovementResult[] = [];
    for (const movement of request.body.cashMovements) {
      try {
        const sessionId = await db.transaction(async (tx) =>
          resolveCashSessionId(tx, tenantId, deviceId, movement.localSessionId),
        );
        const [saved] = await db
          .insert(nfceCashMovements)
          .values({
            tenantId,
            deviceId,
            localMovementId: movement.localMovementId,
            type: movement.type,
            amount: movement.amount,
            occurredAt: new Date(movement.occurredAt),
            sessionId,
            localSessionId: movement.localSessionId ?? null,
            reason: movement.reason ?? null,
            meansCode: movement.meansCode ?? null,
          })
          .onConflictDoNothing({
            target: [
              nfceCashMovements.tenantId,
              nfceCashMovements.deviceId,
              nfceCashMovements.localMovementId,
            ],
          })
          .returning({ id: nfceCashMovements.id });
        cashMovements.push({
          localMovementId: movement.localMovementId,
          status: saved ? 'accepted' : 'duplicate',
        });
      } catch (error) {
        const reason =
          findPgError(error, '22008') || findPgError(error, '22001')
            ? 'Os dados do movimento de caixa são inválidos.'
            : null;
        if (!reason) throw error;
        cashMovements.push({
          localMovementId: movement.localMovementId,
          status: 'rejected',
          reason,
        });
      }
    }

    const nonFiscalDocuments = await ingestNonFiscalDocuments(
      db,
      tenantId,
      deviceId,
      request.body.nonFiscalDocuments,
    );
    const documentPrints = await ingestDocumentPrints(
      db,
      tenantId,
      deviceId,
      request.body.documentPrints,
    );

    return { sales, cashMovements, sessions, nonFiscalDocuments, documentPrints };
  });
};
