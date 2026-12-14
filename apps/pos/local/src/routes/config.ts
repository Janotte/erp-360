import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { CloudConfigError, connectCashRegister } from '../connect.js';
import type { PosDatabase } from '../db/client.js';
import { deviceConfig } from '../db/schema.js';

const configInputSchema = z.object({
  cloudBaseUrl: z.string().url(),
  deviceId: z.string().min(1),
  accessToken: z.string().min(1),
  series: z.number().int().positive(),
});

const connectInputSchema = z.object({
  cloudBaseUrl: z.string().url(),
  email: z.string().trim().email(),
  password: z.string().min(1),
  deviceCode: z.string().trim().min(1).max(15),
});

function maskAccessToken(accessToken: string): string {
  if (accessToken.length <= 8) {
    return '****';
  }

  return `${accessToken.slice(0, 4)}…${accessToken.slice(-4)}`;
}

function publicConfig(config: {
  cloudBaseUrl: string;
  deviceId: string;
  deviceCode?: string | null;
  operatorEmail?: string | null;
  emitterTaxId?: string | null;
  accessToken: string;
  series: number;
  updatedAt: string;
}) {
  return {
    cloudBaseUrl: config.cloudBaseUrl,
    deviceId: config.deviceId,
    deviceCode: config.deviceCode ?? null,
    operatorEmail: config.operatorEmail ?? null,
    emitterTaxId: config.emitterTaxId ?? null,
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

  server.post('/config/connect', async (request, reply) => {
    const parsed = connectInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        message: 'Informe a URL, o e-mail, a senha e o código do caixa.',
      });
    }

    try {
      const connected = await connectCashRegister(parsed.data);
      const values = {
        id: 'default',
        tenantHint: null,
        cloudBaseUrl: connected.cloudBaseUrl,
        deviceId: connected.deviceId,
        deviceCode: connected.deviceCode,
        operatorEmail: connected.operatorEmail,
        emitterTaxId: connected.emitterTaxId,
        accessToken: connected.accessToken,
        series: connected.series,
        updatedAt: new Date().toISOString(),
      };
      db.insert(deviceConfig)
        .values(values)
        .onConflictDoUpdate({
          target: deviceConfig.id,
          set: {
            cloudBaseUrl: values.cloudBaseUrl,
            deviceId: values.deviceId,
            deviceCode: values.deviceCode,
            operatorEmail: values.operatorEmail,
            emitterTaxId: values.emitterTaxId,
            accessToken: values.accessToken,
            series: values.series,
            updatedAt: values.updatedAt,
          },
        })
        .run();
      return reply.send(publicConfig(values));
    } catch (error) {
      if (error instanceof CloudConfigError) {
        return reply.code(error.status).send({ message: error.message });
      }
      throw error;
    }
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
