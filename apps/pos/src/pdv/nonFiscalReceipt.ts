import { formatMoney, parseAmountToCents } from "./format";

export type ReceiptIssuer = {
  name: string;
  taxId: string;
  ie: string;
  addressLine: string;
};

export type ReceiptLine = {
  label: string;
  amountCents: number;
};

export type NonFiscalReceipt = {
  title: string;
  number: number;
  issuedAt: string;
  terminal: string;
  sessionNumber: number;
  operatorName: string;
  authorizedBy: string;
  meansLabel: string;
  reason: string;
  amountCents: number;
  issuer: ReceiptIssuer;
  lines?: ReceiptLine[];
};

const PAPER_KEY = "pos.paperMm";

const MEANS_LABEL: Record<string, string> = {
  "01": "Dinheiro",
  "03": "Cartão de crédito",
  "04": "Cartão de débito",
  "17": "PIX",
  "20": "PIX",
};

export function meansLabelFromCode(code: string): string {
  return MEANS_LABEL[code] ?? `Meio ${code}`;
}

export function paperWidthMm(): 58 | 80 {
  if (typeof window === "undefined") return 80;
  return window.localStorage.getItem(PAPER_KEY) === "58" ? 58 : 80;
}

export function setPaperWidthMm(width: 58 | 80): void {
  window.localStorage.setItem(PAPER_KEY, String(width));
}

export function parseNonNegativeCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "0" || trimmed === "0,00" || trimmed === "0.00") return 0;
  return parseAmountToCents(trimmed);
}

function formatTaxId(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 14) return value;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("pt-BR");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderNonFiscalReceipt(
  receipt: NonFiscalReceipt,
  options: { paperMm?: 58 | 80; copyNumber?: number } = {},
): string {
  const paper = options.paperMm ?? 80;
  const content = paper === 58 ? 48 : 72;
  const lines = (receipt.lines ?? [])
    .map(
      (line) =>
        `<tr><td>${escapeHtml(line.label)}</td><td class="money">${escapeHtml(formatMoney(line.amountCents))}</td></tr>`,
    )
    .join("");
  const copy =
    options.copyNumber && options.copyNumber > 1
      ? `<p class="center">Via ${options.copyNumber}</p>`
      : "";
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(receipt.title)}</title>
  <style>
    @page { margin: 4mm; size: ${paper}mm auto; }
    body { width: ${content}mm; margin: 0 auto; font: 12px/1.35 ui-monospace, monospace; color: #111; }
    h1, h2, p { margin: 0 0 6px; }
    h1 { font-size: 13px; text-align: center; }
    h2 { font-size: 14px; text-align: center; letter-spacing: 0.04em; }
    .center { text-align: center; }
    .banner { text-align: center; font-weight: 700; margin: 8px 0; }
    .amount { font-size: 22px; font-weight: 700; text-align: center; margin: 8px 0 12px; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0; }
    td { padding: 2px 0; vertical-align: top; }
    td.money { text-align: right; white-space: nowrap; }
    .sign { margin-top: 18px; }
    .line { border-top: 1px solid #111; margin: 22px 8px 4px; }
    .foot { margin-top: 12px; text-align: center; font-size: 10px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(receipt.issuer.name)}</h1>
  <p class="center">CNPJ ${escapeHtml(formatTaxId(receipt.issuer.taxId))}${receipt.issuer.ie ? ` · IE ${escapeHtml(receipt.issuer.ie)}` : ""}</p>
  ${receipt.issuer.addressLine ? `<p class="center">${escapeHtml(receipt.issuer.addressLine)}</p>` : ""}
  <p class="banner">NÃO É DOCUMENTO FISCAL</p>
  <h2>${escapeHtml(receipt.title)}</h2>
  ${copy}
  <p>Comprovante: ${String(receipt.number).padStart(10, "0")}</p>
  <p>Data: ${escapeHtml(formatWhen(receipt.issuedAt))}</p>
  <p>Terminal: ${escapeHtml(receipt.terminal)}</p>
  <p>Sessão: ${String(receipt.sessionNumber).padStart(6, "0")}</p>
  <p>Operador: ${escapeHtml(receipt.operatorName)}</p>
  <p>Autorizado por: ${escapeHtml(receipt.authorizedBy)}</p>
  <p>Forma: ${escapeHtml(receipt.meansLabel)}</p>
  <p>Motivo: ${escapeHtml(receipt.reason)}</p>
  ${lines ? `<table>${lines}</table>` : ""}
  <p class="center">VALOR</p>
  <p class="amount">${escapeHtml(formatMoney(receipt.amountCents))}</p>
  <div class="sign"><div class="line"></div><p class="center">Assinatura do operador</p></div>
  <div class="sign"><div class="line"></div><p class="center">Assinatura do responsável</p></div>
  <p class="foot">DOCUMENTO DE CONTROLE INTERNO</p>
</body>
</html>`;
}

export function openNonFiscalPreview(
  receipt: NonFiscalReceipt,
  copyNumber?: number,
): void {
  const html = renderNonFiscalReceipt(receipt, {
    paperMm: paperWidthMm(),
    copyNumber,
  });
  const win = window.open("", "pdv-comprovante", "width=420,height=720");
  if (!win) {
    throw new Error(
      "Pop-up bloqueado. Permita janelas para imprimir o comprovante.",
    );
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  window.setTimeout(() => {
    try {
      win.print();
    } catch {
      // A via permanece aberta se a impressão falhar.
    }
  }, 250);
}
