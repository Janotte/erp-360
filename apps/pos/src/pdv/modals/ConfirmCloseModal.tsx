import { useRef } from "react";

import type { PdvCloseMethod } from "../usePdvKeys";
import { useDialogOpen } from "./useDialogOpen";

type ConfirmCloseModalProps = {
  open: boolean;
  method: PdvCloseMethod | null;
  onClose: () => void;
  onConfirm: () => void;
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

  const title = method ? METHOD_LABEL[method] : "Fechamento";

  return (
    <dialog
      ref={dialogRef}
      className="pdv-dialog"
      onClose={onDialogClose}
      onCancel={onDialogCancel}
    >
      <header className="pdv-dialog__header">
        <h2>Confirmar fechamento — plano 05</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Cancelar
        </button>
      </header>
      <p className="pdv-dialog__hint">
        Ação: <strong>{title}</strong>. O fechamento fiscal completo (assinatura
        e fila) será ligado na Task 5.
      </p>
      <footer className="pdv-dialog__actions">
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className="pdv-dialog__primary"
          onClick={onConfirm}
        >
          Confirmar (stub)
        </button>
      </footer>
    </dialog>
  );
}
