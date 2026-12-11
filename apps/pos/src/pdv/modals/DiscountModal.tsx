import { useEffect, useRef, useState } from "react";

import { formatMoney } from "../format";
import { useDialogOpen } from "./useDialogOpen";

type DiscountModalProps = {
  open: boolean;
  itemsTotalCents: number;
  initialDiscountCents: number;
  onClose: () => void;
  onConfirm: (discountCents: number) => void;
};

/** Aceita 0 (inclui vazio) e valores positivos em centavos. */
function parseDiscountToCents(raw: string): number | null {
  const trimmed = raw.trim().replace(/\s/g, "");
  if (!trimmed) {
    return 0;
  }

  let normalized = trimmed;
  if (trimmed.includes(",")) {
    normalized = trimmed.replace(/\./g, "").replace(",", ".");
  }

  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }

  return Math.round(value * 100);
}

export function DiscountModal({
  open,
  itemsTotalCents,
  initialDiscountCents,
  onClose,
  onConfirm,
}: DiscountModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(
    dialogRef,
    open,
    onClose,
  );
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const stateRef = useRef({
    amount,
    itemsTotalCents,
    onClose,
    onConfirm,
  });
  stateRef.current = { amount, itemsTotalCents, onClose, onConfirm };

  useEffect(() => {
    if (!open) {
      return;
    }
    setAmount(
      initialDiscountCents > 0
        ? (initialDiscountCents / 100).toLocaleString("pt-BR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
        : "",
    );
    setError(null);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, initialDiscountCents]);

  function confirm() {
    const current = stateRef.current;
    const cents = parseDiscountToCents(current.amount);
    if (cents == null) {
      setError("Informe um valor válido (R$).");
      return;
    }
    if (cents > current.itemsTotalCents) {
      setError(
        `Desconto não pode ser maior que o total (${formatMoney(current.itemsTotalCents)}).`,
      );
      return;
    }

    current.onConfirm(cents);
    current.onClose();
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
        confirm();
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
        <h2>Desconto na venda</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Cancelar
        </button>
      </header>

      <p className="pdv-dialog__hint">
        Total dos itens: <strong>{formatMoney(itemsTotalCents)}</strong>
      </p>

      <label className="pdv-dialog__field">
        Valor do desconto (R$)
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="0,00"
        />
      </label>

      {error ? <p className="pdv-dialog__error">{error}</p> : null}

      <footer className="pdv-dialog__actions">
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className="pdv-dialog__primary"
          onClick={() => confirm()}
        >
          F3 · Confirmar
        </button>
      </footer>
    </dialog>
  );
}
