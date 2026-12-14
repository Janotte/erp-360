import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { parseSearchCommand } from "./searchCommand.ts";

describe("parseSearchCommand", () => {
  test("separa quantidade e código com asterisco", () => {
    assert.deepEqual(parseSearchCommand("3 * ABC-01"), {
      type: "add",
      quantity: 3,
      query: "ABC-01",
    });
    assert.deepEqual(parseSearchCommand("3*ABC-01"), {
      type: "add",
      quantity: 3,
      query: "ABC-01",
    });
    assert.deepEqual(parseSearchCommand("1,5 * pao"), {
      type: "add",
      quantity: 1.5,
      query: "pao",
    });
  });

  test("mantém a busca quando não há quantidade nem exclusão", () => {
    assert.deepEqual(parseSearchCommand("  cabo "), {
      type: "add",
      quantity: null,
      query: "cabo",
    });
  });

  test("reconhece exclusão pelo número do item", () => {
    assert.deepEqual(parseSearchCommand("-1"), {
      type: "delete",
      lineNumber: 1,
    });
    assert.deepEqual(parseSearchCommand("- 12"), {
      type: "delete",
      lineNumber: 12,
    });
  });

  test("hífen sem número continua sendo texto de busca", () => {
    assert.deepEqual(parseSearchCommand("-"), {
      type: "add",
      quantity: null,
      query: "-",
    });
  });
});
