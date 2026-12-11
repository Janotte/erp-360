import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  finalizeNfceSaleTotals,
  renderNfceDanfeHtml,
  toNfceSyncSalePayload,
  type NfceSaleDraft,
} from '@erp-360/mod-nfce';

const accessKey = '41261212345678000195650010000000171123456780';

const draft: NfceSaleDraft = {
  localSaleId: 'sale-danfe-1',
  series: '1',
  number: 17,
  occurredOn: '2026-12-11',
  environment: 'homologation',
  issuer: {
    cnpj: '12345678000195',
    ie: '1234567890',
    name: 'Mercado & Companhia',
    fantasyName: 'Mercado',
    address: {
      street: 'Rua das Flores',
      number: '100',
      neighborhood: 'Centro',
      cityCode: '4106902',
      cityName: 'Curitiba',
      state: 'PR',
      postalCode: '80000000',
    },
  },
  items: [
    {
      lineNumber: 1,
      itemId: '11111111-1111-4111-8111-111111111111',
      code: 'ABC',
      description: 'Café <especial>',
      quantity: 2,
      unitPrice: 1_250,
      totalAmount: 2_500,
      ncm: '12345678',
      cfop: '5102',
      unit: 'UN',
    },
  ],
  payments: [
    {
      paymentMethodId: '22222222-2222-4222-8222-222222222222',
      meansCode: '01',
      amount: 2_400,
    },
  ],
  discountAmount: 100,
  cUf: '41',
  cNf: '12345678',
};

const totals = finalizeNfceSaleTotals(draft);

describe('DANFE NFC-e', () => {
  it('renderiza cupom de 80 mm com emitente, itens, totais e homologação', () => {
    const html = renderNfceDanfeHtml({ draft, accessKey, totals });

    assert.match(html, /@page\s*\{[^}]*size:\s*80mm auto/);
    assert.match(html, /width:\s*80mm/);
    assert.match(html, /font-family:\s*"Courier New", monospace/);
    assert.match(html, /Mercado &amp; Companhia/);
    assert.match(html, /Café &lt;especial&gt;/);
    assert.match(html, /24,00/);
    assert.match(html, new RegExp(accessKey));
    assert.match(html, /EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL/);
    assert.match(html, /Dinheiro/);
  });

  it('mapeia a venda para o formato sales[] do sync', () => {
    const payload = toNfceSyncSalePayload({
      draft,
      signedXml: '<NFe><Signature /></NFe>',
      totals,
    });

    assert.deepEqual(payload, {
      localSaleId: 'sale-danfe-1',
      series: '1',
      number: 17,
      occurredOn: '2026-12-11',
      signedXml: '<NFe><Signature /></NFe>',
      discountAmount: 100,
      items: [
        {
          lineNumber: 1,
          itemId: '11111111-1111-4111-8111-111111111111',
          code: 'ABC',
          description: 'Café <especial>',
          quantity: 2,
          unitPrice: 1_250,
          totalAmount: 2_500,
        },
      ],
      payments: [
        {
          paymentMethodId: '22222222-2222-4222-8222-222222222222',
          meansCode: '01',
          amount: 2_400,
        },
      ],
    });
  });
});
