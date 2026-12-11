import { finalizeNfceSaleTotals, type NfceSaleDraft } from './sale.ts';

const homologationNotice = 'EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL';

const paymentNames: Record<string, string> = {
  '01': 'Dinheiro',
  '03': 'Cartão de crédito',
  '04': 'Cartão de débito',
  '17': 'PIX',
  '90': 'Sem pagamento',
  '99': 'Outros',
};

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function money(cents: number) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(cents / 100);
}

function quantity(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  }).format(value);
}

function date(value: string) {
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

export function renderNfceDanfeHtml(input: {
  draft: NfceSaleDraft;
  accessKey: string;
  totals: ReturnType<typeof finalizeNfceSaleTotals>;
}) {
  const { draft, totals } = input;
  const issuerAddress = draft.issuer.address;
  const items = draft.items
    .map(
      (item) => `
        <tr>
          <td colspan="4">${escapeHtml(item.code)} ${escapeHtml(item.description)}</td>
        </tr>
        <tr class="item-values">
          <td>${quantity(item.quantity)} ${escapeHtml(item.unit ?? 'UN')}</td>
          <td>× ${money(item.unitPrice)}</td>
          <td></td>
          <td>${money(item.totalAmount)}</td>
        </tr>`,
    )
    .join('');
  const payments = draft.payments
    .map(
      (payment) => `
        <div class="row">
          <span>${escapeHtml(paymentNames[payment.meansCode] ?? `Pagamento ${payment.meansCode}`)}</span>
          <strong>${money(payment.amount)}</strong>
        </div>`,
    )
    .join('');

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>DANFE NFC-e ${draft.number}</title>
  <style>
    @page { size: 80mm auto; margin: 3mm; }
    * { box-sizing: border-box; }
    body {
      width: 80mm;
      margin: 0 auto;
      padding: 3mm;
      color: #000;
      background: #fff;
      font-family: "Courier New", monospace;
      font-size: 10px;
      line-height: 1.25;
    }
    h1, p { margin: 0; }
    h1 { font-size: 13px; }
    .center { text-align: center; }
    .separator { border-top: 1px dashed #000; margin: 6px 0; }
    .notice { border: 1px solid #000; margin: 6px 0; padding: 4px; font-weight: bold; }
    .key { overflow-wrap: anywhere; font-size: 9px; }
    table { width: 100%; border-collapse: collapse; }
    th { border-bottom: 1px solid #000; text-align: left; }
    th:last-child, td:last-child { text-align: right; }
    .item-values td { padding-bottom: 4px; }
    .row { display: flex; justify-content: space-between; gap: 8px; }
  </style>
</head>
<body>
  <header class="center">
    <h1>${escapeHtml(draft.issuer.name)}</h1>
    <p>CNPJ ${escapeHtml(draft.issuer.cnpj)} · IE ${escapeHtml(draft.issuer.ie)}</p>
    <p>${escapeHtml(issuerAddress.street)}, ${escapeHtml(issuerAddress.number)} · ${escapeHtml(issuerAddress.neighborhood)}</p>
    <p>${escapeHtml(issuerAddress.cityName)} - ${escapeHtml(issuerAddress.state)}</p>
  </header>
  ${
    draft.environment === 'homologation'
      ? `<div class="notice center">${homologationNotice}</div>`
      : ''
  }
  <div class="separator"></div>
  <p class="center">DANFE NFC-e - Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica</p>
  <p class="center">Nº ${draft.number} · Série ${escapeHtml(draft.series)} · ${date(draft.occurredOn)}</p>
  <div class="separator"></div>
  <table>
    <thead><tr><th colspan="3">ITEM / QTD × UNITÁRIO</th><th>TOTAL</th></tr></thead>
    <tbody>${items}</tbody>
  </table>
  <div class="separator"></div>
  <div class="row"><span>Total dos itens</span><strong>${money(totals.itemsTotal)}</strong></div>
  <div class="row"><span>Desconto</span><strong>${money(totals.discountAmount)}</strong></div>
  <div class="row"><span>VALOR A PAGAR</span><strong>${money(totals.totalAmount)}</strong></div>
  <div class="separator"></div>
  <p>FORMA DE PAGAMENTO</p>
  ${payments}
  <div class="separator"></div>
  <p class="center">CHAVE DE ACESSO</p>
  <p class="center key">${escapeHtml(input.accessKey)}</p>
</body>
</html>`;
}
