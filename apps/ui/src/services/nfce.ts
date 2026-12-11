import { apiFetch } from './apiClient';

export interface NfceDevice {
  id: string;
  code: string;
  name: string;
  series: string;
  isActive: boolean;
}

export interface NfceDeviceInput {
  code: string;
  name: string;
  series: string;
}

export interface NfceNumberRange {
  id: string;
  deviceId: string;
  series: string;
  startNumber: number;
  endNumber: number;
  nextNumber: number;
}

async function readBody(res: Response) {
  return res.json().catch(() => ({}));
}

function fail(body: { message?: string; error?: string }, fallback: string): never {
  throw new Error(body.message || body.error || fallback);
}

export const nfceService = {
  listDevices: async (): Promise<NfceDevice[]> => {
    const res = await apiFetch('/nfce/devices');
    const body = await readBody(res);
    if (!res.ok) fail(body, 'Falha ao carregar os caixas.');
    return body as NfceDevice[];
  },
  createDevice: async (input: NfceDeviceInput): Promise<NfceDevice> => {
    const res = await apiFetch('/nfce/devices', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    const body = await readBody(res);
    if (!res.ok) fail(body, 'Falha ao registrar o caixa.');
    return body as NfceDevice;
  },
  currentRange: async (deviceId: string): Promise<NfceNumberRange | null> => {
    const res = await apiFetch(
      `/nfce/devices/${encodeURIComponent(deviceId)}/ranges/current`,
    );
    if (res.status === 404) return null;
    const body = await readBody(res);
    if (!res.ok) fail(body, 'Falha ao carregar a faixa.');
    return body as NfceNumberRange;
  },
  allocateRange: async (deviceId: string, size: number): Promise<NfceNumberRange> => {
    const res = await apiFetch(`/nfce/devices/${encodeURIComponent(deviceId)}/ranges`, {
      method: 'POST',
      body: JSON.stringify({ size }),
    });
    const body = await readBody(res);
    if (!res.ok) fail(body, 'Falha ao reservar a faixa.');
    return body as NfceNumberRange;
  },
};
