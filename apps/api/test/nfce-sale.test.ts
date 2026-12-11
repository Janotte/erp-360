import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { finalizeNfceSaleTotals } from '@erp-360/mod-nfce';

describe('totais NFC-e', () => {
  it('soma itens e aplica desconto em centavos no total', () => {
    const result = finalizeNfceSaleTotals({
      items: [
        { quantity: 2, unitPrice: 1000, totalAmount: 2000 },
        { quantity: 1, unitPrice: 500, totalAmount: 500 },
      ],
      discountAmount: 100,
    });
    assert.equal(result.itemsTotal, 2500);
    assert.equal(result.discountAmount, 100);
    assert.equal(result.totalAmount, 2400);
  });

  it('recusa desconto maior que o total dos itens', () => {
    assert.throws(() =>
      finalizeNfceSaleTotals({
        items: [{ quantity: 1, unitPrice: 100, totalAmount: 100 }],
        discountAmount: 200,
      }),
    );
  });
});
