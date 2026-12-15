import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';

import type { PosDatabase } from '../db/client.js';
import {
  cashMovements,
  cashSessions,
  deviceConfig,
  documentPrints,
  localSales,
  nonFiscalDocuments,
  outbox,
} from '../db/schema.js';

export class CashSessionError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CashSessionError';
  }
}

export type ReceiptIssuer = {
  name: string;
  taxId: string;
  ie: string;
  addressLine: string;
};

export type ReceiptLine = {
  label: string;
  amountCents: number;
};

export type NonFiscalReceipt = {
  title: string;
  number: number;
  issuedAt: string;
  terminal: string;
  sessionNumber: number;
  operatorName: string;
  authorizedBy: string;
  meansLabel: string;
  reason: string;
  amountCents: number;
  issuer: ReceiptIssuer;
  lines?: ReceiptLine[];
};

export type CashSummary = {
  cashSales: number;
  supplies: number;
  withdraws: number;
  expected: number;
  byMeans: Array<{ meansCode: string; amount: number }>;
};

type SessionRow = typeof cashSessions.$inferSelect;
type CashTx = Parameters<Parameters<PosDatabase['transaction']>[0]>[0];

function asCashTx(db: PosDatabase): CashTx {
  return db as unknown as CashTx;
}

const MEANS_LABEL: Record<string, string> = {
  '01': 'Dinheiro',
  '03': 'Cartão de crédito',
  '04': 'Cartão de débito',
  '17': 'PIX',
  '20': 'PIX',
};

export function meansLabel(code: string): string {
  return MEANS_LABEL[code] ?? `Meio ${code}`;
}

function queueOutbox(
  tx: CashTx,
  kind:
    | 'cash_session'
    | 'cash_supply'
    | 'cash_withdraw'
    | 'non_fiscal_document'
    | 'document_print',
  localId: string,
  body: unknown,
  now: string,
): void {
  const existing = tx
    .select()
    .from(outbox)
    .where(and(eq(outbox.kind, kind), eq(outbox.localId, localId)))
    .get();
  const values = {
    bodyJson: JSON.stringify(body),
    status: 'pending' as const,
    updatedAt: now,
  };
  if (existing) {
    tx.update(outbox).set(values).where(eq(outbox.id, existing.id)).run();
    return;
  }
  tx.insert(outbox)
    .values({
      id: randomUUID(),
      kind,
      localId,
      attempts: 0,
      ...values,
    })
    .run();
}

function readIssuer(raw: string): ReceiptIssuer {
  const parsed = JSON.parse(raw) as ReceiptIssuer;
  return {
    name: parsed.name,
    taxId: parsed.taxId,
    ie: parsed.ie,
    addressLine: parsed.addressLine,
  };
}

export function findOpenCashSession(db: CashTx): SessionRow | undefined {
  return db
    .select()
    .from(cashSessions)
    .where(eq(cashSessions.status, 'open'))
    .get();
}

function requireOpen(db: CashTx): SessionRow {
  const session = findOpenCashSession(db);
  if (!session) {
    throw new CashSessionError(
      'cash_session_required',
      'Abra o caixa antes de continuar.',
    );
  }
  return session;
}

function nextSessionNumber(tx: CashTx): number {
  const last = tx
    .select({ number: cashSessions.number })
    .from(cashSessions)
    .orderBy(desc(cashSessions.number))
    .get();
  return (last?.number ?? 0) + 1;
}

function nextDocumentNumber(tx: CashTx): number {
  const last = tx
    .select({ number: nonFiscalDocuments.number })
    .from(nonFiscalDocuments)
    .orderBy(desc(nonFiscalDocuments.number))
    .get();
  return (last?.number ?? 0) + 1;
}

function movementTotals(tx: CashTx, localSessionId: string) {
  const rows = tx
    .select()
    .from(cashMovements)
    .where(eq(cashMovements.localSessionId, localSessionId))
    .all();
  let supplies = 0;
  let withdraws = 0;
  for (const row of rows) {
    if (row.type === 'supply') supplies += row.amount;
    if (row.type === 'withdraw') withdraws += row.amount;
  }
  return { supplies, withdraws };
}

function paymentsByMeans(tx: CashTx, localSessionId: string) {
  const sales = tx
    .select()
    .from(localSales)
    .where(eq(localSales.localSessionId, localSessionId))
    .all();
  const totals = new Map<string, number>();
  for (const sale of sales) {
    let payload: { payments?: Array<{ meansCode?: string; amount?: number }> };
    try {
      payload = JSON.parse(sale.payloadJson) as typeof payload;
    } catch {
      continue;
    }
    for (const payment of payload.payments ?? []) {
      if (!payment.meansCode || typeof payment.amount !== 'number') continue;
      totals.set(
        payment.meansCode,
        (totals.get(payment.meansCode) ?? 0) + payment.amount,
      );
    }
  }
  return totals;
}

export function summarizeSession(db: CashTx, session: SessionRow): CashSummary {
  const movements = movementTotals(db, session.localSessionId);
  const byMeansMap = paymentsByMeans(db, session.localSessionId);
  const cashSales = byMeansMap.get('01') ?? 0;
  const byMeans = [...byMeansMap.entries()]
    .map(([meansCode, amount]) => ({ meansCode, amount }))
    .sort((left, right) => left.meansCode.localeCompare(right.meansCode));
  return {
    cashSales,
    supplies: movements.supplies,
    withdraws: movements.withdraws,
    expected:
      session.openingAmount + cashSales + movements.supplies - movements.withdraws,
    byMeans,
  };
}

function summaryLines(summary: CashSummary, counted: number | null): ReceiptLine[] {
  const lines: ReceiptLine[] = [
    { label: 'Vendas em dinheiro', amountCents: summary.cashSales },
    { label: 'Suprimentos', amountCents: summary.supplies },
    { label: 'Sangrias', amountCents: summary.withdraws },
    { label: 'Saldo esperado', amountCents: summary.expected },
  ];
  for (const row of summary.byMeans) {
    if (row.meansCode === '01') continue;
    lines.push({
      label: meansLabel(row.meansCode),
      amountCents: row.amount,
    });
  }
  if (counted != null) {
    lines.push({ label: 'Valor contado', amountCents: counted });
    lines.push({
      label: 'Diferença',
      amountCents: counted - summary.expected,
    });
  }
  return lines;
}

function buildReceipt(input: {
  title: string;
  number: number;
  issuedAt: string;
  session: SessionRow;
  meansLabel: string;
  reason: string;
  amountCents: number;
  lines?: ReceiptLine[];
}): NonFiscalReceipt {
  return {
    title: input.title,
    number: input.number,
    issuedAt: input.issuedAt,
    terminal: input.session.deviceCode || 'PDV',
    sessionNumber: input.session.number,
    operatorName: input.session.operatorName,
    authorizedBy: '',
    meansLabel: input.meansLabel,
    reason: input.reason,
    amountCents: input.amountCents,
    issuer: readIssuer(input.session.issuerJson),
    ...(input.lines ? { lines: input.lines } : {}),
  };
}

function printDocument(
  tx: CashTx,
  localDocumentId: string,
  now: string,
): { localPrintId: string; copyNumber: number } {
  const existing = tx
    .select()
    .from(documentPrints)
    .where(eq(documentPrints.localDocumentId, localDocumentId))
    .all();
  const copyNumber =
    existing.reduce((max, row) => Math.max(max, row.copyNumber), 0) + 1;
  const localPrintId = randomUUID();
  tx.insert(documentPrints)
    .values({
      localPrintId,
      localDocumentId,
      printedAt: now,
      copyNumber,
      synced: false,
    })
    .run();
  queueOutbox(
    tx,
    'document_print',
    localPrintId,
    { localPrintId, localDocumentId, printedAt: now, copyNumber },
    now,
  );
  return { localPrintId, copyNumber };
}

function saveDocument(
  tx: CashTx,
  input: {
    localDocumentId: string;
    session: SessionRow;
    kind: 'opening' | 'supply' | 'withdraw' | 'reconciliation' | 'closing';
    sourceLocalId: string;
    issuedAt: string;
    receipt: NonFiscalReceipt;
    now: string;
  },
): void {
  const current = tx
    .select()
    .from(nonFiscalDocuments)
    .where(eq(nonFiscalDocuments.localDocumentId, input.localDocumentId))
    .get();
  const payloadJson = JSON.stringify(input.receipt);
  if (current) {
    tx.update(nonFiscalDocuments)
      .set({ payloadJson, synced: false })
      .where(eq(nonFiscalDocuments.localDocumentId, input.localDocumentId))
      .run();
  } else {
    tx.insert(nonFiscalDocuments)
      .values({
        localDocumentId: input.localDocumentId,
        localSessionId: input.session.localSessionId,
        number: input.receipt.number,
        kind: input.kind,
        sourceLocalId: input.sourceLocalId,
        issuedAt: input.issuedAt,
        payloadJson,
        synced: false,
      })
      .run();
  }
  queueOutbox(
    tx,
    'non_fiscal_document',
    input.localDocumentId,
    {
      localDocumentId: input.localDocumentId,
      localSessionId: input.session.localSessionId,
      number: input.receipt.number,
      kind: input.kind,
      sourceLocalId: input.sourceLocalId,
      issuedAt: input.issuedAt,
      payload: input.receipt,
    },
    input.now,
  );
}

function sessionBody(session: SessionRow) {
  return {
    localSessionId: session.localSessionId,
    number: session.number,
    status: session.status,
    operatorName: session.operatorName,
    openingAmount: session.openingAmount,
    openedAt: session.openedAt,
    closedAt: session.closedAt,
    countedAmount: session.countedAmount,
    differenceAmount: session.differenceAmount,
    reconciledAt: session.reconciledAt,
    issuer: readIssuer(session.issuerJson),
  };
}

function queueSession(tx: CashTx, session: SessionRow, now: string): void {
  queueOutbox(tx, 'cash_session', session.localSessionId, sessionBody(session), now);
}

export function openCashSession(
  db: PosDatabase,
  input: {
    openingAmountCents: number;
    operatorName?: string;
    issuer: ReceiptIssuer;
  },
): { session: SessionRow; receipt: NonFiscalReceipt } {
  return db.transaction((tx) => {
    if (findOpenCashSession(tx)) {
      throw new CashSessionError(
        'cash_session_open',
        'Já existe um caixa aberto neste terminal.',
      );
    }
    const config = tx
      .select()
      .from(deviceConfig)
      .where(eq(deviceConfig.id, 'default'))
      .get();
    const now = new Date().toISOString();
    const localSessionId = randomUUID();
    const number = nextSessionNumber(tx);
    const operatorName =
      input.operatorName?.trim() || config?.operatorEmail || 'Operador';
    const session: SessionRow = {
      localSessionId,
      number,
      status: 'open',
      operatorName,
      openingAmount: input.openingAmountCents,
      openedAt: now,
      closedAt: null,
      countedAmount: null,
      differenceAmount: null,
      reconciledAt: null,
      issuerJson: JSON.stringify(input.issuer),
      deviceCode: config?.deviceCode ?? null,
      synced: false,
    };
    tx.insert(cashSessions).values(session).run();
    queueSession(tx, session, now);
    const localDocumentId = randomUUID();
    const receipt = buildReceipt({
      title: 'ABERTURA DE CAIXA',
      number: nextDocumentNumber(tx),
      issuedAt: now,
      session,
      meansLabel: 'Dinheiro',
      reason: 'Fundo de troco',
      amountCents: input.openingAmountCents,
    });
    saveDocument(tx, {
      localDocumentId,
      session,
      kind: 'opening',
      sourceLocalId: localSessionId,
      issuedAt: now,
      receipt,
      now,
    });
    printDocument(tx, localDocumentId, now);
    return { session, receipt };
  });
}

export function recordSessionMovement(
  db: PosDatabase,
  type: 'supply' | 'withdraw',
  amountCents: number,
  reason: string,
): {
  localMovementId: string;
  type: 'supply' | 'withdraw';
  amount: number;
  amountCents: number;
  occurredAt: string;
  localSessionId: string;
  reason: string;
  meansCode: string;
  receipt: NonFiscalReceipt;
} {
  const trimmed = reason.trim();
  if (!trimmed) {
    throw new CashSessionError(
      'invalid_request',
      'Informe o motivo do movimento.',
    );
  }
  return db.transaction((tx) => {
    const session = requireOpen(tx);
    const now = new Date().toISOString();
    const localMovementId = randomUUID();
    const meansCode = '01';
    tx.insert(cashMovements)
      .values({
        localMovementId,
        type,
        amount: amountCents,
        occurredAt: now,
        localSessionId: session.localSessionId,
        reason: trimmed,
        meansCode,
        synced: false,
      })
      .run();
    const body = {
      localMovementId,
      type,
      amount: amountCents,
      amountCents,
      occurredAt: now,
      localSessionId: session.localSessionId,
      reason: trimmed,
      meansCode,
    };
    queueOutbox(
      tx,
      type === 'supply' ? 'cash_supply' : 'cash_withdraw',
      localMovementId,
      body,
      now,
    );
    const localDocumentId = randomUUID();
    const receipt = buildReceipt({
      title: type === 'supply' ? 'SUPRIMENTO DE CAIXA' : 'SANGRIA DE CAIXA',
      number: nextDocumentNumber(tx),
      issuedAt: now,
      session,
      meansLabel: 'Dinheiro',
      reason: trimmed,
      amountCents,
    });
    saveDocument(tx, {
      localDocumentId,
      session,
      kind: type,
      sourceLocalId: localMovementId,
      issuedAt: now,
      receipt,
      now,
    });
    printDocument(tx, localDocumentId, now);
    return { ...body, receipt };
  });
}

export function currentCashSession(db: PosDatabase): {
  session: SessionRow;
  summary: CashSummary;
} | null {
  const session = findOpenCashSession(asCashTx(db));
  if (!session) return null;
  return { session, summary: summarizeSession(asCashTx(db), session) };
}

export function reconcileCashSession(
  db: PosDatabase,
  countedAmountCents: number,
): { session: SessionRow; summary: CashSummary; receipt: NonFiscalReceipt } {
  return db.transaction((tx) => {
    const session = requireOpen(tx);
    const summary = summarizeSession(tx, session);
    const now = new Date().toISOString();
    const difference = countedAmountCents - summary.expected;
    const next: SessionRow = {
      ...session,
      countedAmount: countedAmountCents,
      differenceAmount: difference,
      reconciledAt: now,
      synced: false,
    };
    tx.update(cashSessions)
      .set({
        countedAmount: countedAmountCents,
        differenceAmount: difference,
        reconciledAt: now,
        synced: false,
      })
      .where(eq(cashSessions.localSessionId, session.localSessionId))
      .run();
    queueSession(tx, next, now);
    const existing = tx
      .select()
      .from(nonFiscalDocuments)
      .where(
        and(
          eq(nonFiscalDocuments.localSessionId, session.localSessionId),
          eq(nonFiscalDocuments.kind, 'reconciliation'),
        ),
      )
      .get();
    const localDocumentId = existing?.localDocumentId ?? randomUUID();
    const number = existing?.number ?? nextDocumentNumber(tx);
    const receipt = buildReceipt({
      title: 'CONFERÊNCIA DE CAIXA',
      number,
      issuedAt: now,
      session: next,
      meansLabel: 'Dinheiro',
      reason: 'Conferência de caixa',
      amountCents: countedAmountCents,
      lines: summaryLines(summary, countedAmountCents),
    });
    saveDocument(tx, {
      localDocumentId,
      session: next,
      kind: 'reconciliation',
      sourceLocalId: session.localSessionId,
      issuedAt: existing?.issuedAt ?? now,
      receipt,
      now,
    });
    printDocument(tx, localDocumentId, now);
    return { session: next, summary, receipt };
  });
}

export function closeCashSession(db: PosDatabase): {
  session: SessionRow;
  summary: CashSummary;
  receipt: NonFiscalReceipt;
} {
  return db.transaction((tx) => {
    const session = requireOpen(tx);
    if (session.reconciledAt == null || session.countedAmount == null) {
      throw new CashSessionError(
        'cash_session_not_reconciled',
        'Confira o caixa antes de fechar.',
      );
    }
    const summary = summarizeSession(tx, session);
    const now = new Date().toISOString();
    const next: SessionRow = {
      ...session,
      status: 'closed',
      closedAt: now,
      synced: false,
    };
    tx.update(cashSessions)
      .set({ status: 'closed', closedAt: now, synced: false })
      .where(eq(cashSessions.localSessionId, session.localSessionId))
      .run();
    queueSession(tx, next, now);
    const localDocumentId = randomUUID();
    const receipt = buildReceipt({
      title: 'FECHAMENTO DE CAIXA',
      number: nextDocumentNumber(tx),
      issuedAt: now,
      session: next,
      meansLabel: 'Dinheiro',
      reason: 'Fechamento de caixa',
      amountCents: session.countedAmount,
      lines: summaryLines(summary, session.countedAmount),
    });
    saveDocument(tx, {
      localDocumentId,
      session: next,
      kind: 'closing',
      sourceLocalId: session.localSessionId,
      issuedAt: now,
      receipt,
      now,
    });
    printDocument(tx, localDocumentId, now);
    return { session: next, summary, receipt };
  });
}

export function listSessionDocuments(db: PosDatabase) {
  const open = findOpenCashSession(asCashTx(db));
  const session =
    open ??
    db.select().from(cashSessions).orderBy(desc(cashSessions.openedAt)).get();
  if (!session) return [];
  return db
    .select()
    .from(nonFiscalDocuments)
    .where(eq(nonFiscalDocuments.localSessionId, session.localSessionId))
    .orderBy(desc(nonFiscalDocuments.number))
    .all()
    .map((row) => ({
      localDocumentId: row.localDocumentId,
      number: row.number,
      kind: row.kind,
      issuedAt: row.issuedAt,
      receipt: JSON.parse(row.payloadJson) as NonFiscalReceipt,
    }));
}

export function reprintDocument(
  db: PosDatabase,
  localDocumentId: string,
): { receipt: NonFiscalReceipt; copyNumber: number } {
  return db.transaction((tx) => {
    const document = tx
      .select()
      .from(nonFiscalDocuments)
      .where(eq(nonFiscalDocuments.localDocumentId, localDocumentId))
      .get();
    if (!document) {
      throw new CashSessionError(
        'document_not_found',
        'Comprovante não encontrado.',
      );
    }
    const now = new Date().toISOString();
    const printed = printDocument(tx, localDocumentId, now);
    return {
      receipt: JSON.parse(document.payloadJson) as NonFiscalReceipt,
      copyNumber: printed.copyNumber,
    };
  });
}
