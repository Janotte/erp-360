/**
 * Reparte o plano quando o total da ordem muda.
 * Não mexe nas parcelas se o total continua o mesmo: o valor digitado fica.
 */
export function paymentAmountsForTotalChange(
  amounts: number[],
  previousTotal: number | null,
  nextTotal: number,
): number[] | null {
  if (previousTotal === null || previousTotal === nextTotal) return null;
  return fitPaymentAmounts(amounts, nextTotal);
}

function fitPaymentAmounts(amounts: number[], total: number): number[] | null {
  if (amounts.length === 0) return null;

  let next: number[] | null = null;
  if (amounts.length === 1) {
    if (amounts[0] !== total) next = [Math.max(0, total)];
  } else {
    const allocated = amounts.reduce((sum, value) => sum + value, 0);
    if (allocated > total && allocated > 0) {
      const scaled = amounts.map((amount) => Math.floor((amount * total) / allocated));
      const head = scaled.slice(0, -1).reduce((sum, value) => sum + value, 0);
      scaled[scaled.length - 1] = Math.max(0, total - head);
      next = scaled;
    }
  }
  if (!next) return null;
  if (next.every((amount, index) => amount === amounts[index])) return null;
  return next;
}
