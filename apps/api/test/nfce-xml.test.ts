import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildUnsignedNfceXml, type NfceSaleDraft } from '@erp-360/mod-nfce';

const draft: NfceSaleDraft = {
  localSaleId: 'sale-1',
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
  consumerCpf: '12345678901',
  items: [
    {
      lineNumber: 1,
      itemId: 'item-1',
      code: 'ABC',
      description: 'Produto <teste>',
      quantity: 2,
      unitPrice: 1250,
      totalAmount: 2500,
      ncm: '12345678',
      cfop: '5102',
      unit: 'UN',
    },
  ],
  payments: [{ meansCode: '01', amount: 2400 }],
  discountAmount: 100,
  cUf: '41',
  cNf: '12345678',
};

describe('XML NFC-e não assinado', () => {
  it('monta a NFC-e modelo 65 com emitente, itens e totais', () => {
    const accessKey = '41261212345678000195650010000000171123456780';
    const xml = buildUnsignedNfceXml({ draft, accessKey });

    assert.match(xml, new RegExp(`Id="NFe${accessKey}"`));
    assert.match(
      xml,
      new RegExp(
        `<infNFe xmlns="http://www\\.portalfiscal\\.inf\\.br/nfe" Id="NFe${accessKey}" versao="4\\.00">`,
      ),
    );
    assert.match(xml, /<mod>65<\/mod>/);
    assert.match(xml, /<tpNF>1<\/tpNF>/);
    assert.match(xml, /<tpAmb>2<\/tpAmb>/);
    assert.match(xml, /<CNPJ>12345678000195<\/CNPJ>/);
    assert.match(xml, /<CPF>12345678901<\/CPF>/);
    assert.match(xml, /<xNome>Mercado &amp; Companhia<\/xNome>/);
    assert.match(xml, /<det nItem="1">/);
    assert.match(xml, /<xProd>Produto &lt;teste&gt;<\/xProd>/);
    assert.match(xml, /<ICMSSN102>.*<CSOSN>102<\/CSOSN>.*<\/ICMSSN102>/);
    assert.match(xml, /<vProd>25\.00<\/vProd>/);
    assert.match(xml, /<vDesc>1\.00<\/vDesc>/);
    assert.match(xml, /<vNF>24\.00<\/vNF>/);
    assert.match(xml, /<modFrete>9<\/modFrete>/);
    assert.match(xml, /<tPag>01<\/tPag><vPag>24\.00<\/vPag>/);
    assert.match(xml, /EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL/);
    assert.match(xml, /<infNFeSupl>.*<qrCode>.*<\/qrCode>.*<urlChave>.*<\/urlChave>/);
    assert.equal(xml.includes('<Signature'), false);
  });
});
