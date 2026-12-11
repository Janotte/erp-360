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
