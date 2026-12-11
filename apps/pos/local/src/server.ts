import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import cors from '@fastify/cors';
import Fastify from 'fastify';

import type { PosDatabase } from './db/client.js';
import { openPosDb } from './db/client.js';
import { registerPafRoute } from './paf.js';
import { registerCashRoutes } from './routes/cash.js';
import { registerCatalogRoutes } from './routes/catalog.js';
import { registerConfigRoutes } from './routes/config.js';
import { registerHealthRoute } from './routes/health.js';
import { registerSalesRoutes } from './routes/sales.js';
import { registerSyncRoutes } from './routes/sync.js';
import { registerVaultRoutes } from './routes/vault.js';

export const LOCAL_HOST = '127.0.0.1';
export const DEFAULT_LOCAL_PORT = 47831;

export function resolveLocalPort(env: {
  POS_LOCAL_PORT?: string;
}): number {
  if (env.POS_LOCAL_PORT === undefined) {
    return DEFAULT_LOCAL_PORT;
  }

  const port = Number(env.POS_LOCAL_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('POS_LOCAL_PORT must be an integer between 1 and 65535');
  }

  return port;
}

export function buildLocalServer(options: {
  db: PosDatabase;
  vaultSecret: Buffer;
}) {
  const server = Fastify({ logger: false });

  server.register(cors, {
    origin: [
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
      'tauri://localhost',
      'http://tauri.localhost',
    ],
    methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
  });
  registerHealthRoute(server);
  registerConfigRoutes(server, options.db);
  registerVaultRoutes(server, options.db, options.vaultSecret);
  registerSyncRoutes(server, options.db);
  registerSalesRoutes(server, options.db, options.vaultSecret);
  registerCatalogRoutes(server, options.db);
  registerCashRoutes(server, options.db);
  registerPafRoute(server);

  return server;
}

export async function startLocalServer(
  env: NodeJS.ProcessEnv = process.env,
) {
  const secretValue = env.POS_VAULT_SECRET;
  if (!secretValue) {
    throw new Error('POS_VAULT_SECRET is required');
  }

  const connection = openPosDb(
    env.POS_LOCAL_DB_PATH ?? join(process.cwd(), 'pos-local.sqlite'),
  );
  const server = buildLocalServer({
    db: connection.db,
    vaultSecret: Buffer.from(secretValue, 'utf8'),
  });
  server.addHook('onClose', async () => {
    connection.close();
  });

  try {
    await server.listen({
      host: LOCAL_HOST,
      port: resolveLocalPort(env),
    });
  } catch (error) {
    await server.close();
    throw error;
  }

  return server;
}

const entryPoint = process.argv[1];
if (entryPoint && pathToFileURL(entryPoint).href === import.meta.url) {
  const envFile = join(dirname(fileURLToPath(import.meta.url)), '../.env');
  try {
    process.loadEnvFile(envFile);
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    if (code !== 'ENOENT') throw error;
  }

  startLocalServer().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
