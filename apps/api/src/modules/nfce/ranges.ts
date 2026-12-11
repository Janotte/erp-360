import '../../types/fastify.ts';

import { nfceDevices, nfceDocuments, nfceNumberRanges } from '@erp-360/mod-nfce';
import { and, asc, eq, lte, max } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { db } from '../../db/index.ts';

const deviceParams = z.object({
  deviceId: z.string().uuid(),
});

const rangeBody = z.object({
  size: z.number().int().min(1).max(500).default(50),
});

function notFound(message: string): never {
  const error = new Error(message) as Error & { status: number };
  error.status = 404;
  throw error;
}

export const nfceRangeRoutes: FastifyPluginAsyncZod = async (fastify) => {
  fastify.addHook('preHandler', fastify.autenticarETenant);

  fastify.post(
    '/devices/:deviceId/ranges',
    { schema: { params: deviceParams, body: rangeBody } },
    async (request) => {
      const { tenantId } = request.user;
      const { deviceId } = request.params;
      const { size } = request.body;

      return db.transaction(async (tx) => {
        const [device] = await tx
          .select({ id: nfceDevices.id, series: nfceDevices.series })
          .from(nfceDevices)
          .where(
            and(
              eq(nfceDevices.id, deviceId),
              eq(nfceDevices.tenantId, tenantId),
              eq(nfceDevices.isActive, true),
            ),
          )
          .for('update');
        if (!device) notFound('Dispositivo não encontrado ou inativo.');

        const [rangeMaximum] = await tx
          .select({ value: max(nfceNumberRanges.endNumber) })
          .from(nfceNumberRanges)
          .where(
            and(
              eq(nfceNumberRanges.tenantId, tenantId),
              eq(nfceNumberRanges.series, device.series),
            ),
          );
        const [documentMaximum] = await tx
          .select({ value: max(nfceDocuments.number) })
          .from(nfceDocuments)
          .where(
            and(
              eq(nfceDocuments.tenantId, tenantId),
              eq(nfceDocuments.series, device.series),
            ),
          );

        const startNumber =
          Math.max(
            Number(rangeMaximum?.value ?? 0),
            Number(documentMaximum?.value ?? 0),
          ) + 1;
        const [range] = await tx
          .insert(nfceNumberRanges)
          .values({
            tenantId,
            deviceId: device.id,
            series: device.series,
            startNumber,
            endNumber: startNumber + size - 1,
            nextNumber: startNumber,
          })
          .returning();
        return range;
      });
    },
  );

  fastify.get(
    '/devices/:deviceId/ranges/current',
    { schema: { params: deviceParams } },
    async (request) => {
      const [range] = await db
        .select()
        .from(nfceNumberRanges)
        .where(
          and(
            eq(nfceNumberRanges.tenantId, request.user.tenantId),
            eq(nfceNumberRanges.deviceId, request.params.deviceId),
            lte(nfceNumberRanges.nextNumber, nfceNumberRanges.endNumber),
          ),
        )
        .orderBy(asc(nfceNumberRanges.startNumber))
        .limit(1);
      if (!range) notFound('Nenhuma faixa disponível para o dispositivo.');
      return range;
    },
  );
};
