import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { PosDatabase } from '../db/client.js';
import { deviceConfig } from '../db/schema.js';

const configInputSchema = z.object({
  cloudBaseUrl: z.string().url(),
  deviceId: z.string().min(1),
  accessToken: z.string().min(1),
  series: z.number().int().positive(),
});

function maskAccessToken(accessToken: string): string {
  if (accessToken.length <= 8) {
    return '****';
  }

  return `${accessToken.slice(0, 4)}…${accessToken.slice(-4)}`;
}

function publicConfig(config: typeof deviceConfig.$inferSelect) {
  return {
    cloudBaseUrl: config.cloudBaseUrl,
    deviceId: config.deviceId,
    accessToken: maskAccessToken(config.accessToken),
    series: config.series,
    updatedAt: config.updatedAt,
  };
}

export function registerConfigRoutes(
  server: FastifyInstance,
  db: PosDatabase,
): void {
  server.put('/config', async (request, reply) => {
    const parsed = configInputSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({
        error: 'invalid_request',
        issues: parsed.error.issues,
      });
    }

    const values = {
      id: 'default',
      tenantHint: null,
      ...parsed.data,
      updatedAt: new Date().toISOString(),
    };

    db.insert(deviceConfig)
      .values(values)
      .onConflictDoUpdate({
        target: deviceConfig.id,
        set: {
          ...parsed.data,
          updatedAt: values.updatedAt,
        },
      })
      .run();

    return reply.send(publicConfig(values));
  });

  server.get('/config', async (_request, reply) => {
    const config = db
      .select()
      .from(deviceConfig)
      .where(eq(deviceConfig.id, 'default'))
      .get();

    if (!config) {
      return reply.code(404).send({ error: 'not_configured' });
    }

    return reply.send(publicConfig(config));
  });
}
