import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { describe, it } from 'node:test';

import { buildUnsignedNfceXml, signNfceXml, type NfceSaleDraft } from '@erp-360/mod-nfce';
import forge from 'node-forge';

const accessKey = '41261212345678000195650010000000171123456780';

const draft: NfceSaleDraft = {
  localSaleId: 'sale-sign-1',
  series: '1',
  number: 17,
  occurredOn: '2026-12-11',
  environment: 'homologation',
  issuer: {
    cnpj: '12345678000195',
    ie: '1234567890',
    name: 'Mercado Teste',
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
      itemId: 'item-1',
      code: 'ABC',
      description: 'Produto teste',
      quantity: 1,
      unitPrice: 1_000,
      totalAmount: 1_000,
    },
  ],
  payments: [{ meansCode: '01', amount: 1_000 }],
  discountAmount: 0,
  cUf: '41',
  cNf: '12345678',
};

function testCertificate() {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2_048 });
  const privateKeyPem = pair.privateKey.export({
    type: 'pkcs8',
    format: 'pem',
  }).toString();
  const publicKeyPem = pair.publicKey.export({
    type: 'spki',
    format: 'pem',
  }).toString();
  const certificate = forge.pki.createCertificate();
  certificate.publicKey = forge.pki.publicKeyFromPem(publicKeyPem);
  certificate.serialNumber = '01';
  certificate.validity.notBefore = new Date('2026-01-01T00:00:00Z');
  certificate.validity.notAfter = new Date('2030-01-01T00:00:00Z');
  certificate.setSubject([{ name: 'commonName', value: 'NFC-e Teste' }]);
  certificate.setIssuer([{ name: 'commonName', value: 'NFC-e Teste' }]);
  certificate.sign(forge.pki.privateKeyFromPem(privateKeyPem), forge.md.sha256.create());

  return {
    privateKeyPem,
    certificatePem: forge.pki.certificateToPem(certificate),
  };
}

describe('assinatura XML NFC-e', () => {
  it('assina o infNFe com RSA-SHA1 e inclui o certificado A1', () => {
    const unsignedXml = buildUnsignedNfceXml({ draft, accessKey });
    const credentials = testCertificate();

    const signedXml = signNfceXml({
      unsignedXml,
      infNFeId: `NFe${accessKey}`,
      ...credentials,
    });

    assert.match(signedXml, new RegExp(`Id="NFe${accessKey}"`));
    assert.match(signedXml, /<SignatureValue>[^<]+<\/SignatureValue>/);
    assert.match(signedXml, /<X509Certificate>[^<]+<\/X509Certificate>/);
    assert.match(
      signedXml,
      /<SignatureMethod Algorithm="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#rsa-sha1">/,
    );
    assert.match(
      signedXml,
      /<CanonicalizationMethod Algorithm="http:\/\/www\.w3\.org\/TR\/2001\/REC-xml-c14n-20010315">/,
    );
    assert.match(signedXml, /<Signature[\s\S]*<\/Signature><\/NFe>$/);
  });
});
