import { useEffect, useRef, useState } from "react";

import {
  fetchCashDocuments,
  reprintCashDocument,
  type NonFiscalDocumentRow,
} from "../localApi";
import { openNonFiscalPreview } from "../nonFiscalReceipt";
import { PaperWidthField } from "../PaperWidthField";
import { useDialogOpen } from "./useDialogOpen";

type ReprintReceiptsModalProps = {
  open: boolean;
  onClose: () => void;
  onMessage: (message: string, isError?: boolean) => void;
};

const KIND_LABEL: Record<NonFiscalDocumentRow["kind"], string> = {
  opening: "Abertura",
  supply: "Suprimento",
  withdraw: "Sangria",
  reconciliation: "Conferência",
  closing: "Fechamento",
};

export function ReprintReceiptsModal({
  open,
  onClose,
  onMessage,
}: ReprintReceiptsModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(dialogRef, open, onClose);
  const [rows, setRows] = useState<NonFiscalDocumentRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setRows([]);
    void fetchCashDocuments()
      .then(setRows)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Falha ao listar comprovantes.");
      });
  }, [open]);

  async function reprint(localDocumentId: string) {
    setBusyId(localDocumentId);
    setError(null);
    try {
      const printed = await reprintCashDocument(localDocumentId);
      openNonFiscalPreview(printed.receipt, printed.copyNumber);
      onMessage(`Comprovante reimpresso. Via ${printed.copyNumber}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao reimprimir.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <dialog ref={dialogRef} className="pdv-dialog" onClose={onDialogClose} onCancel={onDialogCancel}>
      <header className="pdv-dialog__header">
        <h2>Reimprimir comprovante</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Fechar
        </button>
      </header>
      <PaperWidthField />
      {error ? <p className="pdv-dialog__error">{error}</p> : null}
      {rows.length === 0 && !error ? <p>Nenhum comprovante nesta sessão.</p> : null}
      <ul className="pdv-menu-list">
        {rows.map((row) => (
          <li key={row.localDocumentId}>
            <button
              type="button"
              disabled={busyId != null}
              onClick={() => void reprint(row.localDocumentId)}
            >
              <strong>
                {KIND_LABEL[row.kind]} · {String(row.number).padStart(10, "0")}
              </strong>
              <span>{busyId === row.localDocumentId ? "Imprimindo…" : "Reimprimir"}</span>
            </button>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
