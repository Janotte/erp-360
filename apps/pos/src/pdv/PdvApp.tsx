import { useEffect, useRef, useState } from "react";

import { addCartLine, type CartLine } from "./cart";
import {
  catalogSearch,
  getConfig,
  health,
  type CatalogSearchItem,
} from "./localApi";
import { formatMoney } from "./format";
import { PdvEntry } from "./PdvEntry";
import { PdvFooter, type PdvFooterAction } from "./PdvFooter";
import { PdvHeader } from "./PdvHeader";
import { PdvProductPanel, type ProductPanelView } from "./PdvProductPanel";
import { PdvReceipt } from "./PdvReceipt";
import "./pdv.css";

const DEFAULT_MESSAGE = "Enter para adicionar • F5 para consultar preço";

function pickCatalogItem(
  query: string,
  results: CatalogSearchItem[],
): CatalogSearchItem | null {
  if (results.length === 0) {
    return null;
  }

  const normalized = query.trim().toLowerCase();
  const exact = results.find(
    (item) =>
      item.code.toLowerCase() === normalized ||
      (item.barcode != null && item.barcode.toLowerCase() === normalized),
  );

  return exact ?? results[0] ?? null;
}

function toPanelView(
  item: CatalogSearchItem | CartLine,
): ProductPanelView {
  if ("barcode" in item) {
    return {
      code: item.code,
      barcode: item.barcode,
      name: item.name,
      unitPrice: item.unitPrice,
    };
  }

  return {
    code: item.code,
    name: item.name,
    unitPrice: item.unitPrice,
  };
}

export function PdvApp() {
  const searchRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [lines, setLines] = useState<CartLine[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [consulted, setConsulted] = useState<CatalogSearchItem | null>(null);
  const [saleOpen, setSaleOpen] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [messageError, setMessageError] = useState(false);
  const [dialogTitle, setDialogTitle] = useState("");
  const [dialogBody, setDialogBody] = useState("");

  const [runtimeHealth, setRuntimeHealth] = useState<
    "checking" | "online" | "offline"
  >("checking");
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [series, setSeries] = useState<number | null>(null);
  const [storeLabel, setStoreLabel] = useState("Loja");
  const [clock, setClock] = useState(() =>
    new Date().toLocaleString("pt-BR"),
  );

  useEffect(() => {
    const tick = window.setInterval(() => {
      setClock(new Date().toLocaleString("pt-BR"));
    }, 1_000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function refreshHealth() {
      try {
        await health();
        if (!cancelled) {
          setRuntimeHealth("online");
        }
      } catch {
        if (!cancelled) {
          setRuntimeHealth("offline");
        }
      }
    }

    void refreshHealth();
    const timer = window.setInterval(() => void refreshHealth(), 3_000);

    void getConfig()
      .then((config) => {
        if (cancelled) {
          return;
        }
        setDeviceId(config.deviceId);
        setSeries(config.series);
        if (config.cloudBaseUrl) {
          try {
            const host = new URL(config.cloudBaseUrl).hostname;
            setStoreLabel(host || "Loja");
          } catch {
            setStoreLabel("Loja");
          }
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const selectedLine =
    selectedKey != null
      ? (lines.find((line) => line.key === selectedKey) ?? null)
      : null;

  const panelProduct: ProductPanelView | null = consulted
    ? toPanelView(consulted)
    : selectedLine
      ? toPanelView(selectedLine)
      : null;

  function showMessage(text: string, isError = false) {
    setMessage(text);
    setMessageError(isError);
  }

  function focusSearch() {
    window.requestAnimationFrame(() => {
      searchRef.current?.focus();
    });
  }

  function openPlaceholder(title: string, body = "Em breve.") {
    setDialogTitle(title);
    setDialogBody(body);
    dialogRef.current?.showModal();
  }

  async function resolveSearchItem(): Promise<CatalogSearchItem | null> {
    const query = search.trim();
    if (!query) {
      showMessage("Digite um código ou descrição para continuar.", true);
      focusSearch();
      return null;
    }

    try {
      const results = await catalogSearch(query);
      const item = pickCatalogItem(query, results);
      if (!item) {
        showMessage("Produto não encontrado.", true);
        focusSearch();
        return null;
      }
      return item;
    } catch (error) {
      showMessage(
        error instanceof Error
          ? error.message
          : "Falha ao consultar o catálogo.",
        true,
      );
      focusSearch();
      return null;
    }
  }

  async function handleSearchSubmit() {
    if (!saleOpen) {
      showMessage("Pressione F2 para abrir a NFC-e.", true);
      return;
    }

    const item = await resolveSearchItem();
    if (!item) {
      return;
    }

    const qty = Number.isFinite(quantity) && quantity >= 0.001 ? quantity : 1;
    const next = addCartLine(lines, {
      itemId: item.itemId,
      code: item.code,
      name: item.name,
      quantity: qty,
      unitPrice: item.unitPrice,
    });
    const added = next[next.length - 1]!;
    setLines(next);
    setSelectedKey(added.key);
    setConsulted(null);
    setSearch("");
    setQuantity(1);
    showMessage("Item adicionado.");
    focusSearch();
  }

  async function handlePriceLookup() {
    const item = await resolveSearchItem();
    if (!item) {
      return;
    }

    setConsulted(item);
    showMessage(
      `Consulta: ${formatMoney(item.unitPrice)} — item não adicionado.`,
    );
    focusSearch();
  }

  function handleOpenSale() {
    setSaleOpen(true);
    setLines([]);
    setSelectedKey(null);
    setConsulted(null);
    setSearch("");
    setQuantity(1);
    showMessage("NFC-e aberta. Informe os itens.");
    focusSearch();
  }

  function handleAction(key: PdvFooterAction) {
    switch (key) {
      case "F2":
        handleOpenSale();
        return;
      case "F5":
        void handlePriceLookup();
        return;
      case "F3":
        showMessage("Fecha cupom — em breve.");
        openPlaceholder("Fecha cupom", "Em breve.");
        return;
      case "F6":
        showMessage("Pagamento em dinheiro — em breve.");
        openPlaceholder("Dinheiro", "Em breve.");
        return;
      case "F7":
        showMessage("Pagamento PIX — em breve.");
        openPlaceholder("PIX", "Em breve.");
        return;
      case "F8":
        showMessage("Desconto — em breve.");
        openPlaceholder("Desconto", "Em breve.");
        return;
      case "F9":
        if (saleOpen) {
          showMessage("Pagamento no cartão — em breve.");
          openPlaceholder("Cartão", "Em breve.");
        } else {
          showMessage("Menu fiscal — em breve.");
          openPlaceholder("Menu fiscal", "Em breve.");
        }
        return;
      case "F10":
        showMessage("Menu — em breve.");
        openPlaceholder("Menu", "Em breve.");
        return;
      default:
        return;
    }
  }

  const keyHandlerRef = useRef({
    saleOpen,
    handleAction,
    handlePriceLookup,
  });
  keyHandlerRef.current = { saleOpen, handleAction, handlePriceLookup };

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (dialogRef.current?.open) {
        return;
      }

      const key = event.key;
      if (
        key !== "F2" &&
        key !== "F3" &&
        key !== "F5" &&
        key !== "F6" &&
        key !== "F7" &&
        key !== "F8" &&
        key !== "F9" &&
        key !== "F10" &&
        key !== "F11" &&
        key !== "F12"
      ) {
        return;
      }

      event.preventDefault();

      if (key === "F11" || key === "F12") {
        return;
      }

      const current = keyHandlerRef.current;

      if (
        !current.saleOpen &&
        (key === "F3" || key === "F6" || key === "F7" || key === "F8")
      ) {
        return;
      }

      if (current.saleOpen && key === "F2") {
        return;
      }

      // Em venda, F5 continua consultando preço (mesmo fora do rodapé).
      if (key === "F5") {
        void current.handlePriceLookup();
        return;
      }

      current.handleAction(key);
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="pdv-app">
      <PdvHeader
        storeLabel={storeLabel}
        health={runtimeHealth}
        deviceId={deviceId}
        series={series}
        clock={clock}
      />
      <main className="pdv-main">
        <PdvEntry
          quantity={quantity}
          search={search}
          message={message}
          messageError={messageError}
          searchRef={searchRef}
          onQuantityChange={setQuantity}
          onSearchChange={setSearch}
          onSearchSubmit={() => void handleSearchSubmit()}
        />
        <section className="pdv-body">
          <PdvReceipt
            lines={lines}
            selectedKey={selectedKey}
            onSelect={(key) => {
              setSelectedKey(key);
              setConsulted(null);
            }}
          />
          <PdvProductPanel product={panelProduct} />
        </section>
      </main>
      <PdvFooter saleOpen={saleOpen} onAction={handleAction} />
      <dialog
        ref={dialogRef}
        className="pdv-dialog"
        onClose={() => focusSearch()}
      >
        <h2>{dialogTitle}</h2>
        <p>{dialogBody}</p>
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Fechar
        </button>
      </dialog>
    </div>
  );
}
