import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import { eq } from 'drizzle-orm';

import type { PosDatabase } from './db/client.js';
import { certificateVault } from './db/schema.js';

const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function deriveKey(secret: Buffer): Buffer {
  if (secret.length < 32) {
    throw new Error('POS_VAULT_SECRET must contain at least 32 bytes');
  }

  return createHash('sha256').update(secret).digest();
}

export function sealPem(plain: string, secret: Buffer): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(secret), iv);
  const ciphertext = Buffer.concat([
    cipher.update(plain, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([iv, ciphertext, authTag]).toString('base64');
}

export function openPem(sealed: string, secret: Buffer): string {
  const payload = Buffer.from(sealed, 'base64');

  if (payload.length <= IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Invalid sealed PEM payload');
  }

  const iv = payload.subarray(0, IV_LENGTH);
  const authTag = payload.subarray(payload.length - AUTH_TAG_LENGTH);
  const ciphertext = payload.subarray(
    IV_LENGTH,
    payload.length - AUTH_TAG_LENGTH,
  );
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(secret), iv);
  decipher.setAuthTag(authTag);

  return Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString('utf8');
}

export interface CertificateInput {
  certificatePem: string;
  privateKeyPem: string;
  taxId: string;
  validUntil: string;
  secret: Buffer;
}

export function importCertificate(
  db: PosDatabase,
  input: CertificateInput,
): void {
  const values = {
    id: 'default',
    certificatePemEnc: sealPem(input.certificatePem, input.secret),
    privateKeyPemEnc: sealPem(input.privateKeyPem, input.secret),
    taxId: input.taxId,
    validUntil: input.validUntil,
    updatedAt: new Date().toISOString(),
  };

  db.insert(certificateVault)
    .values(values)
    .onConflictDoUpdate({
      target: certificateVault.id,
      set: values,
    })
    .run();
}

export function loadSigningMaterial(db: PosDatabase, secret: Buffer): {
  certificatePem: string;
  privateKeyPem: string;
  taxId: string;
} {
  const stored = db
    .select()
    .from(certificateVault)
    .where(eq(certificateVault.id, 'default'))
    .get();

  if (!stored) {
    throw new Error('Certificate vault is not configured');
  }

  return {
    certificatePem: openPem(stored.certificatePemEnc, secret),
    privateKeyPem: openPem(stored.privateKeyPemEnc, secret),
    taxId: stored.taxId,
  };
}
