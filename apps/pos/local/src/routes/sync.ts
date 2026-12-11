import type { FastifyInstance } from 'fastify';

import type { PosDatabase } from '../db/client.js';
import { outbox } from '../db/schema.js';
import { pullSnapshot } from '../sync/pull.js';
import { pushOutbox } from '../sync/push.js';

export function registerSyncRoutes(
  server: FastifyInstance,
  db: PosDatabase,
): void {
  server.post('/sync/pull', async () => pullSnapshot(db));
  server.post('/sync/push', async () => pushOutbox(db));
  server.get('/sync/status', async () => {
    const entries = db.select({ status: outbox.status }).from(outbox).all();
    return {
      pending: entries.filter((entry) => entry.status === 'pending').length,
      errors: entries.filter((entry) => entry.status === 'error').length,
    };
  });
}
