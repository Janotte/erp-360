import { useEffect, useRef } from "react";

import { formatQty } from "../format";
import { useDialogOpen } from "./useDialogOpen";

export type RemovalLine = {
  key: string;
  number: number;
  code: string;
  name: string;
  quantity: number;
};

type RemoveLineModalProps = {
  open: boolean;
  line: RemovalLine | null;
  onClose: () => void;
  onConfirm: () => void;
};

export function RemoveLineModal({
  open,
  line,
  onClose,
  onConfirm,
}: RemoveLineModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(
    dialogRef,
    open,
    onClose,
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    dialogRef.current
      ?.querySelector<HTMLButtonElement>(".pdv-dialog__primary")
      ?.focus();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="pdv-dialog"
      onClose={onDialogClose}
      onCancel={onDialogCancel}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !line) {
          return;
        }
        event.preventDefault();
        onConfirm();
      }}
    >
      <header className="pdv-dialog__header">
        <h2>Excluir item</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Cancelar
        </button>
      </header>
      {line ? (
        <p className="pdv-dialog__hint">
          Excluir o item <strong>{line.number}</strong>, {line.code} —{" "}
          {line.name} ({formatQty(line.quantity)})?
        </p>
      ) : (
        <p className="pdv-dialog__hint">Nenhum item selecionado para exclusão.</p>
      )}
      <footer className="pdv-dialog__actions">
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className="pdv-dialog__primary"
          autoFocus
          onClick={onConfirm}
          disabled={!line}
        >
          Excluir (Enter)
        </button>
      </footer>
    </dialog>
  );
}
