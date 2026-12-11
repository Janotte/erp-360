import type { RefObject } from "react";

type PdvEntryProps = {
  quantity: number;
  search: string;
  message: string;
  messageError?: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  onQuantityChange: (value: number) => void;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
};

export function PdvEntry({
  quantity,
  search,
  message,
  messageError = false,
  searchRef,
  onQuantityChange,
  onSearchChange,
  onSearchSubmit,
}: PdvEntryProps) {
  return (
    <section className="pdv-entry">
      <div>
        <label htmlFor="pdv-qty">Quantidade</label>
        <div className="pdv-qty">
          <button
            type="button"
            aria-label="Diminuir"
            onClick={() => onQuantityChange(Math.max(0.001, quantity - 1))}
          >
            −
          </button>
          <input
            id="pdv-qty"
            type="number"
            min={0.001}
            step={0.001}
            value={quantity}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (!Number.isFinite(next) || next < 0.001) {
                onQuantityChange(0.001);
                return;
              }
              onQuantityChange(next);
            }}
          />
          <button
            type="button"
            aria-label="Aumentar"
            onClick={() => onQuantityChange(quantity + 1)}
          >
            +
          </button>
        </div>
      </div>
      <div className="pdv-search">
        <label htmlFor="pdv-search">
          Buscar item (código, descrição, EAN/GTIN)
        </label>
        <input
          id="pdv-search"
          ref={searchRef}
          autoFocus
          autoComplete="off"
          placeholder="Digite o código, descrição ou leia o código de barras..."
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onSearchSubmit();
            }
          }}
        />
        <div
          className={
            messageError ? "pdv-message pdv-message--error" : "pdv-message"
          }
          aria-live="polite"
        >
          {message}
        </div>
      </div>
    </section>
  );
}
