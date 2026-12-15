import { useEffect, useRef, useState } from "react";

import { formatMoney } from "../format";
import {
  fetchCashSession,
  type CashSessionSummary,
  type CashSessionView,
} from "../localApi";
import { meansLabelFromCode } from "../nonFiscalReceipt";
import { PaperWidthField } from "../PaperWidthField";
import { useDialogOpen } from "./useDialogOpen";

type CashSummaryModalProps = {
  open: boolean;
  onClose: () => void;
};

export function CashSummaryLines({
  openingAmount,
  summary,
  countedAmount,
  differenceAmount,
}: {
  openingAmount: number;
  summary: CashSessionSummary;
  countedAmount?: number | null;
  differenceAmount?: number | null;
}) {
  const rows = [
    ["Fundo de troco", openingAmount],
    ["Vendas em dinheiro", summary.cashSales],
    ["Suprimentos", summary.supplies],
    ["Sangrias", summary.withdraws],
    ["Saldo esperado", summary.expected],
  ] as const;
  return (
    <div className="pdv-cash-lines">
      {rows.map(([label, amount]) => (
        <p key={label} className="pdv-cash-line">
          <strong>{label}</strong>
          <span>{formatMoney(amount)}</span>
        </p>
      ))}
      {summary.byMeans
        .filter((row) => row.meansCode !== "01")
        .map((row) => (
          <p key={row.meansCode} className="pdv-cash-line">
            <strong>{meansLabelFromCode(row.meansCode)}</strong>
            <span>{formatMoney(row.amount)}</span>
          </p>
        ))}
      {countedAmount != null ? (
        <p className="pdv-cash-line">
          <strong>Valor contado</strong>
          <span>{formatMoney(countedAmount)}</span>
        </p>
      ) : null}
      {differenceAmount != null ? (
        <p className="pdv-cash-line">
          <strong>Diferença</strong>
          <span>{formatMoney(differenceAmount)}</span>
        </p>
      ) : null}
    </div>
  );
}

export function CashSummaryModal({ open, onClose }: CashSummaryModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(dialogRef, open, onClose);
  const [session, setSession] = useState<CashSessionView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSession(null);
    void fetchCashSession()
      .then((result) => setSession(result.session))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Falha ao ler o caixa.");
      });
  }, [open]);

  return (
    <dialog ref={dialogRef} className="pdv-dialog" onClose={onDialogClose} onCancel={onDialogCancel}>
      <header className="pdv-dialog__header">
        <h2>Resumo de caixa</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Fechar
        </button>
      </header>
      {error ? <p className="pdv-dialog__error">{error}</p> : null}
      {!error && session == null ? <p>Abra o caixa para ver o resumo.</p> : null}
      {session ? (
        <>
          <p>
            Sessão {String(session.number).padStart(6, "0")} · {session.operatorName}
          </p>
          <CashSummaryLines
            openingAmount={session.openingAmount}
            summary={session.summary}
            countedAmount={session.countedAmount}
            differenceAmount={session.differenceAmount}
          />
        </>
      ) : null}
      <PaperWidthField />
      <footer className="pdv-dialog__actions">
        <button type="button" className="pdv-dialog__primary" onClick={onClose}>
          ESC · Fechar
        </button>
      </footer>
    </dialog>
  );
}
