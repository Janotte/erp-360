import { useEffect, useRef, useState } from "react";

import { parseAmountToCents } from "../format";
import { cashSupply } from "../localApi";
import { openNonFiscalPreview } from "../nonFiscalReceipt";
import { PaperWidthField } from "../PaperWidthField";
import { useDialogOpen } from "./useDialogOpen";

type SupplyModalProps = {
  open: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
};

export function SupplyModal({ open, onClose, onSuccess }: SupplyModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(
    dialogRef,
    open,
    onClose,
  );
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stateRef = useRef({ amount, reason, busy, onClose, onSuccess });
  stateRef.current = { amount, reason, busy, onClose, onSuccess };

  useEffect(() => {
    if (!open) {
      return;
    }
    setAmount("");
    setReason("");
    setError(null);
    setBusy(false);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  async function confirm() {
    const current = stateRef.current;
    if (current.busy) {
      return;
    }
    const cents = parseAmountToCents(current.amount);
    const motive = current.reason.trim();
    if (cents == null) {
      setError("Informe um valor válido maior que zero.");
      return;
    }
    if (!motive) {
      setError("Informe o motivo do suprimento.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const saved = await cashSupply(cents, motive);
      try {
        openNonFiscalPreview(saved.receipt);
      } catch (printError) {
        current.onSuccess(
          printError instanceof Error
            ? `Suprimento registrado. ${printError.message}`
            : "Suprimento registrado.",
        );
        current.onClose();
        return;
      }
      current.onSuccess("Suprimento registrado.");
      current.onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Falha ao registrar suprimento.",
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!open) {
      return;
    }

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
    <dialog
      ref={dialogRef}
      className="pdv-dialog"
      onClose={onDialogClose}
      onCancel={onDialogCancel}
    >
      <header className="pdv-dialog__header">
        <h2>Suprimento de caixa</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Cancelar
        </button>
      </header>

      <label className="pdv-dialog__field">
        Valor do reforço
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="0,00"
          disabled={busy}
        />
      </label>

      <label className="pdv-dialog__field">
        Motivo
        <input
          type="text"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Reforço de troco"
          disabled={busy}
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
          disabled={busy}
          onClick={() => void confirm()}
        >
          {busy ? "Salvando…" : "F3 · Confirmar"}
        </button>
      </footer>
    </dialog>
  );
}
