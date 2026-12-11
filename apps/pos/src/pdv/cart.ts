export type CartLine = {
  key: string;
  itemId: string;
  code: string;
  name: string;
  quantity: number;
  unitPrice: number; // centavos
};

/**
 * Appends a new cart line with a unique key.
 * Does not merge quantities by itemId — each call pushes a new line.
 */
export function addCartLine(
  lines: CartLine[],
  input: Omit<CartLine, "key">,
): CartLine[] {
  const key =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `line-${lines.length + 1}-${Date.now()}`;

  return [...lines, { ...input, key }];
}

export function cartTotals(lines: CartLine[]): {
  count: number;
  units: number;
  totalCents: number;
} {
  let units = 0;
  let totalCents = 0;

  for (const line of lines) {
    units += line.quantity;
    totalCents += Math.round(line.unitPrice * line.quantity);
  }

  return {
    count: lines.length,
    units,
    totalCents,
  };
}
