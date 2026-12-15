import { useEffect, useRef, useState } from "react";

import {
  closeCashSession,
  fetchCashSession,
  type CashSessionView,
} from "../localApi";
import { openNonFiscalPreview } from "../nonFiscalReceipt";
import { PaperWidthField } from "../PaperWidthField";
import { useDialogOpen } from "./useDialogOpen";
import { CashSummaryLines } from "./CashSummaryModal";

type CloseCashModalProps = {
  open: boolean;
  onClose: () => void;
  onMessage: (message: string, isError?: boolean) => void;
};

export function CloseCashModal({ open, onClose, onMessage }: CloseCashModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(dialogRef, open, onClose);
  const [session, setSession] = useState<CashSessionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stateRef = useRef({ busy, onClose, onMessage });
  stateRef.current = { busy, onClose, onMessage };

  useEffect(() => {
    if (!open) return;
    setError(null);
    setBusy(false);
    setSession(null);
    void fetchCashSession()
      .then((result) => setSession(result.session))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Falha ao ler o caixa.");
      });
  }, [open]);

  async function confirm() {
    const current = stateRef.current;
    if (current.busy) return;
    setBusy(true);
    setError(null);
    try {
      const closed = await closeCashSession();
      try {
        openNonFiscalPreview(closed.receipt);
      } catch (printError) {
        current.onMessage(
          printError instanceof Error
            ? `Caixa fechado. ${printError.message}`
            : "Caixa fechado.",
          printError instanceof Error,
        );
        current.onClose();
        return;
      }
      current.onMessage("Caixa fechado.");
      current.onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao fechar o caixa.");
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

  const canClose = Boolean(session && session.reconciledAt);

  return (
    <dialog
      ref={dialogRef}
      className="pdv-dialog"
      onClose={onDialogClose}
      onCancel={onDialogCancel}
    >
      <header className="pdv-dialog__header">
        <h2>Fechamento de caixa</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Voltar
        </button>
      </header>
      {!session ? <p>Abra o caixa antes de fechar.</p> : null}
      {session && !session.reconciledAt ? (
        <p>Confira o dinheiro contado antes de fechar a sessão.</p>
      ) : null}
      {session ? (
        <CashSummaryLines
          openingAmount={session.openingAmount}
          summary={session.summary}
          countedAmount={session.countedAmount}
          differenceAmount={session.differenceAmount}
        />
      ) : null}
      <PaperWidthField />
      {error ? <p className="pdv-dialog__error">{error}</p> : null}
      <footer className="pdv-dialog__actions">
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className="pdv-dialog__primary"
          disabled={busy || !canClose}
          onClick={() => void confirm()}
        >
          {busy ? "Fechando…" : "F3 · Fechar caixa"}
        </button>
      </footer>
    </dialog>
  );
}
