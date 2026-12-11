import { useEffect, useRef, useState } from "react";

import { formatMoney } from "../format";
import { cashMovements, type CashMovementRow } from "../localApi";
import { useDialogOpen } from "./useDialogOpen";

type CloseCashModalProps = {
  open: boolean;
  onClose: () => void;
  onMessage: (message: string, isError?: boolean) => void;
};

function todayDate(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function typeLabel(type: CashMovementRow["type"]): string {
  return type === "supply" ? "Suprimento" : "Sangria";
}

function buildPrintHtml(
  rows: CashMovementRow[],
  fromLabel: string,
  toLabel: string,
  options: { boxes: boolean; receivables: boolean; exportPdf: boolean },
): string {
  const lines = rows
    .map(
      (row) =>
        `<tr>
          <td>${new Date(row.occurredAt).toLocaleString("pt-BR")}</td>
          <td>${typeLabel(row.type)}</td>
          <td style="text-align:right">${formatMoney(row.amount)}</td>
          <td>${row.synced ? "Sim" : "Não"}</td>
        </tr>`,
    )
    .join("");

  const supplyTotal = rows
    .filter((row) => row.type === "supply")
    .reduce((sum, row) => sum + row.amount, 0);
  const withdrawTotal = rows
    .filter((row) => row.type === "withdraw")
    .reduce((sum, row) => sum + row.amount, 0);

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Fechamento de caixa</title>
  <style>
    body { font-family: system-ui, sans-serif; padding: 24px; color: #172338; }
    h1 { font-size: 20px; margin: 0 0 8px; }
    p { margin: 4px 0; color: #475569; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    th, td { border-bottom: 1px solid #dce3ed; padding: 8px; text-align: left; }
    th { background: #e7edf5; font-size: 13px; }
    .totals { margin-top: 16px; }
  </style>
</head>
<body>
  <h1>Fechamento de caixa</h1>
  <p>Período: ${fromLabel} — ${toLabel}</p>
  <p>Caixas: ${options.boxes ? "sim" : "não"} · Contas recebidas: ${
    options.receivables ? "sim" : "não"
  } · Exportar PDF: ${options.exportPdf ? "sim" : "não"}</p>
  <table>
    <thead>
      <tr>
        <th>Data/hora</th>
        <th>Tipo</th>
        <th style="text-align:right">Valor</th>
        <th>Sincronizado</th>
      </tr>
    </thead>
    <tbody>
      ${
        lines ||
        `<tr><td colspan="4">Nenhum movimento no período.</td></tr>`
      }
    </tbody>
  </table>
  <div class="totals">
    <p><strong>Total suprimentos:</strong> ${formatMoney(supplyTotal)}</p>
    <p><strong>Total sangrias:</strong> ${formatMoney(withdrawTotal)}</p>
    <p><strong>Saldo movimentos:</strong> ${formatMoney(
      supplyTotal - withdrawTotal,
    )}</p>
  </div>
</body>
</html>`;
}

export function CloseCashModal({
  open,
  onClose,
  onMessage,
}: CloseCashModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { onDialogClose, onDialogCancel } = useDialogOpen(
    dialogRef,
    open,
    onClose,
  );
  const [dateFrom, setDateFrom] = useState(todayDate);
  const [dateTo, setDateTo] = useState(todayDate);
  const [timeFrom, setTimeFrom] = useState("00:00");
  const [timeTo, setTimeTo] = useState("23:59");
  const [boxes, setBoxes] = useState(true);
  const [receivables, setReceivables] = useState(false);
  const [exportPdf, setExportPdf] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const stateRef = useRef({
    dateFrom,
    dateTo,
    timeFrom,
    timeTo,
    boxes,
    receivables,
    exportPdf,
    busy,
    onClose,
    onMessage,
  });
  stateRef.current = {
    dateFrom,
    dateTo,
    timeFrom,
    timeTo,
    boxes,
    receivables,
    exportPdf,
    busy,
    onClose,
    onMessage,
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    setDateFrom(todayDate());
    setDateTo(todayDate());
    setTimeFrom("00:00");
    setTimeTo("23:59");
    setBoxes(true);
    setReceivables(false);
    setExportPdf(true);
    setError(null);
    setBusy(false);
  }, [open]);

  async function confirm() {
    const current = stateRef.current;
    if (current.busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const from = `${current.dateFrom}T${current.timeFrom}:00`;
      const to = `${current.dateTo}T${current.timeTo}:59.999`;
      const rows = await cashMovements(from, to);
      const html = buildPrintHtml(
        rows,
        `${current.dateFrom} ${current.timeFrom}`,
        `${current.dateTo} ${current.timeTo}`,
        {
          boxes: current.boxes,
          receivables: current.receivables,
          exportPdf: current.exportPdf,
        },
      );
      const printWindow = window.open("", "_blank", "noopener,noreferrer");
      if (!printWindow) {
        throw new Error(
          "Não foi possível abrir a janela de impressão. Verifique o bloqueio de pop-ups.",
        );
      }
      printWindow.document.write(html);
      printWindow.document.close();
      printWindow.focus();
      printWindow.print();
      current.onMessage(`Fechamento: ${rows.length} movimento(s) no período.`);
      current.onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Falha ao gerar o fechamento de caixa.",
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!open) {
      return;
    }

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
    <dialog
      ref={dialogRef}
      className="pdv-dialog pdv-dialog--wide"
      onClose={onDialogClose}
      onCancel={onDialogCancel}
    >
      <header className="pdv-dialog__header">
        <h2>Fechamento de caixa</h2>
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          ESC · Voltar
        </button>
      </header>

      <div className="pdv-close-grid">
        <label className="pdv-dialog__field">
          Data inicial
          <input
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            disabled={busy}
          />
        </label>
        <label className="pdv-dialog__field">
          Hora inicial
          <input
            type="time"
            value={timeFrom}
            onChange={(event) => setTimeFrom(event.target.value)}
            disabled={busy}
          />
        </label>
        <label className="pdv-dialog__field">
          Data final
          <input
            type="date"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            disabled={busy}
          />
        </label>
        <label className="pdv-dialog__field">
          Hora final
          <input
            type="time"
            value={timeTo}
            onChange={(event) => setTimeTo(event.target.value)}
            disabled={busy}
          />
        </label>
      </div>

      <div className="pdv-close-checks">
        <label>
          <input
            type="checkbox"
            checked={boxes}
            onChange={(event) => setBoxes(event.target.checked)}
            disabled={busy}
          />
          Caixas
        </label>
        <label>
          <input
            type="checkbox"
            checked={receivables}
            onChange={(event) => setReceivables(event.target.checked)}
            disabled={busy}
          />
          Relacionar contas recebidas
        </label>
        <label>
          <input
            type="checkbox"
            checked={exportPdf}
            onChange={(event) => setExportPdf(event.target.checked)}
            disabled={busy}
          />
          Exportar para PDF
        </label>
      </div>

      {error ? <p className="pdv-dialog__error">{error}</p> : null}

      <footer className="pdv-dialog__actions">
        <button type="button" className="pdv-dialog__ghost" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className="pdv-dialog__primary"
          disabled={busy}
          onClick={() => void confirm()}
        >
          {busy ? "Gerando…" : "F3 · Confirmar"}
        </button>
      </footer>
    </dialog>
  );
}
