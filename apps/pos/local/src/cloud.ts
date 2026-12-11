import { eq } from 'drizzle-orm';

import type { PosDatabase } from './db/client.js';
import { deviceConfig } from './db/schema.js';

export type CloudFetch = typeof fetch;

export function loadDeviceConfig(db: PosDatabase) {
  const config = db
    .select()
    .from(deviceConfig)
    .where(eq(deviceConfig.id, 'default'))
    .get();
  if (!config) {
    throw new Error('Device config is not configured');
  }
  return config;
}

export function cloudFetch(
  db: PosDatabase,
  path: string,
  init: RequestInit = {},
  fetchImpl: CloudFetch = fetch,
): Promise<Response> {
  const config = loadDeviceConfig(db);
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${config.accessToken}`);
  const url = `${config.cloudBaseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
  return fetchImpl(url, { ...init, headers });
}

export async function cloudJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `Cloud request failed with ${response.status}${body ? `: ${body}` : ''}`,
    );
  }
  return response.json() as Promise<T>;
}
