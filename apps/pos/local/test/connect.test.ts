import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  CloudConfigError,
  connectCashRegister,
  resolveApiBaseUrl,
} from '../src/connect.js';

const cnpj = '11222333000181';

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function cloud(handlers: Record<string, (init?: RequestInit) => Response>) {
  return async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    const handler = handlers[path];
    if (!handler) return json(404, { message: `sem rota ${path}` });
    return handler(init);
  };
}

test('points the ERP screen port at the local API', () => {
  assert.equal(resolveApiBaseUrl('http://localhost:5173'), 'http://localhost:3000');
  assert.equal(
    resolveApiBaseUrl('http://127.0.0.1:1420/'),
    'http://127.0.0.1:3000',
  );
  assert.equal(resolveApiBaseUrl('https://erp.exemplo.com'), 'https://erp.exemplo.com');
});

test('connects with email and cash register code', async () => {
  const connected = await connectCashRegister(
    {
      cloudBaseUrl: 'http://erp.test/',
      email: 'Caixa@ERP.test',
      password: 'segredo',
      deviceCode: 'pdv-1',
    },
    cloud({
      '/auth/login': (init) => {
        const body = JSON.parse(String(init?.body)) as {
          email: string;
          password: string;
        };
        assert.equal(body.email, 'caixa@erp.test');
        assert.equal(body.password, 'segredo');
        return json(200, { token: 'jwt-do-caixa' });
      },
      '/nfce/devices': (init) => {
        assert.match(String(init?.headers && new Headers(init.headers).get('authorization')), /Bearer jwt-do-caixa/);
        return json(200, [
          {
            id: '11111111-1111-4111-8111-111111111111',
            code: 'PDV-1',
            name: 'Caixa 1',
            series: '001',
            isActive: true,
          },
        ]);
      },
      '/settings/emitter': () => json(200, { cnpj }),
    }),
  );

  assert.equal(connected.deviceCode, 'PDV-1');
  assert.equal(connected.series, 1);
  assert.equal(connected.accessToken, 'jwt-do-caixa');
  assert.equal(connected.operatorEmail, 'caixa@erp.test');
  assert.equal(connected.emitterTaxId, cnpj);
  assert.equal(connected.cloudBaseUrl, 'http://erp.test');
});

test('logs in on the API when the saved URL is the ERP screen', async () => {
  let loginUrl = '';
  await connectCashRegister(
    {
      cloudBaseUrl: 'http://localhost:5173',
      email: 'caixa@erp.test',
      password: 'segredo',
      deviceCode: 'PDV-1',
    },
    async (url) => {
      const path = new URL(url).pathname;
      if (path === '/auth/login') {
        loginUrl = url;
        return json(200, { token: 'jwt' });
      }
      if (path === '/nfce/devices') {
        return json(200, [
          {
            id: '11111111-1111-4111-8111-111111111111',
            code: 'PDV-1',
            name: 'Caixa 1',
            series: '001',
            isActive: true,
          },
        ]);
      }
      if (path === '/settings/emitter') return json(200, { cnpj });
      return json(404, { message: path });
    },
  );
  assert.equal(loginUrl, 'http://localhost:3000/auth/login');
});

test('rejects an unknown cash register code', async () => {
  await assert.rejects(
    () =>
      connectCashRegister(
        {
          cloudBaseUrl: 'http://erp.test',
          email: 'caixa@erp.test',
          password: 'segredo',
          deviceCode: 'PDV-9',
        },
        cloud({
          '/auth/login': () => json(200, { token: 'jwt' }),
          '/nfce/devices': () => json(200, []),
          '/settings/emitter': () => json(200, { cnpj }),
        }),
      ),
    (error: unknown) => {
      assert.ok(error instanceof CloudConfigError);
      assert.equal(error.status, 404);
      assert.match(error.message, /código/);
      return true;
    },
  );
});

test('rejects a wrong password', async () => {
  await assert.rejects(
    () =>
      connectCashRegister(
        {
          cloudBaseUrl: 'http://erp.test',
          email: 'caixa@erp.test',
          password: 'errada',
          deviceCode: 'PDV-1',
        },
        cloud({
          '/auth/login': () => json(401, { message: 'E-mail ou senha incorretos.' }),
        }),
      ),
    (error: unknown) => {
      assert.ok(error instanceof CloudConfigError);
      assert.equal(error.status, 401);
      assert.equal(error.message, 'E-mail ou senha incorretos.');
      return true;
    },
  );
});
