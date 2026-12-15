import { useEffect, useRef, useState } from "react";

import { getConfig, openCashSession, vaultStatus } from "../localApi";
import {
  openNonFiscalPreview,
  parseNonNegativeCents,
  type ReceiptIssuer,
} from "../nonFiscalReceipt";
import { PaperWidthField } from "../PaperWidthField";
import { HOMOLOG_ISSUER } from "../saleClose";
import { useDialogOpen } from "./useDialogOpen";

type OpenCashModalProps = {
  open: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
};

async function loadIssuer(): Promise<{
  issuer: ReceiptIssuer;
  operatorName: string;
}> {
  const address = HOMOLOG_ISSUER.address;
  let taxId = "";
  let operatorName = "";
  try {
    const config = await getConfig();
    taxId = config.emitterTaxId ?? "";
    operatorName = config.operatorEmail ?? "";
  } catch {
    operatorName = "";
  }
  try {
    const vault = await vaultStatus();
    if (vault.configured) taxId = vault.taxId;
  } catch {
    // Abertura segue com o CNPJ já conhecido.
  }
  return {
    issuer: {
      name: HOMOLOG_ISSUER.name,
      taxId: taxId || "00000000000000",
      ie: HOMOLOG_ISSUER.ie,
      addressLine: `${address.street}, ${address.number} - ${address.neighborhood} - ${address.cityName} - ${address.state}`,
    },
    operatorName,
  };
}

export function OpenCashModal({ open, onClose, onSuccess }: OpenCashModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(dialogRef, open, onClose);
  const [amount, setAmount] = useState("0,00");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stateRef = useRef({ amount, busy, onClose, onSuccess });
  stateRef.current = { amount, busy, onClose, onSuccess };

  useEffect(() => {
    if (!open) return;
    setAmount("0,00");
    setError(null);
    setBusy(false);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  async function confirm() {
    const current = stateRef.current;
    if (current.busy) return;
    const cents = parseNonNegativeCents(current.amount);
    if (cents == null) {
      setError("Informe o fundo de troco. Use 0,00 se não houver.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const loaded = await loadIssuer();
      const saved = await openCashSession({
        openingAmountCents: cents,
        operatorName: loaded.operatorName || undefined,
        issuer: loaded.issuer,
      });
      try {
        openNonFiscalPreview(saved.receipt);
      } catch (printError) {
        current.onSuccess(
          printError instanceof Error
            ? `Caixa aberto. ${printError.message}`
            : "Caixa aberto.",
        );
        current.onClose();
        return;
      }
      current.onSuccess(`Caixa aberto. Sessão ${String(saved.number).padStart(6, "0")}.`);
      current.onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao abrir o caixa.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        stateRef.current.onClose();
        return;
      }
      if (event.key === "F3") {
        event.preventDefault();
        void confirm();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <dialog ref={dialogRef} className="pdv-dialog" onClose={onDialogClose} onCancel={onDialogCancel}>
      <header className="pdv-dialog__header">
        <h2>Abertura de caixa</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Cancelar
        </button>
      </header>
      <label className="pdv-dialog__field">
        Fundo de troco
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          disabled={busy}
        />
      </label>
      <PaperWidthField />
      {error ? <p className="pdv-dialog__error">{error}</p> : null}
      <footer className="pdv-dialog__actions">
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="pdv-dialog__primary" disabled={busy} onClick={() => void confirm()}>
          {busy ? "Abrindo…" : "F3 · Confirmar"}
        </button>
      </footer>
    </dialog>
  );
}
