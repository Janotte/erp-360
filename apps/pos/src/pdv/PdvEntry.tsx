import { useEffect, useRef, type RefObject } from "react";

import { formatMoney } from "./format";
import type { CatalogSearchItem } from "./localApi";

type PdvEntryProps = {
  quantity: number;
  search: string;
  message: string;
  messageError?: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  suggestions: CatalogSearchItem[];
  suggestionOpen: boolean;
  activeSuggestion: number;
  onQuantityChange: (value: number) => void;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onSuggestionMove: (direction: 1 | -1) => void;
  onSuggestionDismiss: () => void;
  onSuggestionHighlight: (index: number) => void;
  onSuggestionPick: (item: CatalogSearchItem) => void;
};

export function PdvEntry({
  quantity,
  search,
  message,
  messageError = false,
  searchRef,
  suggestions,
  suggestionOpen,
  activeSuggestion,
  onQuantityChange,
  onSearchChange,
  onSearchSubmit,
  onSuggestionMove,
  onSuggestionDismiss,
  onSuggestionHighlight,
  onSuggestionPick,
}: PdvEntryProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const listId = "pdv-suggest";
  const activeId =
    suggestionOpen && suggestions[activeSuggestion]
      ? `${listId}-${activeSuggestion}`
      : undefined;

  useEffect(() => {
    if (!suggestionOpen) return;
    const option = listRef.current?.querySelector<HTMLElement>(
      `[data-index="${activeSuggestion}"]`,
    );
    option?.scrollIntoView({ block: "nearest" });
  }, [activeSuggestion, suggestionOpen]);

  return (
    <section className="pdv-entry">
      <div className="pdv-search">
        <label htmlFor="pdv-search">
          Buscar item (código, descrição, EAN/GTIN)
        </label>
        <div className="pdv-search__field">
          <input
            id="pdv-search"
            ref={searchRef}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={suggestionOpen}
            aria-controls={listId}
            aria-activedescendant={activeId}
            autoFocus
            autoComplete="off"
            placeholder="Código, descrição, 3 * código ou -nº para excluir"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" && suggestions.length > 0) {
                event.preventDefault();
                onSuggestionMove(1);
                return;
              }
              if (event.key === "ArrowUp" && suggestions.length > 0) {
                event.preventDefault();
                onSuggestionMove(-1);
                return;
              }
              if (event.key === "Escape" && suggestionOpen) {
                event.preventDefault();
                onSuggestionDismiss();
                return;
              }
              if (event.key === "Enter") {
                event.preventDefault();
                onSearchSubmit();
              }
            }}
          />
          {suggestionOpen ? (
            <ul
              id={listId}
              ref={listRef}
              className="pdv-suggest"
              role="listbox"
              aria-label="Itens encontrados"
            >
              {suggestions.map((item, index) => {
                const selected = index === activeSuggestion;
                return (
                  <li key={item.itemId} role="presentation">
                    <button
                      id={`${listId}-${index}`}
                      type="button"
                      role="option"
                      data-index={index}
                      aria-selected={selected}
                      className={
                        selected
                          ? "pdv-suggest__option pdv-suggest__option--active"
                          : "pdv-suggest__option"
                      }
                      onMouseEnter={() => onSuggestionHighlight(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => onSuggestionPick(item)}
                    >
                      <span className="pdv-suggest__code">{item.code}</span>
                      <span className="pdv-suggest__name">{item.name}</span>
                      <span className="pdv-suggest__price">
                        {formatMoney(item.unitPrice)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
        <div
          className={
            messageError ? "pdv-message pdv-message--error" : "pdv-message"
          }
          aria-live="polite"
        >
          {message}
        </div>
      </div>
      <div className="pdv-qty-field">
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
    </section>
  );
}
