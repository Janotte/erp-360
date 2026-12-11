import { useEffect, useRef } from "react";

export type PdvCloseMethod = "default" | "cash" | "pix" | "card";

export type UsePdvKeysOptions = {
  /** Quando true, não despacha ações PDV; preventDefault das F-keys continua. */
  modalOpen: boolean;
  saleOpen: boolean;
  onOpenSale: () => void;
  onPriceLookup: () => void;
  onPaf: () => void;
  onMenu: () => void;
  onCloseAttempt: (method: PdvCloseMethod) => void;
  /** F8 — abre desconto; não fecha a venda. */
  onDiscount: () => void;
};

const F_KEYS = new Set([
  "F2",
  "F3",
  "F5",
  "F6",
  "F7",
  "F8",
  "F9",
  "F10",
  "F11",
  "F12",
]);

/**
 * Captura F2–F12 no document. Com modal aberto, ainda faz preventDefault
 * (evita reload etc.), mas não despacha ações PDV — modais usam listeners próprios.
 */
export function usePdvKeys(options: UsePdvKeysOptions): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!F_KEYS.has(event.key)) {
        return;
      }

      // Always block browser defaults (e.g. F5 reload) for PDV F-keys.
      event.preventDefault();

      const current = optionsRef.current;
      if (current.modalOpen) {
        // Modal-internal handlers (e.g. F3 confirm) use their own listeners.
        return;
      }

      if (event.key === "F11" || event.key === "F12") {
        return;
      }

      if (event.key === "F5") {
        current.onPriceLookup();
        return;
      }

      if (!current.saleOpen) {
        switch (event.key) {
          case "F2":
            current.onOpenSale();
            return;
          case "F9":
            current.onPaf();
            return;
          case "F10":
            current.onMenu();
            return;
          default:
            return;
        }
      }

      switch (event.key) {
        case "F3":
          current.onCloseAttempt("default");
          return;
        case "F6":
          current.onCloseAttempt("pix");
          return;
        case "F7":
          current.onCloseAttempt("cash");
          return;
        case "F8":
          current.onDiscount();
          return;
        case "F9":
          current.onCloseAttempt("card");
          return;
        case "F10":
          current.onMenu();
          return;
        default:
          return;
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
}
