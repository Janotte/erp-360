import assert from "node:assert/strict";
import { test } from "node:test";

import { parseAmountToCents } from "./format";

test("parseAmountToCents aceita pt-BR e decimal", () => {
  assert.equal(parseAmountToCents("10"), 1000);
  assert.equal(parseAmountToCents("10,50"), 1050);
  assert.equal(parseAmountToCents("1.234,56"), 123456);
  assert.equal(parseAmountToCents("10.5"), 1050);
  assert.equal(parseAmountToCents("0"), null);
  assert.equal(parseAmountToCents(""), null);
  assert.equal(parseAmountToCents("abc"), null);
});
