import { asc, eq, or } from 'drizzle-orm';

import {
  cloudFetch,
  cloudJson,
  loadDeviceConfig,
  type CloudFetch,
} from '../cloud.js';
import type { PosDatabase } from '../db/client.js';
import {
  cashMovements,
  localSales,
  outbox,
} from '../db/schema.js';

type SyncResult = {
  sales: Array<{
    localSaleId: string;
    status: 'accepted' | 'duplicate' | 'rejected';
    reason?: string;
  }>;
  cashMovements: Array<{
    localMovementId: string;
    status: 'accepted' | 'duplicate' | 'rejected';
    reason?: string;
  }>;
};

export async function pushOutbox(
  db: PosDatabase,
  fetchImpl: CloudFetch = fetch,
): Promise<{ sent: number; synced: number; errors: number; reasons: string[] }> {
  const config = loadDeviceConfig(db);
  const pending = db
    .select()
    .from(outbox)
    .where(or(eq(outbox.status, 'pending'), eq(outbox.status, 'error')))
    .orderBy(asc(outbox.updatedAt))
    .all();
  if (pending.length === 0) {
    return { sent: 0, synced: 0, errors: 0, reasons: [] };
  }

  const sales = pending
    .filter((entry) => entry.kind === 'sale')
    .map((entry) => JSON.parse(entry.bodyJson) as unknown);
  const movements = pending
    .filter((entry) => entry.kind !== 'sale')
    .map((entry) => JSON.parse(entry.bodyJson) as unknown);

  let result: SyncResult;
  try {
    result = await cloudJson<SyncResult>(
      await cloudFetch(
        db,
        '/nfce/sync',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            deviceId: config.deviceId,
            sales,
            cashMovements: movements,
          }),
        },
        fetchImpl,
      ),
    );
  } catch (error) {
    const now = new Date().toISOString();
    db.transaction((tx) => {
      for (const entry of pending) {
        tx.update(outbox)
          .set({ attempts: entry.attempts + 1, updatedAt: now })
          .where(eq(outbox.id, entry.id))
          .run();
      }
    });
    throw error;
  }

  const saleResults = new Map(
    result.sales.map((entry) => [entry.localSaleId, entry]),
  );
  const movementResults = new Map(
    result.cashMovements.map((entry) => [entry.localMovementId, entry]),
  );
  const now = new Date().toISOString();
  let synced = 0;
  let errors = 0;
  const reasons: string[] = [];

  db.transaction((tx) => {
    for (const entry of pending) {
      const syncResult =
        entry.kind === 'sale'
          ? saleResults.get(entry.localId)
          : movementResults.get(entry.localId);
      const accepted =
        syncResult?.status === 'accepted' || syncResult?.status === 'duplicate';
      const reason =
        syncResult?.reason ??
        (syncResult ? null : 'A nuvem não devolveu o resultado deste registro.');

      tx.update(outbox)
        .set({
          status: accepted ? 'done' : 'error',
          attempts: entry.attempts + 1,
          updatedAt: now,
        })
        .where(eq(outbox.id, entry.id))
        .run();

      if (entry.kind === 'sale') {
        tx.update(localSales)
          .set({
            status: accepted ? 'synced' : 'sync_error',
            syncedAt: accepted ? now : null,
            lastError: accepted ? null : reason,
          })
          .where(eq(localSales.localSaleId, entry.localId))
          .run();
      } else if (accepted) {
        tx.update(cashMovements)
          .set({ synced: true })
          .where(eq(cashMovements.localMovementId, entry.localId))
          .run();
      }

      if (accepted) synced += 1;
      else {
        errors += 1;
        if (reason) reasons.push(reason);
      }
    }
  });

  return {
    sent: pending.length,
    synced,
    errors,
    reasons: [...new Set(reasons)],
  };
}
