import { useEffect, useRef, useState } from "react";

import { useDialogOpen } from "./useDialogOpen";

const STORAGE_KEY = "pos.paymentMethods";

export type PosPaymentMethod = {
  id: string;
  active: boolean;
  description: string;
  means: string;
  generateReceivable: boolean;
  days: number;
  shortcut: string;
};

const DEFAULT_METHODS: PosPaymentMethod[] = [
  {
    id: "cash",
    active: true,
    description: "Dinheiro",
    means: "01",
    generateReceivable: false,
    days: 0,
    shortcut: "F7",
  },
  {
    id: "pix",
    active: true,
    description: "PIX",
    means: "20",
    generateReceivable: false,
    days: 0,
    shortcut: "F6",
  },
  {
    id: "card",
    active: true,
    description: "Cartão",
    means: "03",
    generateReceivable: false,
    days: 0,
    shortcut: "F9",
  },
];

const TPAG_OPTIONS = [
  { value: "01", label: "01 — Dinheiro" },
  { value: "03", label: "03 — Cartão de crédito" },
  { value: "04", label: "04 — Cartão de débito" },
  { value: "17", label: "17 — Pagamento imediato (PIX estático)" },
  { value: "20", label: "20 — PIX" },
  { value: "99", label: "99 — Outros" },
];

export function loadPosPaymentMethods(): PosPaymentMethod[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return DEFAULT_METHODS.map((row) => ({ ...row }));
    }
    const parsed = JSON.parse(raw) as PosPaymentMethod[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return DEFAULT_METHODS.map((row) => ({ ...row }));
    }
    return parsed.map((row) => ({
      id: String(row.id),
      active: Boolean(row.active),
      description: String(row.description ?? ""),
      means: String(row.means ?? "01"),
      generateReceivable: Boolean(row.generateReceivable),
      days: Number.isFinite(Number(row.days)) ? Number(row.days) : 0,
      shortcut: String(row.shortcut ?? ""),
    }));
  } catch {
    return DEFAULT_METHODS.map((row) => ({ ...row }));
  }
}

function newId(): string {
  return `pm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

type PaymentMethodsModalProps = {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
};

export function PaymentMethodsModal({
  open,
  onClose,
  onSaved,
}: PaymentMethodsModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(
    dialogRef,
    open,
    onClose,
  );
  const [rows, setRows] = useState<PosPaymentMethod[]>(() => loadPosPaymentMethods());
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setRows(loadPosPaymentMethods());
    setMessage(null);
  }, [open]);

  function updateRow(id: string, patch: Partial<PosPaymentMethod>) {
    setRows((current) =>
      current.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }

  function addRow() {
    setRows((current) => [
      ...current,
      {
        id: newId(),
        active: true,
        description: "",
        means: "99",
        generateReceivable: false,
        days: 0,
        shortcut: "",
      },
    ]);
  }

  function removeRow(id: string) {
    setRows((current) => current.filter((row) => row.id !== id));
  }

  function save() {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
    setMessage("Formas salvas localmente.");
    onSaved("Formas de pagamento salvas localmente.");
  }

  return (
    <dialog
      ref={dialogRef}
      className="pdv-dialog pdv-dialog--xl"
      onClose={onDialogClose}
      onCancel={onDialogCancel}
    >
      <header className="pdv-dialog__header">
        <h2>Formas de pagamento</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Voltar
        </button>
      </header>

      <div className="pdv-pay-table-wrap">
        <table className="pdv-pay-table">
          <thead>
            <tr>
              <th>Ativo</th>
              <th>Descrição</th>
              <th>Meio (tPag)</th>
              <th>Gera receber</th>
              <th>Dias</th>
              <th>Atalho</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  <input
                    type="checkbox"
                    checked={row.active}
                    onChange={(event) =>
                      updateRow(row.id, { active: event.target.checked })
                    }
                    aria-label={`Ativo ${row.description || row.id}`}
                  />
                </td>
                <td>
                  <input
                    type="text"
                    value={row.description}
                    onChange={(event) =>
                      updateRow(row.id, { description: event.target.value })
                    }
                  />
                </td>
                <td>
                  <select
                    value={row.means}
                    onChange={(event) =>
                      updateRow(row.id, { means: event.target.value })
                    }
                  >
                    {TPAG_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="checkbox"
                    checked={row.generateReceivable}
                    onChange={(event) =>
                      updateRow(row.id, {
                        generateReceivable: event.target.checked,
                      })
                    }
                    aria-label={`Gera receber ${row.description || row.id}`}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    value={row.days}
                    onChange={(event) =>
                      updateRow(row.id, {
                        days: Number(event.target.value) || 0,
                      })
                    }
                  />
                </td>
                <td>
                  <input
                    type="text"
                    value={row.shortcut}
                    onChange={(event) =>
                      updateRow(row.id, { shortcut: event.target.value })
                    }
                    placeholder="F6"
                  />
                </td>
                <td>
                  <button
                    type="button"
                    className="pdv-dialog__ghost"
                    onClick={() => removeRow(row.id)}
                  >
                    Remover
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {message ? <p className="pdv-dialog__hint">{message}</p> : null}

      <footer className="pdv-dialog__actions">
        <button type="button" className="pdv-dialog__ghost" onClick={addRow}>
          Adicionar forma
        </button>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          Fechar
        </button>
        <button type="button" className="pdv-dialog__primary" onClick={save}>
          Salvar
        </button>
      </footer>
    </dialog>
  );
}
