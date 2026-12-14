import assert from "node:assert/strict";
import { test } from "node:test";

import type { CartLine } from "./cart";
import {
  buildSignAndQueueBody,
  digitsOnly,
  meansCodeForCloseMethod,
} from "./saleClose";

const sampleLine: CartLine = {
  key: "k1",
  itemId: "11111111-1111-4111-8111-111111111112",
  code: "000001",
  name: "PRODUTO",
  quantity: 2,
  unitPrice: 150,
};

test("digitsOnly strips CNPJ mask", () => {
  assert.equal(digitsOnly("12.345.678/0001-95"), "12345678000195");
});

test("meansCodeForCloseMethod maps payment keys", () => {
  assert.equal(meansCodeForCloseMethod("pix"), "20");
  assert.equal(meansCodeForCloseMethod("cash"), "01");
  assert.equal(meansCodeForCloseMethod("card"), "03");
  assert.equal(meansCodeForCloseMethod("default"), "01");
});

test("buildSignAndQueueBody mounts homologation sale for PIX", () => {
  const body = buildSignAndQueueBody({
    lines: [sampleLine],
    method: "pix",
    cnpj: "12.345.678/0001-95",
    localSaleId: "sale-test",
    occurredOn: "2026-12-11",
  });

  assert.equal(body.localSaleId, "sale-test");
  assert.equal(body.environment, "homologation");
  assert.equal(body.issuer.cnpj, "12345678000195");
  assert.equal(body.issuer.name, "EMPRESA HOMOLOGACAO");
  assert.equal(body.cUf, "41");
  assert.equal(body.discountAmount, 0);
  assert.deepEqual(body.payments, [{ meansCode: "20", amount: 300 }]);
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0]?.lineNumber, 1);
  assert.equal(body.items[0]?.totalAmount, 300);
  assert.equal(body.items[0]?.description, "PRODUTO");
});

test("buildSignAndQueueBody aplica desconto no pagamento e no body", () => {
  const body = buildSignAndQueueBody({
    lines: [sampleLine],
    method: "cash",
    cnpj: "12345678000195",
    discountAmount: 50,
    localSaleId: "sale-discount",
    occurredOn: "2026-12-11",
  });

  assert.equal(body.discountAmount, 50);
  assert.deepEqual(body.payments, [{ meansCode: "01", amount: 250 }]);
});

test("buildSignAndQueueBody com desconto zero mantém total dos itens", () => {
  const body = buildSignAndQueueBody({
    lines: [sampleLine],
    method: "card",
    cnpj: "12345678000195",
    discountAmount: 0,
    localSaleId: "sale-zero-discount",
    occurredOn: "2026-12-11",
  });

  assert.equal(body.discountAmount, 0);
  assert.deepEqual(body.payments, [{ meansCode: "03", amount: 300 }]);
});

test("buildSignAndQueueBody com desconto igual ao total zera pagamento", () => {
  const body = buildSignAndQueueBody({
    lines: [sampleLine],
    method: "default",
    cnpj: "12345678000195",
    discountAmount: 300,
    localSaleId: "sale-full-discount",
    occurredOn: "2026-12-11",
  });

  assert.equal(body.discountAmount, 300);
  assert.deepEqual(body.payments, [{ meansCode: "01", amount: 0 }]);
});

test("buildSignAndQueueBody envia gerar receber e os dias da forma", () => {
  const body = buildSignAndQueueBody({
    lines: [sampleLine],
    method: "card",
    cnpj: "12345678000195",
    localSaleId: "sale-receivable",
    occurredOn: "2026-12-11",
    paymentMethods: [
      {
        id: "card",
        active: true,
        means: "03",
        generateReceivable: true,
        days: 30,
        shortcut: "F9",
      },
    ],
  });

  assert.deepEqual(body.payments, [
    {
      meansCode: "03",
      amount: 300,
      generateReceivable: true,
      dueDays: 30,
    },
  ]);
});

test("forma inativa não gera receber", () => {
  const body = buildSignAndQueueBody({
    lines: [sampleLine],
    method: "pix",
    cnpj: "12345678000195",
    localSaleId: "sale-inactive",
    occurredOn: "2026-12-11",
    paymentMethods: [
      {
        id: "pix",
        active: false,
        means: "20",
        generateReceivable: true,
        days: 10,
        shortcut: "F6",
      },
    ],
  });

  assert.deepEqual(body.payments, [{ meansCode: "20", amount: 300 }]);
});
