export type SearchCommand =
  | { type: "delete"; lineNumber: number }
  | { type: "add"; quantity: number | null; query: string };

const deletePattern = /^-\s*(\d+)\s*$/;
const quantityPattern = /^(\d+(?:[.,]\d+)?)\s*\*\s*(.*)$/;

/** Lê quantidade (`3 * código`) ou exclusão (`- número`) digitadas na busca. */
export function parseSearchCommand(raw: string): SearchCommand {
  const text = raw.trim();
  const deletion = deletePattern.exec(text);
  if (deletion) {
    return { type: "delete", lineNumber: Number(deletion[1]) };
  }

  const withQuantity = quantityPattern.exec(text);
  if (withQuantity) {
    const quantity = Number(withQuantity[1]!.replace(",", "."));
    return {
      type: "add",
      quantity: Number.isFinite(quantity) ? quantity : null,
      query: withQuantity[2]!.trim(),
    };
  }

  return { type: "add", quantity: null, query: text };
}
