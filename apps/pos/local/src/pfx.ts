import { isValidCnpj } from '@erp-360/shared';
import forge from 'node-forge';

const cnpjOid = Buffer.from([0x60, 0x4c, 0x01, 0x03, 0x03]);

export type OpenedPfx = {
  certificatePem: string;
  privateKeyPem: string;
  taxId: string;
  validFrom: Date;
  validUntil: Date;
  subjectName: string;
};

export class PfxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PfxError';
  }
}

function cnpjsInText(value: string) {
  return value.match(/\d{14}/g) ?? [];
}

function extractCertificateTaxId(commonName: string | null, der: Buffer) {
  const fromOid: string[] = [];
  let offset = 0;
  while (offset < der.length) {
    const index = der.indexOf(cnpjOid, offset);
    if (index < 0) break;
    const window = der.subarray(index, Math.min(der.length, index + 80)).toString('latin1');
    fromOid.push(...cnpjsInText(window));
    offset = index + cnpjOid.length;
  }

  const candidates = [...fromOid, ...(commonName ? cnpjsInText(commonName) : [])];
  return candidates.find((candidate) => isValidCnpj(candidate)) ?? null;
}

function certificateDer(certificate: forge.pki.Certificate) {
  return Buffer.from(
    forge.asn1.toDer(forge.pki.certificateToAsn1(certificate)).getBytes(),
    'binary',
  );
}

function distinguishedName(attributes: forge.pki.CertificateField[]) {
  return attributes
    .map((attribute) => {
      const name = attribute.shortName || attribute.name || 'DN';
      const value = Array.isArray(attribute.value)
        ? attribute.value.join(' ')
        : attribute.value;
      return `${name}=${value ?? ''}`;
    })
    .join(', ');
}

function openPkcs12(pfx: Buffer, password: string) {
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(pfx.toString('binary')));
    return forge.pkcs12.pkcs12FromAsn1(asn1, password);
  } catch {
    throw new PfxError(
      'Não foi possível abrir o certificado. Confira o arquivo e a senha.',
    );
  }
}

function rsaModulus(key: unknown) {
  if (!key || typeof key !== 'object' || !('n' in key)) return null;
  const modulus = key.n;
  if (!modulus || typeof modulus !== 'object' || !('compareTo' in modulus)) {
    return null;
  }
  return modulus as forge.jsbn.BigInteger;
}

function certificatesOf(pkcs12: forge.pkcs12.Pkcs12Pfx) {
  const bags =
    pkcs12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ??
    [];
  return bags.flatMap((bag) => (bag.cert ? [bag.cert] : []));
}

export function decodePfxBase64(value: string) {
  const base64 = value.replace(/^data:[^;]+;base64,/i, '').replace(/\s/g, '');
  const pfx = Buffer.from(base64, 'base64');
  if (pfx.length === 0 || pfx.length > 1_000_000) {
    throw new PfxError('Arquivo de certificado inválido.');
  }
  return pfx;
}

export function openPfx(pfx: Buffer, password: string): OpenedPfx {
  const pkcs12 = openPkcs12(pfx, password);
  const shroudedOid = forge.pki.oids.pkcs8ShroudedKeyBag;
  const keyBagOid = forge.pki.oids.keyBag;
  const keys = [
    ...(pkcs12.getBags({ bagType: shroudedOid })[shroudedOid] ?? []),
    ...(pkcs12.getBags({ bagType: keyBagOid })[keyBagOid] ?? []),
  ].flatMap((bag) => (bag.key ? [bag.key] : []));
  const privateKey = keys[0];
  if (!privateKey) {
    throw new PfxError('O arquivo não contém a chave privada.');
  }

  let privateKeyPem = '';
  try {
    privateKeyPem = forge.pki.privateKeyToPem(privateKey);
  } catch {
    privateKeyPem = '';
  }
  if (!privateKeyPem) {
    throw new PfxError('O arquivo não contém a chave privada.');
  }

  const modulus = rsaModulus(privateKey);
  const certificates = certificatesOf(pkcs12);
  const leafIndex = modulus
    ? certificates.findIndex((certificate) => {
        const publicModulus = rsaModulus(certificate.publicKey);
        return publicModulus !== null && publicModulus.compareTo(modulus) === 0;
      })
    : 0;
  const leaf = leafIndex >= 0 ? certificates[leafIndex] : certificates[0];
  if (!leaf) {
    throw new PfxError('O arquivo não contém um certificado.');
  }

  const ordered =
    leafIndex > 0
      ? [leaf, ...certificates.filter((_, index) => index !== leafIndex)]
      : certificates;
  const der = certificateDer(leaf);
  const commonName = leaf.subject.getField('CN')?.value;
  const taxId = extractCertificateTaxId(
    typeof commonName === 'string' ? commonName : null,
    der,
  );
  if (!taxId) {
    throw new PfxError('Não foi possível identificar o CNPJ do certificado.');
  }

  return {
    certificatePem: ordered
      .map((certificate) => forge.pki.certificateToPem(certificate))
      .join(''),
    privateKeyPem,
    taxId,
    validFrom: leaf.validity.notBefore,
    validUntil: leaf.validity.notAfter,
    subjectName: distinguishedName(leaf.subject.attributes),
  };
}
