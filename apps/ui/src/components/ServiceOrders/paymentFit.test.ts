import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { paymentAmountsForTotalChange } from './paymentFit.ts';

describe('ajuste das parcelas quando o total muda', () => {
  it('mantém 620,00 na primeira parcela enquanto o total da ordem não muda', () => {
    assert.equal(paymentAmountsForTotalChange([62_000, 50_000], 100_000, 100_000), null);
  });

  it('não reescreve a parcela no carregamento, antes de haver um total anterior', () => {
    assert.equal(paymentAmountsForTotalChange([62_000, 50_000], null, 100_000), null);
  });

  it('reparte de novo quando o total da ordem diminui e a soma passa do novo total', () => {
    assert.deepEqual(paymentAmountsForTotalChange([50_000, 50_000], 100_000, 80_000), [
      40_000, 40_000,
    ]);
  });

  it('deixa o plano quieto quando a soma continua dentro do novo total', () => {
    assert.equal(paymentAmountsForTotalChange([40_000, 40_000], 100_000, 90_000), null);
  });

  it('acompanha o total quando há uma parcela só', () => {
    assert.deepEqual(paymentAmountsForTotalChange([100_000], 100_000, 90_000), [90_000]);
  });
});
