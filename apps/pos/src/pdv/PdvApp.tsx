import { useEffect, useRef, useState } from "react";

import { addCartLine, cartTotals, type CartLine } from "./cart";
import {
  catalogSearch,
  fetchSaleDanfe,
  getConfig,
  health,
  LocalApiError,
  signAndQueueSale,
  syncPush,
  syncStatus,
  vaultStatus,
  type CatalogSearchItem,
  type SyncStatus,
} from "./localApi";
import { openDanfePreview } from "./danfePreview";
import { formatMoney, formatQty } from "./format";
import { CashReconcileModal } from "./modals/CashReconcileModal";
import { CashSummaryModal } from "./modals/CashSummaryModal";
import { CloseCashModal } from "./modals/CloseCashModal";
import { OpenCashModal } from "./modals/OpenCashModal";
import { ReprintReceiptsModal } from "./modals/ReprintReceiptsModal";
import { ConfirmCloseModal } from "./modals/ConfirmCloseModal";
import { DiscountModal } from "./modals/DiscountModal";
import { MenuModal, type MenuOption } from "./modals/MenuModal";
import { PafInfoModal } from "./modals/PafInfoModal";
import {
  RemoveLineModal,
  type RemovalLine,
} from "./modals/RemoveLineModal";
import {
  loadPosPaymentMethods,
  PaymentMethodsModal,
} from "./modals/PaymentMethodsModal";
import { SettingsModal } from "./modals/SettingsModal";
import { SupplyModal } from "./modals/SupplyModal";
import { WithdrawModal } from "./modals/WithdrawModal";
import { PdvEntry } from "./PdvEntry";
import { PdvFooter, type PdvFooterAction } from "./PdvFooter";
import { PdvHeader } from "./PdvHeader";
import { PdvProductPanel, type ProductPanelView } from "./PdvProductPanel";
import { PdvReceipt } from "./PdvReceipt";
import { buildSignAndQueueBody, digitsOnly } from "./saleClose";
import { parseSearchCommand } from "./searchCommand";
import { usePdvKeys, type PdvCloseMethod } from "./usePdvKeys";
import "./pdv.css";

const DEFAULT_MESSAGE =
  "Enter adiciona • 3 * código define a quantidade • -nº exclui • F5 consulta preço";

type ModalKind =
  | null
  | "paf"
  | "menu"
  | "openCash"
  | "supply"
  | "withdraw"
  | "cashSummary"
  | "reconcile"
  | "closeCash"
  | "reprintReceipt"
  | "paymentMethods"
  | "settings"
  | "confirmClose"
  | "discount"
  | "removeLine";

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

function toPanelView(item: CatalogSearchItem | CartLine): ProductPanelView {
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

function closeMethodLabel(method: PdvCloseMethod): string {
  switch (method) {
    case "cash":
      return "Dinheiro";
    case "pix":
      return "PIX";
    case "card":
      return "Cartão";
    default:
      return "Fecha cupom";
  }
}

export function PdvApp() {
  const searchRef = useRef<HTMLInputElement>(null);

  const [lines, setLines] = useState<CartLine[]>([]);
  const [discountCents, setDiscountCents] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [consulted, setConsulted] = useState<CatalogSearchItem | null>(null);
  const [saleOpen, setSaleOpen] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [search, setSearch] = useState("");
  const [suggestions, setSuggestions] = useState<CatalogSearchItem[]>([]);
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const [suggestionsHidden, setSuggestionsHidden] = useState(false);
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [messageError, setMessageError] = useState(false);

  const [modal, setModal] = useState<ModalKind>(null);
  const [pendingRemoval, setPendingRemoval] = useState<RemovalLine | null>(
    null,
  );
  const [closeMethod, setCloseMethod] = useState<PdvCloseMethod | null>(null);
  const [lastLocalSaleId, setLastLocalSaleId] = useState<string | null>(null);
  const [lastDanfeHtml, setLastDanfeHtml] = useState<string | null>(null);

  const [runtimeHealth, setRuntimeHealth] = useState<
    "checking" | "online" | "offline"
  >("checking");
  const [outboxStatus, setOutboxStatus] = useState<SyncStatus>({
    pending: 0,
    errors: 0,
  });
  const [deviceCode, setDeviceCode] = useState<string | null>(null);
  const [series, setSeries] = useState<number | null>(null);
  const [storeLabel, setStoreLabel] = useState("Loja");
  const [clock, setClock] = useState(() =>
    new Date().toLocaleString("pt-BR"),
  );

  async function refreshOutboxStatus() {
    try {
      const status = await syncStatus();
      setOutboxStatus(status);
    } catch {
      // Mantém o último status conhecido se o runtime estiver indisponível.
    }
  }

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
        const status = await syncStatus();
        if (!cancelled) {
          setOutboxStatus(status);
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
        setDeviceCode(config.deviceCode);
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

  const searchCommand = parseSearchCommand(search);
  const suggestionQuery =
    searchCommand.type === "add" ? searchCommand.query : "";
  const suggestionOpen =
    suggestionQuery.length > 2 && suggestions.length > 0 && !suggestionsHidden;

  useEffect(() => {
    setSuggestionsHidden(false);
  }, [search]);

  useEffect(() => {
    if (suggestionQuery.length <= 2) {
      setSuggestions([]);
      setActiveSuggestion(0);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void catalogSearch(suggestionQuery)
        .then((results) => {
          if (cancelled) return;
          setSuggestions(results);
          setActiveSuggestion(0);
        })
        .catch(() => {
          if (cancelled) return;
          setSuggestions([]);
          setActiveSuggestion(0);
        });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [suggestionQuery]);

  const itemsTotalCents = cartTotals(lines).totalCents;
  const effectiveDiscountCents = Math.min(discountCents, itemsTotalCents);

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

  function closeModal() {
    setModal(null);
    setCloseMethod(null);
    focusSearch();
  }

  async function resolveSearchItem(
    query: string,
  ): Promise<CatalogSearchItem | null> {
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

  function highlightedSuggestion(): CatalogSearchItem | null {
    if (!suggestionOpen) return null;
    return suggestions[activeSuggestion] ?? suggestions[0] ?? null;
  }

  function quantityForAdd(): number | null {
    const requested =
      searchCommand.type === "add" ? searchCommand.quantity : null;
    const qty = requested != null ? requested : quantity;
    if (!Number.isFinite(qty) || qty < 0.001) {
      return null;
    }
    return qty;
  }

  function addFoundItem(item: CatalogSearchItem) {
    if (!saleOpen) {
      showMessage("Pressione F2 para abrir a NFC-e.", true);
      return;
    }

    const qty = quantityForAdd();
    if (qty == null) {
      showMessage("Informe uma quantidade maior que zero.", true);
      focusSearch();
      return;
    }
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
    setSuggestions([]);
    setSearch("");
    setQuantity(1);
    showMessage(`Item adicionado (${formatQty(qty)}).`);
    focusSearch();
  }

  function requestRemoveLine(lineNumber: number) {
    if (!saleOpen) {
      showMessage("Pressione F2 para abrir a NFC-e.", true);
      return;
    }

    const line = lineNumber >= 1 ? lines[lineNumber - 1] : undefined;
    if (!line) {
      showMessage(`Item ${lineNumber} não está no cupom.`, true);
      focusSearch();
      return;
    }

    setSelectedKey(line.key);
    setConsulted(null);
    setPendingRemoval({
      key: line.key,
      number: lineNumber,
      code: line.code,
      name: line.name,
      quantity: line.quantity,
    });
    setModal("removeLine");
  }

  function confirmRemoveLine() {
    if (!pendingRemoval) {
      return;
    }

    const index = lines.findIndex((line) => line.key === pendingRemoval.key);
    if (index < 0) {
      setPendingRemoval(null);
      closeModal();
      showMessage("Este item já não está no cupom.", true);
      return;
    }

    const next = lines.filter((line) => line.key !== pendingRemoval.key);
    const neighbor = next[index] ?? next[index - 1] ?? null;
    setLines(next);
    setSelectedKey(neighbor?.key ?? null);
    setConsulted(null);
    setSuggestions([]);
    setSearch("");
    setPendingRemoval(null);
    closeModal();
    showMessage(`Item ${pendingRemoval.number} excluído.`);
  }

  async function handleSearchSubmit() {
    if (searchCommand.type === "delete") {
      requestRemoveLine(searchCommand.lineNumber);
      return;
    }

    if (
      searchCommand.quantity != null &&
      (!Number.isFinite(searchCommand.quantity) ||
        searchCommand.quantity < 0.001)
    ) {
      showMessage("Informe uma quantidade maior que zero.", true);
      focusSearch();
      return;
    }

    const picked = highlightedSuggestion();
    if (picked) {
      addFoundItem(picked);
      return;
    }

    if (!saleOpen) {
      showMessage("Pressione F2 para abrir a NFC-e.", true);
      return;
    }

    if (!searchCommand.query) {
      showMessage("Digite um código ou descrição para continuar.", true);
      focusSearch();
      return;
    }

    const item = await resolveSearchItem(searchCommand.query);
    if (!item) {
      return;
    }

    addFoundItem(item);
  }

  async function handlePriceLookup() {
    if (searchCommand.type !== "add" || !searchCommand.query) {
      showMessage("Digite um código ou descrição para consultar o preço.", true);
      focusSearch();
      return;
    }

    const picked = highlightedSuggestion();
    const item = picked ?? (await resolveSearchItem(searchCommand.query));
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
    setDiscountCents(0);
    setSelectedKey(null);
    setConsulted(null);
    setSearch("");
    setQuantity(1);
    showMessage("NFC-e aberta. Informe os itens.");
    focusSearch();
  }

  function handleDiscount() {
    if (lines.length === 0) {
      showMessage("Carrinho vazio. Adicione itens antes do desconto.", true);
      return;
    }
    setModal("discount");
    showMessage("Informe o desconto da venda (F3 confirma).");
  }

  function handleCloseAttempt(method: PdvCloseMethod) {
    if (lines.length === 0) {
      showMessage("Carrinho vazio. Adicione itens antes de fechar.", true);
      return;
    }

    setCloseMethod(method);
    setModal("confirmClose");
    showMessage(`Confirmar fechamento (${closeMethodLabel(method)}).`);
  }

  async function handleConfirmClose() {
    const method = closeMethod ?? "default";

    if (lines.length === 0) {
      showMessage("Carrinho vazio. Adicione itens antes de fechar.", true);
      closeModal();
      return;
    }

    let status;
    try {
      status = await vaultStatus();
    } catch (error) {
      throw new Error(
        error instanceof Error
          ? error.message
          : "Não foi possível consultar o certificado A1.",
      );
    }

    if (!status.configured || !digitsOnly(status.taxId)) {
      throw new Error("Importe o certificado A1 antes de fechar.");
    }

    const body = buildSignAndQueueBody({
      lines,
      method,
      cnpj: status.taxId,
      discountAmount: effectiveDiscountCents,
      paymentMethods: loadPosPaymentMethods(),
    });

    try {
      const result = await signAndQueueSale(body);
      setLines([]);
      setDiscountCents(0);
      setSelectedKey(null);
      setConsulted(null);
      setSaleOpen(false);
      setSearch("");
      setQuantity(1);
      setLastLocalSaleId(result.localSaleId);
      setLastDanfeHtml(result.danfeHtml);

      const saleMessage = `NFC-e enfileirada: série ${result.series} nº ${result.number}.`;
      let syncNote = " Sync pendente.";
      try {
        await syncPush();
        syncNote = " Sincronizado.";
      } catch {
        // Venda local já ok — sync fica pendente sem falhar o fechamento.
      }
      await refreshOutboxStatus();
      showMessage(`${saleMessage}${syncNote}`);
      closeModal();
      try {
        openDanfePreview(result.danfeHtml);
      } catch (previewError) {
        showMessage(
          previewError instanceof Error
            ? previewError.message
            : "DANFE gerada, mas a janela de impressão foi bloqueada.",
          true,
        );
      }
    } catch (error) {
      if (
        error instanceof LocalApiError &&
        error.status === 409 &&
        error.code === "number_range_unavailable"
      ) {
        throw new Error(
          "Faixa de numeração esgotada ou indisponível. Atualize a numeração no sync.",
        );
      }
      if (
        error instanceof LocalApiError &&
        error.status === 409 &&
        error.code === "insufficient_stock"
      ) {
        throw new Error(
          error.message && error.message !== "insufficient_stock"
            ? error.message
            : "Estoque insuficiente.",
        );
      }
      if (
        error instanceof Error &&
        /certificate vault is not configured/i.test(error.message)
      ) {
        throw new Error("Importe o certificado A1 antes de fechar.");
      }
      throw error instanceof Error
        ? error
        : new Error("Falha ao assinar e enfileirar a venda.");
    }
  }

  async function handleReprintLastDanfe() {
    if (lastDanfeHtml) {
      try {
        openDanfePreview(lastDanfeHtml);
        showMessage("Reimprimindo última DANFE.");
      } catch (error) {
        showMessage(
          error instanceof Error
            ? error.message
            : "Não foi possível abrir a DANFE.",
          true,
        );
      }
      return;
    }

    if (!lastLocalSaleId) {
      showMessage("Nenhuma NFC-e fechada nesta sessão para reimprimir.", true);
      return;
    }

    try {
      const danfe = await fetchSaleDanfe(lastLocalSaleId);
      setLastDanfeHtml(danfe.danfeHtml);
      openDanfePreview(danfe.danfeHtml);
      showMessage("Reimprimindo última DANFE.");
    } catch (error) {
      showMessage(
        error instanceof Error
          ? error.message
          : "DANFE indisponível para reimpressão.",
        true,
      );
    }
  }

  function handleMenuSelect(option: MenuOption) {
    switch (option) {
      case "openCash":
        setModal("openCash");
        return;
      case "reprintDanfe":
        closeModal();
        void handleReprintLastDanfe();
        return;
      case "supply":
        setModal("supply");
        return;
      case "withdraw":
        setModal("withdraw");
        return;
      case "cashSummary":
        setModal("cashSummary");
        return;
      case "reconcile":
        setModal("reconcile");
        return;
      case "closeCash":
        setModal("closeCash");
        return;
      case "reprintReceipt":
        setModal("reprintReceipt");
        return;
      case "paymentMethods":
        setModal("paymentMethods");
        return;
      case "settings":
        setModal("settings");
        return;
      default:
        return;
    }
  }

  function handleAction(key: PdvFooterAction) {
    if (key === "F11" || key === "F12") {
      return;
    }

    if (!saleOpen) {
      switch (key) {
        case "F2":
          handleOpenSale();
          return;
        case "F5":
          void handlePriceLookup();
          return;
        case "F9":
          setModal("paf");
          return;
        case "F10":
          setModal("menu");
          return;
        default:
          return;
      }
    }

    switch (key) {
      case "F3":
        handleCloseAttempt("default");
        return;
      case "F5":
        void handlePriceLookup();
        return;
      case "F6":
        handleCloseAttempt("pix");
        return;
      case "F7":
        handleCloseAttempt("cash");
        return;
      case "F8":
        handleDiscount();
        return;
      case "F9":
        handleCloseAttempt("card");
        return;
      case "F10":
        setModal("menu");
        return;
      default:
        return;
    }
  }

  usePdvKeys({
    modalOpen: modal != null,
    saleOpen,
    onOpenSale: handleOpenSale,
    onPriceLookup: () => {
      void handlePriceLookup();
    },
    onPaf: () => setModal("paf"),
    onMenu: () => setModal("menu"),
    onCloseAttempt: handleCloseAttempt,
    onDiscount: handleDiscount,
  });

  return (
    <div className="pdv-app">
      <PdvHeader
        storeLabel={storeLabel}
        health={runtimeHealth}
        deviceCode={deviceCode}
        series={series}
        clock={clock}
        outboxPending={outboxStatus.pending}
        outboxErrors={outboxStatus.errors}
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
          suggestions={suggestions}
          suggestionOpen={suggestionOpen}
          activeSuggestion={activeSuggestion}
          onSuggestionMove={(direction) => {
            if (suggestions.length === 0) return;
            if (suggestionsHidden) {
              setSuggestionsHidden(false);
              return;
            }
            setActiveSuggestion((current) => {
              const next = current + direction;
              if (next < 0) return suggestions.length - 1;
              if (next >= suggestions.length) return 0;
              return next;
            });
          }}
          onSuggestionDismiss={() => setSuggestionsHidden(true)}
          onSuggestionHighlight={setActiveSuggestion}
          onSuggestionPick={addFoundItem}
        />
        <section className="pdv-body">
          <PdvReceipt
            lines={lines}
            selectedKey={selectedKey}
            discountCents={effectiveDiscountCents}
            onSelect={(key) => {
              setSelectedKey(key);
              setConsulted(null);
            }}
          />
          <PdvProductPanel product={panelProduct} />
        </section>
      </main>
      <PdvFooter
        saleOpen={saleOpen}
        onAction={handleAction}
        onReprintDanfe={
          lastLocalSaleId || lastDanfeHtml
            ? () => {
                void handleReprintLastDanfe();
              }
            : undefined
        }
      />

      <PafInfoModal open={modal === "paf"} onClose={closeModal} />
      <MenuModal
        open={modal === "menu"}
        onClose={closeModal}
        onSelect={handleMenuSelect}
        reprintEnabled={Boolean(lastLocalSaleId || lastDanfeHtml)}
      />
      <OpenCashModal
        open={modal === "openCash"}
        onClose={closeModal}
        onSuccess={(text) => showMessage(text)}
      />
      <SupplyModal
        open={modal === "supply"}
        onClose={closeModal}
        onSuccess={(text) => showMessage(text)}
      />
      <WithdrawModal
        open={modal === "withdraw"}
        onClose={closeModal}
        onSuccess={(text) => showMessage(text)}
      />
      <CashSummaryModal open={modal === "cashSummary"} onClose={closeModal} />
      <CashReconcileModal
        open={modal === "reconcile"}
        onClose={closeModal}
        onSuccess={(text) => showMessage(text)}
      />
      <CloseCashModal
        open={modal === "closeCash"}
        onClose={closeModal}
        onMessage={showMessage}
      />
      <ReprintReceiptsModal
        open={modal === "reprintReceipt"}
        onClose={closeModal}
        onMessage={showMessage}
      />
      <PaymentMethodsModal
        open={modal === "paymentMethods"}
        onClose={closeModal}
        onSaved={(text) => showMessage(text)}
      />
      <SettingsModal open={modal === "settings"} onClose={closeModal} />
      <ConfirmCloseModal
        open={modal === "confirmClose"}
        method={closeMethod}
        onClose={closeModal}
        onConfirm={handleConfirmClose}
      />
      <RemoveLineModal
        open={modal === "removeLine"}
        line={pendingRemoval}
        onClose={() => {
          setPendingRemoval(null);
          closeModal();
        }}
        onConfirm={confirmRemoveLine}
      />
      <DiscountModal
        open={modal === "discount"}
        itemsTotalCents={itemsTotalCents}
        initialDiscountCents={effectiveDiscountCents}
        onClose={closeModal}
        onConfirm={(cents) => {
          setDiscountCents(cents);
          showMessage(
            cents > 0
              ? `Desconto aplicado: ${formatMoney(cents)}.`
              : "Desconto removido.",
          );
        }}
      />
    </div>
  );
}
