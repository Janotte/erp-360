import type { CartLine } from "./cart";
import { cartTotals } from "./cart";
import { formatMoney, formatQty } from "./format";

type PdvReceiptProps = {
  lines: CartLine[];
  selectedKey: string | null;
  discountCents?: number;
  onSelect: (key: string) => void;
};

export function PdvReceipt({
  lines,
  selectedKey,
  discountCents = 0,
  onSelect,
}: PdvReceiptProps) {
  const totals = cartTotals(lines);
  const netCents = Math.max(0, totals.totalCents - discountCents);

  return (
    <div className="pdv-left">
      <div className="pdv-receipt">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Código</th>
              <th>Descrição do item</th>
              <th className="num">Qtde</th>
              <th className="num">Vl. unitário</th>
              <th className="num">Vl. total</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => {
              const lineTotal = Math.round(line.unitPrice * line.quantity);
              return (
                <tr
                  key={line.key}
                  className={line.key === selectedKey ? "selected" : undefined}
                  onClick={() => onSelect(line.key)}
                >
                  <td>{index + 1}</td>
                  <td>{line.code}</td>
                  <td>{line.name}</td>
                  <td className="num">{formatQty(line.quantity)}</td>
                  <td className="num">{formatMoney(line.unitPrice)}</td>
                  <td className="num">
                    <b>{formatMoney(lineTotal)}</b>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="pdv-summary">
        <div>
          Itens: <b>{totals.count}</b> &nbsp; | &nbsp; Quantidade:{" "}
          <b>{formatQty(totals.units)}</b>
        </div>
        {discountCents > 0 ? (
          <>
            <div className="pdv-total">
              Subtotal
              <strong>{formatMoney(totals.totalCents)}</strong>
            </div>
            <div className="pdv-total">
              Desconto
              <strong>-{formatMoney(discountCents)}</strong>
            </div>
            <div className="pdv-total">
              Total líquido
              <strong>{formatMoney(netCents)}</strong>
            </div>
          </>
        ) : (
          <div className="pdv-total">
            Total da venda
            <strong>{formatMoney(totals.totalCents)}</strong>
          </div>
        )}
      </div>
    </div>
  );
}
