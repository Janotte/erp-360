export type PdvFooterAction =
  | "F2"
  | "F3"
  | "F5"
  | "F6"
  | "F7"
  | "F8"
  | "F9"
  | "F10"
  | "F11"
  | "F12";

type FooterButton = {
  key: PdvFooterAction;
  label: string;
  disabled?: boolean;
  reserved?: boolean;
};

type PdvFooterProps = {
  saleOpen: boolean;
  onAction: (key: PdvFooterAction) => void;
  /** Quando definido, exibe atalho de reimpressão da última DANFE. */
  onReprintDanfe?: () => void;
};

const IDLE_BUTTONS: FooterButton[] = [
  { key: "F2", label: "Abre NFC-e" },
  { key: "F5", label: "Consulta preço" },
  { key: "F9", label: "Menu fiscal" },
  { key: "F10", label: "Menu" },
  {
    key: "F11",
    label: "Importa orçamento",
    disabled: true,
    reserved: true,
  },
  {
    key: "F12",
    label: "Importa ordem de serviço",
    disabled: true,
    reserved: true,
  },
];

const SALE_BUTTONS: FooterButton[] = [
  { key: "F3", label: "Fecha cupom" },
  { key: "F6", label: "PIX" },
  { key: "F7", label: "Dinheiro" },
  { key: "F8", label: "Desconto" },
  { key: "F9", label: "Cartão" },
  { key: "F10", label: "Menu" },
];

export function PdvFooter({
  saleOpen,
  onAction,
  onReprintDanfe,
}: PdvFooterProps) {
  const buttons = saleOpen ? SALE_BUTTONS : IDLE_BUTTONS;

  return (
    <footer className="pdv-footer">
      {buttons.map((button) => (
        <button
          key={button.key}
          type="button"
          disabled={button.disabled}
          onClick={() => onAction(button.key)}
        >
          <kbd>{button.key}</kbd>
          {button.label}
          {button.reserved ? (
            <>
              <br />
              <small>Reservado</small>
            </>
          ) : null}
        </button>
      ))}
      {onReprintDanfe ? (
        <button type="button" onClick={onReprintDanfe}>
          Reimprimir DANFE
        </button>
      ) : null}
    </footer>
  );
}
