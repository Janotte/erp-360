import { useEffect, useRef, useState } from "react";

import type { PdvCloseMethod } from "../usePdvKeys";
import { useDialogOpen } from "./useDialogOpen";

type ConfirmCloseModalProps = {
  open: boolean;
  method: PdvCloseMethod | null;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
};

const METHOD_LABEL: Record<PdvCloseMethod, string> = {
  default: "Fecha cupom",
  cash: "Dinheiro",
  pix: "PIX",
  card: "Cartão",
  discount: "Desconto",
};

export function ConfirmCloseModal({
  open,
  method,
  onClose,
  onConfirm,
}: ConfirmCloseModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(
    dialogRef,
    open,
    onClose,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stateRef = useRef({ busy, onClose, onConfirm });
  stateRef.current = { busy, onClose, onConfirm };

  useEffect(() => {
    if (!open) {
      return;
    }
    setBusy(false);
    setError(null);
  }, [open]);

  async function confirm() {
    const current = stateRef.current;
    if (current.busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await current.onConfirm();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Falha ao fechar a venda.",
      );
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
        if (!stateRef.current.busy) {
          stateRef.current.onClose();
        }
        return;
      }
      if (event.key === "F3" || event.key === "Enter") {
        event.preventDefault();
        void confirm();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const title = method ? METHOD_LABEL[method] : "Fechamento";

  return (
    <dialog
      ref={dialogRef}
      className="pdv-dialog"
      onClose={onDialogClose}
      onCancel={onDialogCancel}
    >
      <header className="pdv-dialog__header">
        <h2>Confirmar fechamento</h2>
        <button
          type="button"
          className="pdv-dialog__ghost"
          onClick={onClose}
          disabled={busy}
        >
          ESC · Cancelar
        </button>
      </header>
      <p className="pdv-dialog__hint">
        Ação: <strong>{title}</strong>. Assina e enfileira a NFC-e no runtime
        local (DANFE, estoque e desconto completo no plano 05).
      </p>
      {error ? <p className="pdv-dialog__error">{error}</p> : null}
      <footer className="pdv-dialog__actions">
        <button
          type="button"
          className="pdv-dialog__ghost"
          onClick={onClose}
          disabled={busy}
        >
          Cancelar
        </button>
        <button
          type="button"
          className="pdv-dialog__primary"
          onClick={() => void confirm()}
          disabled={busy}
        >
          {busy ? "Fechando…" : "Confirmar (F3)"}
        </button>
      </footer>
    </dialog>
  );
}
