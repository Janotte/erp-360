# NFC-e 02 — Domínio compartilhado Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tipos de venda/outbox, montagem do XML NFC-e (modelo 65), assinatura A1 (mesmo espírito da NF-e) e DANFE em HTML/PDF 80 colunas — tudo reutilizável pelo futuro app Tauri, sem transmitir à SEFAZ.

**Architecture:** Funções puras em `@erp-360/mod-nfce` (`sale`, `accessKey`, `xml`, `sign`, `danfe`). Assinatura com `node:crypto` no padrão RSA-SHA1 + C14N já usado em `apps/api/src/modules/inbound/dfe-event.ts`. Testes unitários em `apps/api/test/` via `run-tests.ts`. Sem UI Tauri e sem novas rotas HTTP nesta fase (exceto se útil um GET de preview DANFE — **não** nesta entrega).

**Tech Stack:** TypeScript, `node:crypto`, `@erp-360/mod-nfce`, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-11-nfce-caixa-contingencia-design.md`  
**Roadmap:** `docs/superpowers/plans/2026-12-11-nfce-roadmap.md`  
**Depende de:** plano 01 (fundação) já em `master`.

---

## Escopo e limites

**Inclui**
- Tipos `NfceSaleDraft`, linha, pagamento, desconto.
- Cálculo de chave de acesso (44 dígitos) e dígito verificador.
- XML mínimo NFC-e modelo 65 (homologação `tpAmb=2`) com `infNFe`, itens, totais, pagamentos, QR Code URL estruturada (sem consultar SEFAZ).
- Assinatura enveloped A1 sobre `infNFe`.
- Renderer DANFE 80 colunas (HTML imprimível → PDF via print do SO/navegador).
- Tipos de outbox alinhados ao `POST /nfce/sync`.

**Fora**
- Transmissão SEFAZ, contingência fiscal oficial, cancelamento.
- Tauri, SQLite, UI PDV.
- ICMS completo por CST/CSOSN de cada UF — v1 usa CSOSN/CST simplificado configurável no draft (default CSOSN `102` Simples Nacional ou parâmetro explícito).
- Biblioteca PDF nativa (pdfkit): HTML 80mm basta.

---

## File map

| File | Responsibility |
|---|---|
| Create: `packages/modules/nfce/src/sale.ts` | Tipos do draft + totais/desconto |
| Create: `packages/modules/nfce/src/accessKey.ts` | Chave 44 + DV módulo 11 |
| Create: `packages/modules/nfce/src/xml.ts` | Monta XML não assinado (`infNFe` + envelope) |
| Create: `packages/modules/nfce/src/sign.ts` | Assina com A1 (RSA-SHA1 / C14N) |
| Create: `packages/modules/nfce/src/danfe.ts` | HTML DANFE 80 colunas |
| Create: `packages/modules/nfce/src/outbox.ts` | Mapeia draft assinado → payload de sync |
| Modify: `packages/modules/nfce/src/index.ts` | Reexports |
| Create: `apps/api/test/nfce-access-key.test.ts` | Unitário chave |
| Create: `apps/api/test/nfce-xml-sign.test.ts` | Unitário XML + assinatura (cert fixture ou key gerada) |
| Create: `apps/api/test/nfce-danfe.test.ts` | Unitário HTML contém totais/itens |
| Modify: `apps/api/scripts/run-tests.ts` | Incluir testes |
| Modify: `packages/modules/nfce/package.json` | Sem deps novas se só `node:crypto` |

---

### Task 1: Tipos de venda e totais

**Files:**
- Create: `packages/modules/nfce/src/sale.ts`
- Modify: `packages/modules/nfce/src/index.ts`
- Create: `apps/api/test/nfce-sale.test.ts`
- Modify: `apps/api/scripts/run-tests.ts`

- [ ] **Step 1: Teste falhando — totais e desconto**

```ts
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { finalizeNfceSaleTotals } from '@erp-360/mod-nfce';

describe('totais NFC-e', () => {
  it('soma itens e aplica desconto em centavos no total', () => {
    const result = finalizeNfceSaleTotals({
      items: [
        { quantity: 2, unitPrice: 1000, totalAmount: 2000 },
        { quantity: 1, unitPrice: 500, totalAmount: 500 },
      ],
      discountAmount: 100,
    });
    assert.equal(result.itemsTotal, 2500);
    assert.equal(result.discountAmount, 100);
    assert.equal(result.totalAmount, 2400);
  });

  it('recusa desconto maior que o total dos itens', () => {
    assert.throws(() =>
      finalizeNfceSaleTotals({
        items: [{ quantity: 1, unitPrice: 100, totalAmount: 100 }],
        discountAmount: 200,
      }),
    );
  });
});
```

- [ ] **Step 2: Rodar e ver falha**

```bash
$env:DATABASE_NAME='erp360_test'; $env:NODE_ENV='test'
pnpm --filter @erp-360/api exec node --import tsx --test test/nfce-sale.test.ts
```

Expected: FAIL (módulo/export ausente).

- [ ] **Step 3: Implementar**

Em `sale.ts`, exportar tipos e função:

```ts
export type NfceSaleItemDraft = {
  lineNumber: number;
  itemId: string;
  code: string;
  description: string;
  quantity: number;
  unitPrice: number; // centavos
  totalAmount: number; // centavos
  ncm?: string;
  cfop?: string;
  unit?: string;
};

export type NfceSalePaymentDraft = {
  paymentMethodId?: string;
  meansCode: string; // tPag 2 dígitos
  amount: number; // centavos
};

export type NfceSaleDraft = {
  localSaleId: string;
  series: string;
  number: number;
  occurredOn: string; // YYYY-MM-DD
  environment: 'homologation' | 'production';
  issuer: {
    cnpj: string;
    ie: string;
    name: string;
    fantasyName?: string;
    address: {
      street: string;
      number: string;
      neighborhood: string;
      cityCode: string;
      cityName: string;
      state: string;
      postalCode: string;
    };
  };
  consumerCpf?: string | null;
  items: NfceSaleItemDraft[];
  payments: NfceSalePaymentDraft[];
  discountAmount: number;
  /** CSOSN padrão Simples (v1). */
  csosn?: string;
  cUf: string; // 2 dígitos IBGE UF
  cNf?: string; // 8 dígitos; se omitido, gerar
};

export function finalizeNfceSaleTotals(input: {
  items: Array<{ quantity: number; unitPrice: number; totalAmount: number }>;
  discountAmount: number;
}) {
  const itemsTotal = input.items.reduce((sum, item) => sum + item.totalAmount, 0);
  if (input.discountAmount < 0) throw new Error('O desconto não pode ser negativo.');
  if (input.discountAmount > itemsTotal) {
    throw new Error('O desconto não pode ser maior que o total dos itens.');
  }
  return {
    itemsTotal,
    discountAmount: input.discountAmount,
    totalAmount: itemsTotal - input.discountAmount,
  };
}
```

Reexport em `index.ts`. Incluir teste em `run-tests.ts`.

- [ ] **Step 4: Passar teste e commit**

```bash
git add packages/modules/nfce apps/api/test/nfce-sale.test.ts apps/api/scripts/run-tests.ts
git commit -m "Define totais e tipos de rascunho da venda NFC-e."
```

---

### Task 2: Chave de acesso

**Files:**
- Create: `packages/modules/nfce/src/accessKey.ts`
- Create: `apps/api/test/nfce-access-key.test.ts`
- Modify: `packages/modules/nfce/src/index.ts`
- Modify: `apps/api/scripts/run-tests.ts`

- [ ] **Step 1: Teste**

Chave = `cUF(2) + AAMM(4) + CNPJ(14) + mod(2)=65 + serie(3) + nNF(9) + tpEmis(1) + cNF(8)` + DV.

Usar um vetor conhecido (calcular DV com a mesma função e assertar comprimento 44 e só dígitos). Exemplo mínimo:

```ts
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildNfceAccessKey, nfceAccessKeyCheckDigit } from '@erp-360/mod-nfce';

describe('chave NFC-e', () => {
  it('monta 43 dígitos base e DV módulo 11', () => {
    const key = buildNfceAccessKey({
      cUf: '41',
      yearMonth: '2612',
      cnpj: '12345678000195',
      series: '1',
      number: 17,
      tpEmis: '1',
      cNf: '12345678',
    });
    assert.equal(key.length, 44);
    assert.match(key, /^[0-9]{44}$/);
    assert.equal(key.slice(20, 22), '65');
    assert.equal(nfceAccessKeyCheckDigit(key.slice(0, 43)), key.slice(43));
  });
});
```

- [ ] **Step 2: Implementar**

```ts
export function padDigits(value: string | number, size: number) {
  return String(value).replace(/\D/g, '').padStart(size, '0').slice(-size);
}

export function nfceAccessKeyCheckDigit(base43: string) {
  let weight = 2;
  let sum = 0;
  for (let i = base43.length - 1; i >= 0; i -= 1) {
    sum += Number(base43[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const mod = sum % 11;
  const digit = mod === 0 || mod === 1 ? 0 : 11 - mod;
  return String(digit);
}

export function buildNfceAccessKey(input: {
  cUf: string;
  yearMonth: string; // AAMM
  cnpj: string;
  series: string | number;
  number: number;
  tpEmis: string; // 1 normal
  cNf: string;
}) {
  const base = [
    padDigits(input.cUf, 2),
    padDigits(input.yearMonth, 4),
    padDigits(input.cnpj, 14),
    '65',
    padDigits(input.series, 3),
    padDigits(input.number, 9),
    padDigits(input.tpEmis, 1),
    padDigits(input.cNf, 8),
  ].join('');
  if (base.length !== 43) throw new Error('A base da chave NFC-e é inválida.');
  return `${base}${nfceAccessKeyCheckDigit(base)}`;
}
```

- [ ] **Step 3: Commit**

```bash
git add packages/modules/nfce apps/api/test/nfce-access-key.test.ts apps/api/scripts/run-tests.ts
git commit -m "Calcula a chave de acesso da NFC-e com dígito verificador."
```

---

### Task 3: XML não assinado

**Files:**
- Create: `packages/modules/nfce/src/xml.ts`
- Create: `apps/api/test/nfce-xml.test.ts`
- Modify: index + run-tests

- [ ] **Step 1: Teste**

`buildNfceInfXml(draft, accessKey)` retorna string com:
- `Id="NFe{chave}"`
- `<mod>65</mod>`
- `<tpNF>1</tpNF>`
- itens `det nItem`
- `<pag>` com `tPag` e `vPag`
- em homologação, texto de homologação em `infAdic` / `infCpl`

Assert: contém CNPJ do emitente, total formatado `##.##`, chave.

- [ ] **Step 2: Implementar montagem mínima**

Grupos: `ide`, `emit`, `dest` (opcional CPF), `det` (prod + imposto CSOSN default `102` + `ICMSSN102` ou equivalente simplificado), `total`, `transp` (`modFrete=9`), `pag`, `infAdic`, e nó `infNFeSupl` com `qrCode` + `urlChave` (URL de homologação padrão SEFAZ — constante configurável por UF no draft depois; v1: placeholder `https://www.fazenda.pr.gov.br/nfce/qrcode?p=` + chave para PR ou string genérica documentada).

Money no XML: centavos → `1.23` com 2 casas.

Escape XML como em `dfe-event.ts`.

Export `buildUnsignedNfceXml({ draft, accessKey })` → documento `<NFe>...</NFe>` **sem** Signature.

- [ ] **Step 3: Commit**

```bash
git commit -m "Monta o XML mínimo da NFC-e modelo 65 sem assinatura."
```

---

### Task 4: Assinatura A1

**Files:**
- Create: `packages/modules/nfce/src/sign.ts`
- Create: `apps/api/test/nfce-xml-sign.test.ts`
- Modify: index + run-tests

- [ ] **Step 1: Gerar chave de teste no próprio teste**

Usar `generateKeyPairSync('rsa', { modulusLength: 2048 })` + certificado self-signed via `node:crypto` se disponível, **ou** fixture PEM mínima no teste. Preferir gerar no teste para não versionar PFX.

Se gerar X509 for trabalhoso no Node puro, aceitar assinar só com privateKey e um PEM de certificado estático curto em `apps/api/test/fixtures/nfce-test-cert.pem` (certificado de teste, sem chave de produção).

- [ ] **Step 2: Implementar `signNfceXml`**

Espelhar `dfe-event.ts`:
- Digest SHA1 do bloco `infNFe` compactado
- C14N `http://www.w3.org/TR/2001/REC-xml-c14n-20010315`
- RSA-SHA1
- Inserir `<Signature>` antes de fechar `</NFe>`

```ts
export function signNfceXml(input: {
  unsignedXml: string;
  infNFeId: string; // NFe{chave}
  privateKeyPem: string;
  certificatePem: string;
}): string
```

- [ ] **Step 3: Teste**

XML assinado contém `<SignatureValue>`, `<X509Certificate>`, `Id="NFe..."`.

- [ ] **Step 4: Commit**

```bash
git commit -m "Assina o XML da NFC-e com certificado A1."
```

---

### Task 5: DANFE 80 colunas + outbox

**Files:**
- Create: `packages/modules/nfce/src/danfe.ts`
- Create: `packages/modules/nfce/src/outbox.ts`
- Create: `apps/api/test/nfce-danfe.test.ts`
- Modify: index + run-tests

- [ ] **Step 1: DANFE HTML**

`renderNfceDanfeHtml(input: { draft, accessKey, totals })` → HTML com:
- `@page` / `width: 80mm` / fonte mono
- emitente, chave, itens, totais, pagamentos
- aviso de homologação se `environment === 'homologation'`
- sem depender de imagem de produto

Teste: HTML contém nome do emitente, total formatado pt-BR, chave.

- [ ] **Step 2: Outbox mapper**

`toNfceSyncSalePayload(input: { device localSale, signedXml, draft, totals })` → objeto compatível com body `sales[]` de `POST /nfce/sync` (centavos, meansCode, etc.).

- [ ] **Step 3: Commit**

```bash
git commit -m "Gera DANFE NFC-e em 80 colunas e o payload de sync."
```

---

### Task 6: Verificação

- [ ] **Step 1: Rodar testes novos**

```bash
$env:DATABASE_NAME='erp360_test'; $env:NODE_ENV='test'
pnpm --filter @erp-360/api exec node --import tsx --test `
  test/nfce-sale.test.ts `
  test/nfce-access-key.test.ts `
  test/nfce-xml.test.ts `
  test/nfce-xml-sign.test.ts `
  test/nfce-danfe.test.ts
```

Expected: PASS.

- [ ] **Step 2: Commit só se houver correção**

Sem commit vazio.

---

## Self-review (plan vs spec)

| Spec | Task |
|---|---|
| XML assinado A1 sem SEFAZ | 3–4 |
| DANFE PDF 80 colunas (HTML imprimível) | 5 |
| Tipos/outbox para sync | 1, 5 |
| Desconto no fechamento | 1 |
| Sem Tauri / UI / transmissão | fora |

**Premissa fiscal v1:** ICMS Simplificado (CSOSN configurável, default `102`). Ajuste fino por UF entra em plano futuro quando houver emissão SEFAZ.
