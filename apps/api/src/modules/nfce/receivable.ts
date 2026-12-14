import { meansOfPayment, receivables } from '@erp-360/mod-financial';
import { persons } from '@erp-360/mod-persons';
import { normalizePersonName } from '@erp-360/shared';
import { and, eq } from 'drizzle-orm';

import type { db } from '../../db/index.ts';

type Executor = Pick<typeof db, 'select' | 'insert'>;

const CONSUMER_NAME = normalizePersonName('Consumidor final');

export function addCalendarDays(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new Error('Data da venda inválida.');
  }
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

type ReceivablePayment = {
  meansCode: string;
  amount: number;
  generateReceivable?: boolean;
  dueDays?: number;
};

export async function createNfceReceivables(
  tx: Executor,
  input: {
    tenantId: string;
    occurredOn: string;
    series: string;
    number: number;
    payments: ReceivablePayment[];
  },
): Promise<void> {
  const titles = input.payments.filter(
    (payment) => payment.generateReceivable && payment.amount > 0,
  );
  if (titles.length === 0) return;

  const debtorId = await findOrCreateConsumer(tx, input.tenantId);

  for (const [index, payment] of titles.entries()) {
    const dueDays = Math.min(365, Math.max(0, Math.trunc(payment.dueDays ?? 0)));
    const [means] = await tx
      .select({ id: meansOfPayment.id })
      .from(meansOfPayment)
      .where(eq(meansOfPayment.code, payment.meansCode))
      .limit(1);

    const suffix = titles.length > 1 ? `-${index + 1}` : '';
    await tx.insert(receivables).values({
      tenantId: input.tenantId,
      debtorId,
      documentNumber: `NFC-e ${input.series}/${input.number}${suffix}`,
      description: `NFC-e série ${input.series} nº ${input.number}`,
      issueOn: input.occurredOn,
      installmentAmount: payment.amount,
      dueOn: addCalendarDays(input.occurredOn, dueDays),
      status: 'pendente',
      meansOfPaymentId: means?.id ?? null,
    });
  }
}

async function findOrCreateConsumer(tx: Executor, tenantId: string): Promise<string> {
  const [existing] = await tx
    .select({ id: persons.id })
    .from(persons)
    .where(and(eq(persons.tenantId, tenantId), eq(persons.name, CONSUMER_NAME)))
    .limit(1);
  if (existing) return existing.id;

  const [created] = await tx
    .insert(persons)
    .values({
      tenantId,
      type: 'individual',
      name: CONSUMER_NAME,
      isClient: true,
      isActive: true,
      taxpayerType: 9,
    })
    .onConflictDoNothing({ target: [persons.tenantId, persons.name] })
    .returning({ id: persons.id });
  if (created) return created.id;

  const [again] = await tx
    .select({ id: persons.id })
    .from(persons)
    .where(and(eq(persons.tenantId, tenantId), eq(persons.name, CONSUMER_NAME)))
    .limit(1);
  if (!again) {
    throw new Error('Não foi possível identificar o consumidor final.');
  }
  return again.id;
}
