import assert from "node:assert/strict";
import { test } from "node:test";

import { formatSeries, parseAmountToCents } from "./format";

test("parseAmountToCents aceita pt-BR e decimal", () => {
  assert.equal(parseAmountToCents("10"), 1000);
  assert.equal(parseAmountToCents("10,50"), 1050);
  assert.equal(parseAmountToCents("1.234,56"), 123456);
  assert.equal(parseAmountToCents("10.5"), 1050);
  assert.equal(parseAmountToCents("0"), null);
  assert.equal(parseAmountToCents(""), null);
  assert.equal(parseAmountToCents("abc"), null);
});

test("formatSeries completa a série com três dígitos", () => {
  assert.equal(formatSeries(1), "001");
  assert.equal(formatSeries(12), "012");
  assert.equal(formatSeries(100), "100");
});
