import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { PosDatabase } from '../db/client.js';
import { certificateVault } from '../db/schema.js';
import { importCertificate } from '../vault.js';

const certificateInputSchema = z.object({
  certificatePem: z.string().min(1),
  privateKeyPem: z.string().min(1),
  taxId: z.string().min(1),
  validUntil: z.string().datetime({ offset: true }),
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
