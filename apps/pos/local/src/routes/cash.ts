import { randomUUID } from 'node:crypto';
import { and, asc, gte, lte } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { PosDatabase } from '../db/client.js';
import { cashMovements, outbox } from '../db/schema.js';

const amountBodySchema = z.object({
  amountCents: z.number().int().positive(),
});

const movementsQuerySchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
});

function normalizeRangeBound(value: string, endOfDay: boolean): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return endOfDay
      ? `${value}T23:59:59.999Z`
      : `${value}T00:00:00.000Z`;
  }
  return value;
}

function recordCashMovement(
  db: PosDatabase,
  type: 'supply' | 'withdraw',
  amount: number,
) {
  const localMovementId = randomUUID();
  const occurredAt = new Date().toISOString();
  const kind = type === 'supply' ? 'cash_supply' : 'cash_withdraw';
  const body = {
    localMovementId,
    type,
    amount,
    amountCents: amount,
    occurredAt,
  };

  db.transaction((tx) => {
    tx.insert(cashMovements)
      .values({
        localMovementId,
        type,
        amount,
        occurredAt,
        synced: false,
      })
      .run();
    tx.insert(outbox)
      .values({
        id: randomUUID(),
        kind,
        localId: localMovementId,
        bodyJson: JSON.stringify(body),
        status: 'pending',
        attempts: 0,
        updatedAt: occurredAt,
      })
      .run();
  });

  return body;
}

export function registerCashRoutes(
  server: FastifyInstance,
  db: PosDatabase,
): void {
  server.post('/cash/supply', async (request, reply) => {
    const parsed = amountBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'invalid_request',
        issues: parsed.error.issues,
      });
    }

    return reply
      .code(201)
      .send(recordCashMovement(db, 'supply', parsed.data.amountCents));
  });

  server.post('/cash/withdraw', async (request, reply) => {
    const parsed = amountBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'invalid_request',
        issues: parsed.error.issues,
      });
    }

    return reply
      .code(201)
      .send(recordCashMovement(db, 'withdraw', parsed.data.amountCents));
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
        and(
          gte(cashMovements.occurredAt, from),
          lte(cashMovements.occurredAt, to),
        ),
      )
      .orderBy(asc(cashMovements.occurredAt))
      .all();

    return reply.send(rows);
  });
}
