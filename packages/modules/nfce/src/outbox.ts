import { finalizeNfceSaleTotals, type NfceSaleDraft } from './sale.ts';

export function toNfceSyncSalePayload(input: {
  draft: NfceSaleDraft;
  signedXml: string;
  totals: ReturnType<typeof finalizeNfceSaleTotals>;
}) {
  const { draft } = input;
  return {
    localSaleId: draft.localSaleId,
    series: draft.series,
    number: draft.number,
    occurredOn: draft.occurredOn,
    signedXml: input.signedXml,
    discountAmount: input.totals.discountAmount,
    ...(draft.localSessionId ? { localSessionId: draft.localSessionId } : {}),
    items: draft.items.map((item) => ({
      lineNumber: item.lineNumber,
      itemId: item.itemId,
      code: item.code,
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      totalAmount: item.totalAmount,
    })),
    payments: draft.payments.map((payment) => ({
      ...(payment.paymentMethodId ? { paymentMethodId: payment.paymentMethodId } : {}),
      meansCode: payment.meansCode,
      amount: payment.amount,
      ...(payment.generateReceivable
        ? {
            generateReceivable: true,
            dueDays: payment.dueDays ?? 0,
          }
        : {}),
    })),
  };
}
