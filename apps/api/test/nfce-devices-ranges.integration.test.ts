import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { nfceDevices, nfceDocuments, nfceNumberRanges } from '@erp-360/mod-nfce';
import { eq } from 'drizzle-orm';

import { buildApp } from '../src/app.ts';
import { env } from '../src/config/index.ts';
import { db } from '../src/db/index.ts';
import { createCompany, removeCompany } from './fixtures.ts';

type Device = {
  id: string;
  code: string;
  name: string;
  series: string;
  isActive: boolean;
};

type NumberRange = {
  id: string;
  tenantId: string;
  deviceId: string;
  series: string;
  startNumber: number;
  endNumber: number;
  nextNumber: number;
  createdAt: string;
};

describe('dispositivos e faixas da NFC-e', { concurrency: false }, () => {
  const app = buildApp({ logger: false });
  let tenantId = '';
  let otherTenantId = '';
  let token = '';
  let otherToken = '';
  let deviceId = '';

  before(async () => {
    assert.equal(
      env.database.name,
      'erp360_test',
      'Os testes só rodam no banco erp360_test.',
    );
    await app.ready();

    const company = await createCompany('NFC-e API');
    tenantId = company.tenantId;
    token = app.jwt.sign({ userId: company.userId, tenantId });

    const otherCompany = await createCompany('NFC-e outro tenant');
    otherTenantId = otherCompany.tenantId;
    otherToken = app.jwt.sign({
      userId: otherCompany.userId,
      tenantId: otherTenantId,
    });
  });

  after(async () => {
    for (const id of [tenantId, otherTenantId]) {
      if (!id) continue;
      await db.delete(nfceDocuments).where(eq(nfceDocuments.tenantId, id));
      await db.delete(nfceNumberRanges).where(eq(nfceNumberRanges.tenantId, id));
      await db.delete(nfceDevices).where(eq(nfceDevices.tenantId, id));
      await removeCompany(id);
    }
    await app.close();
  });

  function auth(currentToken = token) {
    return { authorization: `Bearer ${currentToken}` };
  }

  it('exige autenticação e registra o dispositivo normalizado', async () => {
    const unauthorized = await app.inject({
      method: 'POST',
      url: '/nfce/devices',
      payload: { code: 'PDV-1', name: 'Caixa', series: '001' },
    });
    assert.equal(unauthorized.statusCode, 401, unauthorized.body);

    const response = await app.inject({
      method: 'POST',
      url: '/nfce/devices',
      headers: auth(),
      payload: { code: ' PDV-1 ', name: ' Caixa principal ', series: '001' },
    });
    assert.equal(response.statusCode, 200, response.body);
    const device = response.json() as Device;
    assert.deepEqual(device, {
      id: device.id,
      code: 'PDV-1',
      name: 'Caixa principal',
      series: '001',
      isActive: true,
    });
    deviceId = device.id;
  });

  it('isola a listagem por tenant, incluindo dispositivos inativos', async () => {
    const [inactive] = await db
      .insert(nfceDevices)
      .values({
        tenantId,
        code: 'PDV-2',
        name: 'Reserva',
        series: '002',
        isActive: false,
      })
      .returning({ id: nfceDevices.id });
    assert.ok(inactive);

    await app.inject({
      method: 'POST',
      url: '/nfce/devices',
      headers: auth(otherToken),
      payload: { code: 'PDV-OUTRO', name: 'Outro', series: '001' },
    });

    const response = await app.inject({
      method: 'GET',
      url: '/nfce/devices',
      headers: auth(),
    });
    assert.equal(response.statusCode, 200, response.body);
    const devices = response.json() as Device[];
    assert.deepEqual(
      devices.map(({ code, isActive }) => ({ code, isActive })),
      [
        { code: 'PDV-1', isActive: true },
        { code: 'PDV-2', isActive: false },
      ],
    );
  });

  it('recusa código ou série duplicados e valida a série', async () => {
    for (const payload of [
      { code: 'PDV-1', name: 'Duplicado', series: '003' },
      { code: 'PDV-3', name: 'Duplicado', series: '001' },
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/nfce/devices',
        headers: auth(),
        payload,
      });
      assert.equal(response.statusCode, 409, response.body);
    }

    const invalid = await app.inject({
      method: 'POST',
      url: '/nfce/devices',
      headers: auth(),
      payload: { code: 'PDV-3', name: 'Inválido', series: 'A01' },
    });
    assert.equal(invalid.statusCode, 400, invalid.body);
  });

  it('aloca após o maior número de faixa ou documento e usa tamanho padrão', async () => {
    await db.insert(nfceNumberRanges).values({
      tenantId,
      deviceId,
      series: '001',
      startNumber: 1,
      endNumber: 50,
      nextNumber: 51,
    });
    await db.insert(nfceDocuments).values({
      tenantId,
      deviceId,
      localSaleId: 'venda-80',
      series: '001',
      number: 80,
      status: 'accepted',
      occurredOn: '2026-12-11',
      signedXml: '<NFe />',
      totalAmount: 100,
    });

    const first = await app.inject({
      method: 'POST',
      url: `/nfce/devices/${deviceId}/ranges`,
      headers: auth(),
      payload: { size: 20 },
    });
    assert.equal(first.statusCode, 200, first.body);
    assert.deepEqual(
      (({ startNumber, endNumber, nextNumber, series }) => ({
        startNumber,
        endNumber,
        nextNumber,
        series,
      }))(first.json() as NumberRange),
      { startNumber: 81, endNumber: 100, nextNumber: 81, series: '001' },
    );

    const second = await app.inject({
      method: 'POST',
      url: `/nfce/devices/${deviceId}/ranges`,
      headers: auth(),
      payload: {},
    });
    assert.equal(second.statusCode, 200, second.body);
    assert.deepEqual(
      (({ startNumber, endNumber, nextNumber }) => ({
        startNumber,
        endNumber,
        nextNumber,
      }))(second.json() as NumberRange),
      { startNumber: 101, endNumber: 150, nextNumber: 101 },
    );
  });

  it('retorna a faixa aberta mais antiga', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/nfce/devices/${deviceId}/ranges/current`,
      headers: auth(),
    });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal((response.json() as NumberRange).startNumber, 81);
  });

  it('retorna 404 para dispositivo ausente, inativo ou sem faixa aberta', async () => {
    const [inactive] = await db
      .select({ id: nfceDevices.id })
      .from(nfceDevices)
      .where(eq(nfceDevices.code, 'PDV-2'));
    assert.ok(inactive);

    for (const id of [crypto.randomUUID(), inactive.id]) {
      const response = await app.inject({
        method: 'POST',
        url: `/nfce/devices/${id}/ranges`,
        headers: auth(),
        payload: { size: 10 },
      });
      assert.equal(response.statusCode, 404, response.body);
    }

    const noCurrent = await app.inject({
      method: 'GET',
      url: `/nfce/devices/${inactive.id}/ranges/current`,
      headers: auth(),
    });
    assert.equal(noCurrent.statusCode, 404, noCurrent.body);
  });
});
