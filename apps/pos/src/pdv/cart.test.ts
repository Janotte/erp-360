import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { addCartLine, cartTotals, type CartLine } from "./cart.ts";

function lineInput(
  overrides: Partial<Omit<CartLine, "key">> = {},
): Omit<CartLine, "key"> {
  return {
    itemId: "item-1",
    code: "ABC-01",
    name: "Produto",
    quantity: 1,
    unitPrice: 100,
    ...overrides,
  };
}

describe("addCartLine", () => {
  test("append nova linha com key única (não faz merge por itemId)", () => {
    const first = addCartLine([], lineInput({ itemId: "same", quantity: 1 }));
    const second = addCartLine(
      first,
      lineInput({ itemId: "same", quantity: 2 }),
    );

    assert.equal(second.length, 2);
    assert.equal(second[0].itemId, "same");
    assert.equal(second[1].itemId, "same");
    assert.equal(second[0].quantity, 1);
    assert.equal(second[1].quantity, 2);
    assert.notEqual(second[0].key, second[1].key);
    assert.ok(second[0].key.length > 0);
    assert.ok(second[1].key.length > 0);
  });

  test("preserva campos do input e não muta o array original", () => {
    const original: CartLine[] = [];
    const next = addCartLine(
      original,
      lineInput({
        itemId: "uuid-1",
        code: "XYZ",
        name: "Água",
        quantity: 3,
        unitPrice: 250,
      }),
    );

    assert.equal(original.length, 0);
    assert.equal(next.length, 1);
    assert.equal(next[0].itemId, "uuid-1");
    assert.equal(next[0].code, "XYZ");
    assert.equal(next[0].name, "Água");
    assert.equal(next[0].quantity, 3);
    assert.equal(next[0].unitPrice, 250);
  });
});

describe("cartTotals", () => {
  test("carrinho vazio", () => {
    assert.deepEqual(cartTotals([]), {
      count: 0,
      units: 0,
      totalCents: 0,
    });
  });

  test("soma linhas sem merge e arredonda unitPrice * quantity", () => {
    const lines: CartLine[] = [
      {
        key: "a",
        itemId: "1",
        code: "A",
        name: "A",
        quantity: 2,
        unitPrice: 899,
      },
      {
        key: "b",
        itemId: "1",
        code: "A",
        name: "A",
        quantity: 1.5,
        unitPrice: 250,
      },
    ];

    assert.deepEqual(cartTotals(lines), {
      count: 2,
      units: 3.5,
      totalCents: Math.round(899 * 2) + Math.round(250 * 1.5),
    });
  });
});
