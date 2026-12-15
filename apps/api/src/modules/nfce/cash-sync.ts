import {
  nfceCashMovements,
  nfceCashSessions,
  nfceDocumentPrints,
  nfceDocuments,
  nfceNonFiscalDocuments,
} from '@erp-360/mod-nfce';
import { and, eq, isNull } from 'drizzle-orm';

import type { db } from '../../db/index.ts';
import { uniqueConflictMessage, uniqueViolation } from '../../lib/postgres-errors.ts';

type Database = typeof db;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

type SyncStatus = 'accepted' | 'duplicate' | 'rejected';

export type CashSessionSyncInput = {
  localSessionId: string;
  number: number;
  status: 'open' | 'closed';
  operatorName: string;
  openingAmount: number;
  openedAt: string;
  closedAt?: string | null;
  countedAmount?: number | null;
  differenceAmount?: number | null;
  reconciledAt?: string | null;
  issuer: {
    name: string;
    taxId: string;
    ie: string;
    addressLine: string;
  };
};

export type NonFiscalSyncInput = {
  localDocumentId: string;
  localSessionId: string;
  number: number;
  kind: 'opening' | 'supply' | 'withdraw' | 'reconciliation' | 'closing';
  sourceLocalId?: string | null;
  issuedAt: string;
  payload: unknown;
};

export type DocumentPrintSyncInput = {
  localPrintId: string;
  localDocumentId: string;
  printedAt: string;
  copyNumber: number;
};

function sameInstant(stored: Date | null, incoming: string | null | undefined): boolean {
  if (!stored && !incoming) return true;
  if (!stored || !incoming) return false;
  return stored.toISOString() === new Date(incoming).toISOString();
}

async function linkSession(
  tx: Tx,
  tenantId: string,
  deviceId: string,
  localSessionId: string,
  sessionId: string,
): Promise<void> {
  await tx
    .update(nfceCashMovements)
    .set({ sessionId })
    .where(
      and(
        eq(nfceCashMovements.tenantId, tenantId),
        eq(nfceCashMovements.deviceId, deviceId),
        eq(nfceCashMovements.localSessionId, localSessionId),
        isNull(nfceCashMovements.sessionId),
      ),
    );
  await tx
    .update(nfceDocuments)
    .set({ sessionId })
    .where(
      and(
        eq(nfceDocuments.tenantId, tenantId),
        eq(nfceDocuments.deviceId, deviceId),
        eq(nfceDocuments.localSessionId, localSessionId),
        isNull(nfceDocuments.sessionId),
      ),
    );
  await tx
    .update(nfceNonFiscalDocuments)
    .set({ sessionId })
    .where(
      and(
        eq(nfceNonFiscalDocuments.tenantId, tenantId),
        eq(nfceNonFiscalDocuments.deviceId, deviceId),
        eq(nfceNonFiscalDocuments.localSessionId, localSessionId),
        isNull(nfceNonFiscalDocuments.sessionId),
      ),
    );
}

export async function resolveCashSessionId(
  tx: Tx,
  tenantId: string,
  deviceId: string,
  localSessionId: string | undefined,
): Promise<string | null> {
  if (!localSessionId) return null;
  const [session] = await tx
    .select({ id: nfceCashSessions.id })
    .from(nfceCashSessions)
    .where(
      and(
        eq(nfceCashSessions.tenantId, tenantId),
        eq(nfceCashSessions.deviceId, deviceId),
        eq(nfceCashSessions.localSessionId, localSessionId),
      ),
    )
    .limit(1);
  return session?.id ?? null;
}

export async function ingestCashSessions(
  database: Database,
  tenantId: string,
  deviceId: string,
  sessions: CashSessionSyncInput[],
): Promise<Array<{ localSessionId: string; status: SyncStatus; reason?: string }>> {
  const results: Array<{
    localSessionId: string;
    status: SyncStatus;
    reason?: string;
  }> = [];
  for (const session of sessions) {
    try {
      const status = await database.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(nfceCashSessions)
          .where(
            and(
              eq(nfceCashSessions.tenantId, tenantId),
              eq(nfceCashSessions.deviceId, deviceId),
              eq(nfceCashSessions.localSessionId, session.localSessionId),
            ),
          )
          .limit(1);

        if (!existing) {
          const [created] = await tx
            .insert(nfceCashSessions)
            .values({
              tenantId,
              deviceId,
              localSessionId: session.localSessionId,
              number: session.number,
              status: session.status,
              operatorName: session.operatorName,
              openingAmount: session.openingAmount,
              openedAt: new Date(session.openedAt),
              closedAt: session.closedAt ? new Date(session.closedAt) : null,
              countedAmount: session.countedAmount ?? null,
              differenceAmount: session.differenceAmount ?? null,
              reconciledAt: session.reconciledAt ? new Date(session.reconciledAt) : null,
              issuerJson: JSON.stringify(session.issuer),
            })
            .returning({ id: nfceCashSessions.id });
          if (!created) {
            throw new Error('Não foi possível gravar a sessão de caixa.');
          }
          await linkSession(
            tx,
            tenantId,
            deviceId,
            session.localSessionId,
            created.id,
          );
          return 'accepted' as const;
        }

        const unchanged =
          existing.status === session.status &&
          existing.countedAmount === (session.countedAmount ?? null) &&
          existing.differenceAmount === (session.differenceAmount ?? null) &&
          sameInstant(existing.closedAt, session.closedAt) &&
          sameInstant(existing.reconciledAt, session.reconciledAt);
        if (!unchanged) {
          await tx
            .update(nfceCashSessions)
            .set({
              status: session.status,
              closedAt: session.closedAt ? new Date(session.closedAt) : null,
              countedAmount: session.countedAmount ?? null,
              differenceAmount: session.differenceAmount ?? null,
              reconciledAt: session.reconciledAt
                ? new Date(session.reconciledAt)
                : null,
            })
            .where(eq(nfceCashSessions.id, existing.id));
        }
        await linkSession(tx, tenantId, deviceId, session.localSessionId, existing.id);
        return unchanged ? ('duplicate' as const) : ('accepted' as const);
      });
      results.push({ localSessionId: session.localSessionId, status });
    } catch (error) {
      const reason = uniqueConflictMessage(
        error,
        {
          nfce_cash_sessions_one_open_idx: 'Já existe uma sessão aberta neste caixa.',
          nfce_cash_sessions_tenant_device_number_unique:
            'O número da sessão de caixa já foi utilizado.',
        },
        uniqueViolation(error) ? 'A sessão de caixa contém dados duplicados.' : '',
      );
      if (!reason) throw error;
      results.push({
        localSessionId: session.localSessionId,
        status: 'rejected',
        reason,
      });
    }
  }
  return results;
}

export async function ingestNonFiscalDocuments(
  database: Database,
  tenantId: string,
  deviceId: string,
  documents: NonFiscalSyncInput[],
): Promise<Array<{ localDocumentId: string; status: SyncStatus; reason?: string }>> {
  const results: Array<{
    localDocumentId: string;
    status: SyncStatus;
    reason?: string;
  }> = [];
  for (const document of documents) {
    try {
      const payloadJson = JSON.stringify(document.payload);
      const status = await database.transaction(async (tx) => {
        const sessionId = await resolveCashSessionId(
          tx,
          tenantId,
          deviceId,
          document.localSessionId,
        );
        const [existing] = await tx
          .select({
            id: nfceNonFiscalDocuments.id,
            payloadJson: nfceNonFiscalDocuments.payloadJson,
          })
          .from(nfceNonFiscalDocuments)
          .where(
            and(
              eq(nfceNonFiscalDocuments.tenantId, tenantId),
              eq(nfceNonFiscalDocuments.deviceId, deviceId),
              eq(nfceNonFiscalDocuments.localDocumentId, document.localDocumentId),
            ),
          )
          .limit(1);
        if (!existing) {
          await tx.insert(nfceNonFiscalDocuments).values({
            tenantId,
            deviceId,
            localDocumentId: document.localDocumentId,
            sessionId,
            localSessionId: document.localSessionId,
            number: document.number,
            kind: document.kind,
            sourceLocalId: document.sourceLocalId ?? null,
            issuedAt: new Date(document.issuedAt),
            payloadJson,
          });
          return 'accepted' as const;
        }
        if (existing.payloadJson === payloadJson && existing.id) {
          if (sessionId) {
            await tx
              .update(nfceNonFiscalDocuments)
              .set({ sessionId })
              .where(eq(nfceNonFiscalDocuments.id, existing.id));
          }
          return 'duplicate' as const;
        }
        await tx
          .update(nfceNonFiscalDocuments)
          .set({ payloadJson, ...(sessionId ? { sessionId } : {}) })
          .where(eq(nfceNonFiscalDocuments.id, existing.id));
        return 'accepted' as const;
      });
      results.push({ localDocumentId: document.localDocumentId, status });
    } catch (error) {
      const reason = uniqueViolation(error)
        ? 'O comprovante não fiscal contém dados duplicados.'
        : null;
      if (!reason) throw error;
      results.push({
        localDocumentId: document.localDocumentId,
        status: 'rejected',
        reason,
      });
    }
  }
  return results;
}

export async function ingestDocumentPrints(
  database: Database,
  tenantId: string,
  deviceId: string,
  prints: DocumentPrintSyncInput[],
): Promise<Array<{ localPrintId: string; status: SyncStatus; reason?: string }>> {
  const results: Array<{
    localPrintId: string;
    status: SyncStatus;
    reason?: string;
  }> = [];
  for (const print of prints) {
    try {
      const status = await database.transaction(async (tx) => {
        const [document] = await tx
          .select({ id: nfceNonFiscalDocuments.id })
          .from(nfceNonFiscalDocuments)
          .where(
            and(
              eq(nfceNonFiscalDocuments.tenantId, tenantId),
              eq(nfceNonFiscalDocuments.deviceId, deviceId),
              eq(nfceNonFiscalDocuments.localDocumentId, print.localDocumentId),
            ),
          )
          .limit(1);
        if (!document) {
          return { status: 'rejected' as const, reason: 'Comprovante não encontrado.' };
        }
        const [saved] = await tx
          .insert(nfceDocumentPrints)
          .values({
            tenantId,
            documentId: document.id,
            localPrintId: print.localPrintId,
            printedAt: new Date(print.printedAt),
            copyNumber: print.copyNumber,
          })
          .onConflictDoNothing({
            target: [nfceDocumentPrints.tenantId, nfceDocumentPrints.localPrintId],
          })
          .returning({ id: nfceDocumentPrints.id });
        return { status: saved ? ('accepted' as const) : ('duplicate' as const) };
      });
      results.push({
        localPrintId: print.localPrintId,
        status: status.status,
        ...(status.reason ? { reason: status.reason } : {}),
      });
    } catch (error) {
      const reason = uniqueViolation(error)
        ? 'A reimpressão contém dados duplicados.'
        : null;
      if (!reason) throw error;
      results.push({
        localPrintId: print.localPrintId,
        status: 'rejected',
        reason,
      });
    }
  }
  return results;
}
