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
  cashSessions,
  documentPrints,
  localSales,
  nonFiscalDocuments,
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
  sessions?: Array<{
    localSessionId: string;
    status: 'accepted' | 'duplicate' | 'rejected';
    reason?: string;
  }>;
  nonFiscalDocuments?: Array<{
    localDocumentId: string;
    status: 'accepted' | 'duplicate' | 'rejected';
    reason?: string;
  }>;
  documentPrints?: Array<{
    localPrintId: string;
    status: 'accepted' | 'duplicate' | 'rejected';
    reason?: string;
  }>;
};

type SyncEntryResult = {
  status: 'accepted' | 'duplicate' | 'rejected';
  reason?: string;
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
    .filter(
      (entry) => entry.kind === 'cash_supply' || entry.kind === 'cash_withdraw',
    )
    .map((entry) => JSON.parse(entry.bodyJson) as unknown);
  const sessions = pending
    .filter((entry) => entry.kind === 'cash_session')
    .map((entry) => JSON.parse(entry.bodyJson) as unknown);
  const nonFiscalDocumentsPayload = pending
    .filter((entry) => entry.kind === 'non_fiscal_document')
    .map((entry) => JSON.parse(entry.bodyJson) as unknown);
  const documentPrintsPayload = pending
    .filter((entry) => entry.kind === 'document_print')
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
            sessions,
            nonFiscalDocuments: nonFiscalDocumentsPayload,
            documentPrints: documentPrintsPayload,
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
  const sessionResults = new Map(
    (result.sessions ?? []).map((entry) => [entry.localSessionId, entry]),
  );
  const documentResults = new Map(
    (result.nonFiscalDocuments ?? []).map((entry) => [entry.localDocumentId, entry]),
  );
  const printResults = new Map(
    (result.documentPrints ?? []).map((entry) => [entry.localPrintId, entry]),
  );

  function resultFor(kind: string, localId: string): SyncEntryResult | undefined {
    switch (kind) {
      case 'sale':
        return saleResults.get(localId);
      case 'cash_supply':
      case 'cash_withdraw':
        return movementResults.get(localId);
      case 'cash_session':
        return sessionResults.get(localId);
      case 'non_fiscal_document':
        return documentResults.get(localId);
      case 'document_print':
        return printResults.get(localId);
      default:
        return undefined;
    }
  }
  const now = new Date().toISOString();
  let synced = 0;
  let errors = 0;
  const reasons: string[] = [];

  db.transaction((tx) => {
    for (const entry of pending) {
      const syncResult = resultFor(entry.kind, entry.localId);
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
      } else if (
        accepted &&
        (entry.kind === 'cash_supply' || entry.kind === 'cash_withdraw')
      ) {
        tx.update(cashMovements)
          .set({ synced: true })
          .where(eq(cashMovements.localMovementId, entry.localId))
          .run();
      } else if (accepted && entry.kind === 'cash_session') {
        tx.update(cashSessions)
          .set({ synced: true })
          .where(eq(cashSessions.localSessionId, entry.localId))
          .run();
      } else if (accepted && entry.kind === 'non_fiscal_document') {
        tx.update(nonFiscalDocuments)
          .set({ synced: true })
          .where(eq(nonFiscalDocuments.localDocumentId, entry.localId))
          .run();
      } else if (accepted && entry.kind === 'document_print') {
        tx.update(documentPrints)
          .set({ synced: true })
          .where(eq(documentPrints.localPrintId, entry.localId))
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
