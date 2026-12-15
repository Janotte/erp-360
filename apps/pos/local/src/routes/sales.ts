import { randomInt, randomUUID } from 'node:crypto';
import {
  buildNfceAccessKey,
  buildUnsignedNfceXml,
  finalizeNfceSaleTotals,
  renderNfceDanfeHtml,
  signNfceXml,
  toNfceSyncSalePayload,
  type NfceSaleDraft,
} from '@erp-360/mod-nfce';
import { and, asc, eq, lte } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import {
  CashSessionError,
  findOpenCashSession,
} from '../cash/session.js';
import { loadDeviceConfig } from '../cloud.js';
import type { PosDatabase } from '../db/client.js';
import { localSales, numberRanges, outbox } from '../db/schema.js';
import {
  applyLocalStockOut,
  InsufficientLocalStockError,
} from '../sales/applyLocalStock.js';
import { loadSigningMaterial } from '../vault.js';

const itemSchema = z.object({
  lineNumber: z.number().int().positive(),
  itemId: z.string().uuid(),
  code: z.string().min(1),
  description: z.string().min(1),
  quantity: z.number().positive(),
  unitPrice: z.number().int().nonnegative(),
  totalAmount: z.number().int().nonnegative(),
  ncm: z.string().optional(),
  cfop: z.string().optional(),
  unit: z.string().optional(),
});

const paymentSchema = z.object({
  paymentMethodId: z.string().uuid().optional(),
  meansCode: z.string().regex(/^[0-9]{2}$/),
  /** 0 permitido (desconto igual ao total dos itens). */
  amount: z.number().int().nonnegative(),
  generateReceivable: z.boolean().optional(),
  dueDays: z.number().int().min(0).max(365).optional(),
});

const saleBodySchema = z.object({
  localSaleId: z.string().min(1).max(64),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  environment: z.enum(['homologation', 'production']),
  issuer: z.object({
    cnpj: z.string().min(1),
    ie: z.string().min(1),
    name: z.string().min(1),
    fantasyName: z.string().optional(),
    address: z.object({
      street: z.string().min(1),
      number: z.string().min(1),
      neighborhood: z.string().min(1),
      cityCode: z.string().min(1),
      cityName: z.string().min(1),
      state: z.string().length(2),
      postalCode: z.string().min(1),
    }),
  }),
  consumerCpf: z.string().nullable().optional(),
  items: z.array(itemSchema).min(1),
  payments: z.array(paymentSchema).min(1),
  discountAmount: z.number().int().nonnegative(),
  csosn: z.string().optional(),
  cUf: z.string().regex(/^\d{2}$/),
  cNf: z.string().regex(/^\d{8}$/).optional(),
});

class NoNumberRangeError extends Error {}

export function registerSalesRoutes(
  server: FastifyInstance,
  db: PosDatabase,
  vaultSecret: Buffer,
): void {
  server.post('/sales/sign-and-queue', async (request, reply) => {
    const parsed = saleBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'invalid_request',
        issues: parsed.error.issues,
      });
    }

    const config = loadDeviceConfig(db);
    const signing = loadSigningMaterial(db, vaultSecret);
    try {
      const saved = db.transaction((tx) => {
        const openSession = findOpenCashSession(tx);
        const receivesCash = parsed.data.payments.some(
          (payment) => payment.meansCode === '01',
        );
        if (receivesCash && !openSession) {
          throw new CashSessionError(
            'cash_session_required',
            'Abra o caixa antes de receber em dinheiro.',
          );
        }

        applyLocalStockOut(tx, parsed.data.items);

        const range = tx
          .select()
          .from(numberRanges)
          .where(
            and(
              eq(numberRanges.series, config.series),
              lte(numberRanges.nextNumber, numberRanges.endNumber),
            ),
          )
          .orderBy(asc(numberRanges.startNumber))
          .get();
        if (!range) throw new NoNumberRangeError('No local number range available');

        const cNf = parsed.data.cNf ?? String(randomInt(100_000_000)).padStart(8, '0');
        const draft: NfceSaleDraft = {
          ...parsed.data,
          series: String(config.series),
          number: range.nextNumber,
          cNf,
          ...(openSession
            ? { localSessionId: openSession.localSessionId }
            : {}),
        };
        const accessKey = buildNfceAccessKey({
          cUf: draft.cUf,
          yearMonth: draft.occurredOn.slice(2, 7).replace('-', ''),
          cnpj: draft.issuer.cnpj,
          series: draft.series,
          number: draft.number,
          tpEmis: '1',
          cNf,
        });
        const unsignedXml = buildUnsignedNfceXml({ draft, accessKey });
        const signedXml = signNfceXml({
          unsignedXml,
          infNFeId: `NFe${accessKey}`,
          privateKeyPem: signing.privateKeyPem,
          certificatePem: signing.certificatePem,
        });
        const totals = finalizeNfceSaleTotals(draft);
        const payload = toNfceSyncSalePayload({ draft, signedXml, totals });
        const danfeHtml = renderNfceDanfeHtml({ draft, accessKey, totals });
        const now = new Date().toISOString();
        // Persist DANFE locally for reprint; outbox keeps sync-clean payload.
        const localPayload = {
          ...payload,
          accessKey,
          danfeHtml,
        };

        tx.update(numberRanges)
          .set({ nextNumber: range.nextNumber + 1 })
          .where(eq(numberRanges.id, range.id))
          .run();
        tx.insert(localSales)
          .values({
            localSaleId: draft.localSaleId,
            series: config.series,
            number: draft.number,
            status: 'signed_local',
            signedXml,
            payloadJson: JSON.stringify(localPayload),
            localSessionId: openSession?.localSessionId ?? null,
            createdAt: now,
          })
          .run();
        tx.insert(outbox)
          .values({
            id: randomUUID(),
            kind: 'sale',
            localId: draft.localSaleId,
            bodyJson: JSON.stringify(payload),
            status: 'pending',
            attempts: 0,
            updatedAt: now,
          })
          .run();

        return {
          localSaleId: draft.localSaleId,
          series: config.series,
          number: draft.number,
          status: 'signed_local' as const,
          accessKey,
          danfeHtml,
        };
      });
      return reply.code(201).send(saved);
    } catch (error) {
      if (error instanceof NoNumberRangeError) {
        return reply.code(409).send({ error: 'number_range_unavailable' });
      }
      if (error instanceof CashSessionError) {
        return reply.code(409).send({
          error: error.code,
          message: error.message,
        });
      }
      if (error instanceof InsufficientLocalStockError) {
        return reply.code(409).send({
          error: 'insufficient_stock',
          itemId: error.itemId,
          code: error.code,
          message: `Estoque insuficiente para o item ${error.code}.`,
        });
      }
      throw error;
    }
  });

  server.get<{ Params: { localSaleId: string } }>(
    '/sales/:localSaleId/danfe',
    async (request, reply) => {
      const localSaleId = request.params.localSaleId?.trim();
      if (!localSaleId) {
        return reply.code(400).send({ error: 'invalid_request' });
      }

      const sale = db
        .select()
        .from(localSales)
        .where(eq(localSales.localSaleId, localSaleId))
        .get();

      if (!sale) {
        return reply.code(404).send({ error: 'sale_not_found' });
      }

      let stored: { accessKey?: string; danfeHtml?: string };
      try {
        stored = JSON.parse(sale.payloadJson) as {
          accessKey?: string;
          danfeHtml?: string;
        };
      } catch {
        return reply.code(404).send({ error: 'danfe_unavailable' });
      }

      if (typeof stored.danfeHtml !== 'string' || !stored.danfeHtml) {
        return reply.code(404).send({ error: 'danfe_unavailable' });
      }

      return reply.code(200).send({
        localSaleId: sale.localSaleId,
        accessKey: typeof stored.accessKey === 'string' ? stored.accessKey : null,
        danfeHtml: stored.danfeHtml,
      });
    },
  );
}
