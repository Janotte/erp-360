import { onlyDigits } from '@erp-360/shared';

export class CloudConfigError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'CloudConfigError';
    this.status = status;
  }
}

export type ConnectedCashRegister = {
  cloudBaseUrl: string;
  deviceId: string;
  deviceCode: string;
  deviceName: string;
  series: number;
  accessToken: string;
  operatorEmail: string;
  emitterTaxId: string;
};

type CloudDevice = {
  id: string;
  code: string;
  name: string;
  series: string;
  isActive: boolean;
};

type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

const screenPorts = new Set(['5173', '1420']);

/** A tela do ERP (5173) e a do caixa (1420) não autenticam. A API local fica na 3000. */
export function resolveApiBaseUrl(value: string): string {
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  const local = host === 'localhost' || host === '127.0.0.1';
  if (local && screenPorts.has(url.port)) {
    url.port = '3000';
  }
  return url.toString().replace(/\/+$/, '');
}

function cloudUrl(base: string, path: string) {
  return `${resolveApiBaseUrl(base)}/${path.replace(/^\/+/, '')}`;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function failureMessage(body: unknown, fallback: string) {
  if (
    body &&
    typeof body === 'object' &&
    'message' in body &&
    typeof body.message === 'string' &&
    body.message.trim()
  ) {
    return body.message.trim();
  }
  return fallback;
}

export async function connectCashRegister(
  input: {
    cloudBaseUrl: string;
    email: string;
    password: string;
    deviceCode: string;
  },
  fetchImpl: FetchLike = fetch,
): Promise<ConnectedCashRegister> {
  const cloudBaseUrl = resolveApiBaseUrl(input.cloudBaseUrl);
  const email = input.email.trim().toLowerCase();
  let loginResponse: Response;
  try {
    loginResponse = await fetchImpl(cloudUrl(cloudBaseUrl, '/auth/login'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: input.password }),
    });
  } catch {
    throw new CloudConfigError(
      502,
      'Não foi possível falar com a nuvem. Confira a URL.',
    );
  }

  const loginBody = await readBody(loginResponse);
  if (!loginResponse.ok) {
    throw new CloudConfigError(
      loginResponse.status === 401 ? 401 : 400,
      failureMessage(
        loginBody,
        loginResponse.status === 401
          ? 'E-mail ou senha incorretos.'
          : 'A URL da nuvem não é a API. Use http://127.0.0.1:3000.',
      ),
    );
  }

  const token =
    loginBody &&
    typeof loginBody === 'object' &&
    'token' in loginBody &&
    typeof loginBody.token === 'string'
      ? loginBody.token
      : '';
  if (!token) {
    throw new CloudConfigError(502, 'A nuvem não devolveu um token de acesso.');
  }

  const devices = await cloudJson<CloudDevice[]>(
    cloudBaseUrl,
    '/nfce/devices',
    token,
    fetchImpl,
  );
  const wanted = input.deviceCode.trim().toLowerCase();
  const device = devices.find(
    (item) => item.code.trim().toLowerCase() === wanted,
  );
  if (!device) {
    throw new CloudConfigError(
      404,
      'Nenhum caixa com este código. Cadastre em Configurações → NFC-e.',
    );
  }
  if (!device.isActive) {
    throw new CloudConfigError(409, 'Este caixa está inativo.');
  }

  const series = Number(device.series);
  if (!Number.isInteger(series) || series < 1) {
    throw new CloudConfigError(400, 'A série deste caixa é inválida.');
  }

  const emitterTaxId = await readEmitterTaxId(cloudBaseUrl, token, fetchImpl);

  return {
    cloudBaseUrl,
    deviceId: device.id,
    deviceCode: device.code,
    deviceName: device.name,
    series,
    accessToken: token,
    operatorEmail: email,
    emitterTaxId,
  };
}

export async function readEmitterTaxId(
  cloudBaseUrl: string,
  accessToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<string> {
  const emitter = await cloudJson<{ cnpj?: string | null }>(
    cloudBaseUrl,
    '/settings/emitter',
    accessToken,
    fetchImpl,
  );
  const taxId = onlyDigits(emitter.cnpj ?? '');
  if (taxId.length !== 14) {
    throw new CloudConfigError(
      400,
      'Cadastre o CNPJ do emitente em Configurações antes de usar o caixa.',
    );
  }
  return taxId;
}

async function cloudJson<T>(
  cloudBaseUrl: string,
  path: string,
  accessToken: string,
  fetchImpl: FetchLike,
): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(cloudUrl(cloudBaseUrl, path), {
      headers: { authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new CloudConfigError(
      502,
      'Não foi possível falar com a nuvem. Confira a URL.',
    );
  }

  const body = await readBody(response);
  if (response.status === 401) {
    throw new CloudConfigError(
      401,
      'A sessão expirou. Entre novamente com usuário e senha.',
    );
  }
  if (!response.ok || body == null || typeof body !== 'object') {
    throw new CloudConfigError(
      response.ok ? 502 : 400,
      failureMessage(body, 'A nuvem recusou a consulta.'),
    );
  }
  return body as T;
}
