import { createHash, createSign } from 'node:crypto';

const xmldsig = 'http://www.w3.org/2000/09/xmldsig#';
const c14n = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const rsaSha1 = `${xmldsig}rsa-sha1`;
const sha1 = `${xmldsig}sha1`;
const enveloped = `${xmldsig}enveloped-signature`;

function compactXml(value: string) {
  return value.replace(/>\s+</g, '><').trim();
}

function certificateBody(pem: string) {
  const block = pem.match(
    /-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/,
  );
  if (!block) throw new Error('O certificado A1 da NFC-e é inválido.');
  return block[1].replace(/\s/g, '');
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function signNfceXml(input: {
  unsignedXml: string;
  infNFeId: string;
  privateKeyPem: string;
  certificatePem: string;
}) {
  const infNFe = input.unsignedXml.match(
    new RegExp(
      `<infNFe\\b[^>]*\\bId="${escapeRegExp(input.infNFeId)}"[^>]*>[\\s\\S]*?</infNFe>`,
    ),
  )?.[0];
  if (!infNFe) {
    throw new Error(`O elemento infNFe com Id "${input.infNFeId}" não foi encontrado.`);
  }
  if (!input.unsignedXml.includes('</NFe>')) {
    throw new Error('O XML da NFC-e não contém o fechamento do elemento NFe.');
  }

  const digest = createHash('sha1').update(compactXml(infNFe), 'utf8').digest('base64');
  const signedInfoBody = [
    `<CanonicalizationMethod Algorithm="${c14n}"></CanonicalizationMethod>`,
    `<SignatureMethod Algorithm="${rsaSha1}"></SignatureMethod>`,
    `<Reference URI="#${input.infNFeId}">`,
    '<Transforms>',
    `<Transform Algorithm="${enveloped}"></Transform>`,
    `<Transform Algorithm="${c14n}"></Transform>`,
    '</Transforms>',
    `<DigestMethod Algorithm="${sha1}"></DigestMethod>`,
    `<DigestValue>${digest}</DigestValue>`,
    '</Reference>',
  ].join('');
  const signedInfo = `<SignedInfo xmlns="${xmldsig}">${signedInfoBody}</SignedInfo>`;
  const signatureValue = createSign('RSA-SHA1')
    .update(signedInfo, 'utf8')
    .sign(input.privateKeyPem, 'base64');
  const signature = [
    `<Signature xmlns="${xmldsig}">`,
    `<SignedInfo>${signedInfoBody}</SignedInfo>`,
    `<SignatureValue>${signatureValue}</SignatureValue>`,
    '<KeyInfo><X509Data>',
    `<X509Certificate>${certificateBody(input.certificatePem)}</X509Certificate>`,
    '</X509Data></KeyInfo>',
    '</Signature>',
  ].join('');

  return input.unsignedXml.replace('</NFe>', `${signature}</NFe>`);
}
