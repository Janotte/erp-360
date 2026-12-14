import { useRef } from "react";

import { useDialogOpen } from "./useDialogOpen";

export type MenuOption =
  | "reprintDanfe"
  | "supply"
  | "withdraw"
  | "closeCash"
  | "paymentMethods"
  | "settings";

type MenuModalProps = {
  open: boolean;
  onClose: () => void;
  onSelect: (option: MenuOption) => void;
  reprintEnabled?: boolean;
};

const OPTIONS: {
  id: MenuOption;
  label: string;
  hint: string;
  needsReprint?: boolean;
}[] = [
  {
    id: "reprintDanfe",
    label: "Reimprimir última DANFE",
    hint: "Abre o cupom HTML da última NFC-e",
    needsReprint: true,
  },
  { id: "supply", label: "Suprimento", hint: "Reforço de caixa" },
  { id: "withdraw", label: "Sangria", hint: "Retirada de caixa" },
  { id: "closeCash", label: "Fechamento", hint: "Resumo de movimentos" },
  {
    id: "paymentMethods",
    label: "Formas de pagamento",
    hint: "Configuração local do PDV",
  },
  {
    id: "settings",
    label: "Configuração / A1",
    hint: "Usuário, código do caixa e certificado",
  },
];

export function MenuModal({
  open,
  onClose,
  onSelect,
  reprintEnabled = false,
}: MenuModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(
    dialogRef,
    open,
    onClose,
  );

  return (
    <dialog
      ref={dialogRef}
      className="pdv-dialog"
      onClose={onDialogClose}
      onCancel={onDialogCancel}
    >
      <header className="pdv-dialog__header">
        <h2>Menu</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Voltar
        </button>
      </header>

      <ul className="pdv-menu-list">
        {OPTIONS.map((option) => {
          const disabled = Boolean(option.needsReprint && !reprintEnabled);
          return (
            <li key={option.id}>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  onSelect(option.id);
                }}
              >
                <strong>{option.label}</strong>
                <span>
                  {disabled
                    ? "Nenhuma NFC-e fechada nesta sessão"
                    : option.hint}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </dialog>
  );
}
