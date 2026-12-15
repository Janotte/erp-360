import assert from "node:assert/strict";
import { test } from "node:test";

import { renderNonFiscalReceipt, type NonFiscalReceipt } from "./nonFiscalReceipt";

const receipt: NonFiscalReceipt = {
  title: "SANGRIA DE CAIXA",
  number: 128,
  issuedAt: "2026-12-14T18:30:42.000Z",
  terminal: "PDV1",
  sessionNumber: 45,
  operatorName: "Maria",
  authorizedBy: "",
  meansLabel: "Dinheiro",
  reason: "Excesso de numerário",
  amountCents: 50_000,
  issuer: {
    name: "EMPRESA DEMONSTRAÇÃO LTDA.",
    taxId: "00000000000100",
    ie: "000000001",
    addressLine: "Avenida Demonstração, 1111",
  },
};

test("comprovante térmico avisa que não é documento fiscal", () => {
  const html = renderNonFiscalReceipt(receipt, { paperMm: 58 });
  assert.match(html, /NÃO É DOCUMENTO FISCAL/);
  assert.match(html, /SANGRIA DE CAIXA/);
  assert.match(html, /0000000128/);
  assert.match(html, /000045/);
  assert.match(html, /R\$\s*500,00/);
  assert.match(html, /size: 58mm/);
  assert.match(html, /DOCUMENTO DE CONTROLE INTERNO/);
  assert.doesNotMatch(html, /Via 2/);
});

test("reimpressão mostra a via sem alterar o número do comprovante", () => {
  const html = renderNonFiscalReceipt(receipt, { paperMm: 80, copyNumber: 2 });
  assert.match(html, /Via 2/);
  assert.match(html, /0000000128/);
  assert.match(html, /size: 80mm/);
});
