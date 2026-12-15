import { and, asc, gte, lte } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import {
  CashSessionError,
  closeCashSession,
  currentCashSession,
  listSessionDocuments,
  openCashSession,
  reconcileCashSession,
  recordSessionMovement,
  reprintDocument,
} from '../cash/session.js';
import type { PosDatabase } from '../db/client.js';
import { cashMovements } from '../db/schema.js';

const issuerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  taxId: z.string().trim().min(1).max(20),
  ie: z.string().trim().max(20).optional().default(''),
  addressLine: z.string().trim().max(200).optional().default(''),
});

const openBodySchema = z.object({
  openingAmountCents: z.number().int().nonnegative(),
  operatorName: z.string().trim().max(120).optional(),
  issuer: issuerSchema,
});

const movementBodySchema = z.object({
  amountCents: z.number().int().positive(),
  reason: z.string().trim().min(1).max(255),
});

const reconcileBodySchema = z.object({
  countedAmountCents: z.number().int().nonnegative(),
});

const movementsQuerySchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
});

function normalizeRangeBound(value: string, endOfDay: boolean): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return endOfDay ? `${value}T23:59:59.999Z` : `${value}T00:00:00.000Z`;
  }
  return value;
}

function sendSessionError(reply: { code: (status: number) => { send: (body: unknown) => unknown } }, error: unknown) {
  if (error instanceof CashSessionError) {
    const status = error.code === 'document_not_found' ? 404 : 409;
    return reply.code(status).send({ error: error.code, message: error.message });
  }
  throw error;
}

export function registerCashRoutes(server: FastifyInstance, db: PosDatabase): void {
  server.post('/cash/sessions/open', async (request, reply) => {
    const parsed = openBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'invalid_request',
        issues: parsed.error.issues,
      });
    }
    try {
      const opened = openCashSession(db, parsed.data);
      return reply.code(201).send({
        localSessionId: opened.session.localSessionId,
        number: opened.session.number,
        status: opened.session.status,
        openingAmount: opened.session.openingAmount,
        openedAt: opened.session.openedAt,
        receipt: opened.receipt,
      });
    } catch (error) {
      return sendSessionError(reply, error);
    }
  });

  server.get('/cash/session', async (_request, reply) => {
    const current = currentCashSession(db);
    if (!current) {
      return reply.send({ session: null });
    }
    return reply.send({
      session: {
        localSessionId: current.session.localSessionId,
        number: current.session.number,
        status: current.session.status,
        operatorName: current.session.operatorName,
        openingAmount: current.session.openingAmount,
        openedAt: current.session.openedAt,
        closedAt: current.session.closedAt,
        countedAmount: current.session.countedAmount,
        differenceAmount: current.session.differenceAmount,
        reconciledAt: current.session.reconciledAt,
        deviceCode: current.session.deviceCode,
        summary: current.summary,
      },
    });
  });

  server.post('/cash/sessions/reconcile', async (request, reply) => {
    const parsed = reconcileBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'invalid_request',
        issues: parsed.error.issues,
      });
    }
    try {
      const result = reconcileCashSession(db, parsed.data.countedAmountCents);
      return reply.send({
        countedAmount: result.session.countedAmount,
        differenceAmount: result.session.differenceAmount,
        summary: result.summary,
        receipt: result.receipt,
      });
    } catch (error) {
      return sendSessionError(reply, error);
    }
  });

  server.post('/cash/sessions/close', async (_request, reply) => {
    try {
      const result = closeCashSession(db);
      return reply.send({
        localSessionId: result.session.localSessionId,
        number: result.session.number,
        status: result.session.status,
        closedAt: result.session.closedAt,
        summary: result.summary,
        receipt: result.receipt,
      });
    } catch (error) {
      return sendSessionError(reply, error);
    }
  });

  server.get('/cash/documents', async (_request, reply) => {
    return reply.send(listSessionDocuments(db));
  });

  server.post<{ Params: { localDocumentId: string } }>(
    '/cash/documents/:localDocumentId/reprint',
    async (request, reply) => {
      try {
        return reply.send(reprintDocument(db, request.params.localDocumentId));
      } catch (error) {
        return sendSessionError(reply, error);
      }
    },
  );

  server.post('/cash/supply', async (request, reply) => {
    const parsed = movementBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'invalid_request',
        issues: parsed.error.issues,
      });
    }
    try {
      return reply
        .code(201)
        .send(
          recordSessionMovement(
            db,
            'supply',
            parsed.data.amountCents,
            parsed.data.reason,
          ),
        );
    } catch (error) {
      return sendSessionError(reply, error);
    }
  });

  server.post('/cash/withdraw', async (request, reply) => {
    const parsed = movementBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'invalid_request',
        issues: parsed.error.issues,
      });
    }
    try {
      return reply
        .code(201)
        .send(
          recordSessionMovement(
            db,
            'withdraw',
            parsed.data.amountCents,
            parsed.data.reason,
          ),
        );
    } catch (error) {
      return sendSessionError(reply, error);
    }
  });

  server.get('/cash/movements', async (request, reply) => {
    const parsed = movementsQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'invalid_request',
        issues: parsed.error.issues,
      });
    }

    const from = normalizeRangeBound(parsed.data.from, false);
    const to = normalizeRangeBound(parsed.data.to, true);

    const rows = db
      .select()
      .from(cashMovements)
      .where(
        and(gte(cashMovements.occurredAt, from), lte(cashMovements.occurredAt, to)),
      )
      .orderBy(asc(cashMovements.occurredAt))
      .all();

    return reply.send(rows);
  });
}
