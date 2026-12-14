import { formatCnpj, onlyDigits } from '@erp-360/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { loadDeviceConfig } from '../cloud.js';
import { CloudConfigError, readEmitterTaxId } from '../connect.js';
import type { PosDatabase } from '../db/client.js';
import { certificateVault, deviceConfig } from '../db/schema.js';
import { decodePfxBase64, openPfx, PfxError } from '../pfx.js';
import { importCertificate } from '../vault.js';

const certificateInputSchema = z.object({
  certificatePem: z.string().min(1),
  privateKeyPem: z.string().min(1),
  taxId: z.string().min(1),
  validUntil: z.string().datetime({ offset: true }),
});

const pfxInputSchema = z.object({
  pfxBase64: z.string().min(1),
  password: z.string().min(1).max(128),
});

export function registerVaultRoutes(
  server: FastifyInstance,
  db: PosDatabase,
  secret: Buffer,
): void {
  server.post('/vault/import', async (request, reply) => {
    const parsed = certificateInputSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({
        error: 'invalid_request',
        issues: parsed.error.issues,
      });
    }

    importCertificate(db, {
      ...parsed.data,
      secret,
    });

    return reply.code(204).send();
  });

  server.post('/vault/import-pfx', async (request, reply) => {
    const parsed = pfxInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        message: 'Selecione o arquivo .pfx ou .p12 e informe a senha.',
      });
    }

    let config;
    try {
      config = loadDeviceConfig(db);
    } catch {
      return reply.code(409).send({
        message: 'Entre com usuário e senha antes de importar o certificado.',
      });
    }

    let emitterTaxId = config.emitterTaxId ? onlyDigits(config.emitterTaxId) : '';
    try {
      emitterTaxId = await readEmitterTaxId(
        config.cloudBaseUrl,
        config.accessToken,
      );
      db.update(deviceConfig)
        .set({ emitterTaxId })
        .where(eq(deviceConfig.id, 'default'))
        .run();
    } catch (error) {
      if (error instanceof CloudConfigError && error.status === 401) {
        return reply.code(401).send({ message: error.message });
      }
      if (!emitterTaxId) {
        const message =
          error instanceof CloudConfigError
            ? error.message
            : 'Não foi possível consultar o emitente.';
        return reply.code(400).send({ message });
      }
    }

    try {
      const opened = openPfx(
        decodePfxBase64(parsed.data.pfxBase64),
        parsed.data.password,
      );
      const now = new Date();
      if (now < opened.validFrom) {
        return reply.code(400).send({
          message: 'O certificado ainda não está válido.',
        });
      }
      if (now > opened.validUntil) {
        return reply.code(400).send({ message: 'O certificado está vencido.' });
      }
      if (onlyDigits(opened.taxId) !== emitterTaxId) {
        return reply.code(409).send({
          message: `O CNPJ do certificado (${formatCnpj(opened.taxId)}) não é o do emitente (${formatCnpj(emitterTaxId)}).`,
        });
      }

      importCertificate(db, {
        certificatePem: opened.certificatePem,
        privateKeyPem: opened.privateKeyPem,
        taxId: onlyDigits(opened.taxId),
        validUntil: opened.validUntil.toISOString(),
        secret,
      });

      return reply.send({
        taxId: onlyDigits(opened.taxId),
        validUntil: opened.validUntil.toISOString(),
        subjectName: opened.subjectName,
      });
    } catch (error) {
      if (error instanceof PfxError) {
        return reply.code(400).send({ message: error.message });
      }
      throw error;
    }
  });

  server.get('/vault/status', async (_request, reply) => {
    const certificate = db
      .select({
        taxId: certificateVault.taxId,
        validUntil: certificateVault.validUntil,
      })
      .from(certificateVault)
      .where(eq(certificateVault.id, 'default'))
      .get();

    if (!certificate) {
      return reply.send({ configured: false });
    }

    return reply.send({
      configured: true,
      ...certificate,
    });
  });
}
