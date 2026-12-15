import { useRef } from "react";

import { useDialogOpen } from "./useDialogOpen";

export type MenuOption =
  | "openCash"
  | "supply"
  | "withdraw"
  | "cashSummary"
  | "reconcile"
  | "closeCash"
  | "reprintReceipt"
  | "reprintDanfe"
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
  { id: "openCash", label: "Abertura de caixa", hint: "Inicia a sessão e o fundo de troco" },
  { id: "supply", label: "Suprimento de caixa", hint: "Entrada de numerário" },
  { id: "withdraw", label: "Sangria de caixa", hint: "Retirada de numerário" },
  { id: "cashSummary", label: "Resumo de caixa", hint: "Posição da sessão aberta" },
  { id: "reconcile", label: "Conferência de caixa", hint: "Compara o dinheiro contado" },
  { id: "closeCash", label: "Fechamento de caixa", hint: "Encerra a sessão conferida" },
  {
    id: "reprintReceipt",
    label: "Reimprimir comprovante",
    hint: "Nova via do mesmo comprovante",
  },
  {
    id: "reprintDanfe",
    label: "Reimprimir última DANFE",
    hint: "Abre o cupom HTML da última NFC-e",
    needsReprint: true,
  },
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
