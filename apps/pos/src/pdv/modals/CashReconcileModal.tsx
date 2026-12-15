import { useEffect, useRef, useState } from "react";

import { formatMoney } from "../format";
import {
  fetchCashSession,
  reconcileCashSession,
  type CashSessionView,
} from "../localApi";
import { openNonFiscalPreview, parseNonNegativeCents } from "../nonFiscalReceipt";
import { PaperWidthField } from "../PaperWidthField";
import { useDialogOpen } from "./useDialogOpen";
import { CashSummaryLines } from "./CashSummaryModal";

type CashReconcileModalProps = {
  open: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
};

export function CashReconcileModal({
  open,
  onClose,
  onSuccess,
}: CashReconcileModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(dialogRef, open, onClose);
  const [session, setSession] = useState<CashSessionView | null>(null);
  const [counted, setCounted] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stateRef = useRef({ counted, busy, onClose, onSuccess });
  stateRef.current = { counted, busy, onClose, onSuccess };

  useEffect(() => {
    if (!open) return;
    setCounted("");
    setError(null);
    setBusy(false);
    setSession(null);
    void fetchCashSession()
      .then((result) => {
        setSession(result.session);
        if (result.session?.countedAmount != null) {
          setCounted((result.session.countedAmount / 100).toFixed(2).replace(".", ","));
        }
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Falha ao ler o caixa.");
      });
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  async function confirm() {
    const current = stateRef.current;
    if (current.busy) return;
    const cents = parseNonNegativeCents(current.counted);
    if (cents == null) {
      setError("Informe o valor contado. Use 0,00 se o caixa estiver vazio.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await reconcileCashSession(cents);
      try {
        openNonFiscalPreview(saved.receipt);
      } catch (printError) {
        current.onSuccess(
          printError instanceof Error
            ? `Conferência registrada. ${printError.message}`
            : "Conferência registrada.",
        );
        current.onClose();
        return;
      }
      current.onSuccess(
        `Conferência registrada. Diferença ${formatMoney(saved.differenceAmount)}.`,
      );
      current.onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao conferir o caixa.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        stateRef.current.onClose();
        return;
      }
      if (event.key === "F3") {
        event.preventDefault();
        void confirm();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <dialog ref={dialogRef} className="pdv-dialog" onClose={onDialogClose} onCancel={onDialogCancel}>
      <header className="pdv-dialog__header">
        <h2>Conferência de caixa</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Cancelar
        </button>
      </header>
      {!session ? <p>Abra o caixa antes de conferir.</p> : null}
      {session ? (
        <CashSummaryLines
          openingAmount={session.openingAmount}
          summary={session.summary}
        />
      ) : null}
      <label className="pdv-dialog__field">
        Valor contado em dinheiro
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          value={counted}
          onChange={(event) => setCounted(event.target.value)}
          placeholder="0,00"
          disabled={busy || !session}
        />
      </label>
      <PaperWidthField />
      {error ? <p className="pdv-dialog__error">{error}</p> : null}
      <footer className="pdv-dialog__actions">
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className="pdv-dialog__primary"
          disabled={busy || !session}
          onClick={() => void confirm()}
        >
          {busy ? "Salvando…" : "F3 · Confirmar"}
        </button>
      </footer>
    </dialog>
  );
}
