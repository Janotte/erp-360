import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildNfceAccessKey, nfceAccessKeyCheckDigit } from '@erp-360/mod-nfce';

describe('chave NFC-e', () => {
  it('monta 43 dígitos base e DV módulo 11', () => {
    const key = buildNfceAccessKey({
      cUf: '41',
      yearMonth: '2612',
      cnpj: '12345678000195',
      series: '1',
      number: 17,
      tpEmis: '1',
      cNf: '12345678',
    });
    assert.equal(key.length, 44);
    assert.match(key, /^[0-9]{44}$/);
    assert.equal(key.slice(20, 22), '65');
    assert.equal(nfceAccessKeyCheckDigit(key.slice(0, 43)), key.slice(43));
  });
});
