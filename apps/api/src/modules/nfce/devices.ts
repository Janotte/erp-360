import '../../types/fastify.ts';

import { nfceDevices } from '@erp-360/mod-nfce';
import { asc, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { db } from '../../db/index.ts';
import { uniqueViolation } from '../../lib/postgres-errors.ts';

const deviceBody = z.object({
  code: z.string().trim().min(1).max(15),
  name: z.string().trim().min(1).max(60),
  series: z.string().regex(/^[0-9]{1,3}$/),
});

const deviceColumns = {
  id: nfceDevices.id,
  code: nfceDevices.code,
  name: nfceDevices.name,
  series: nfceDevices.series,
  isActive: nfceDevices.isActive,
};

export const nfceDeviceRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook('preHandler', fastify.autenticarETenant);

  fastify.post('/devices', { schema: { body: deviceBody } }, async (request, reply) => {
    try {
      const [device] = await db
        .insert(nfceDevices)
        .values({
          tenantId: request.user.tenantId,
          code: request.body.code,
          name: request.body.name,
          series: request.body.series,
        })
        .returning(deviceColumns);
      return device;
    } catch (error) {
      if (uniqueViolation(error)) {
        return reply.status(409).send({
          message: 'Já existe um dispositivo com este código ou série.',
        });
      }
      throw error;
    }
  });

  fastify.get('/devices', async (request) => {
    return db
      .select(deviceColumns)
      .from(nfceDevices)
      .where(eq(nfceDevices.tenantId, request.user.tenantId))
      .orderBy(asc(nfceDevices.code), asc(nfceDevices.id));
  });
};
