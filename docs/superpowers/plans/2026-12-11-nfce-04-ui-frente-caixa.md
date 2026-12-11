# NFC-e 04 — UI Frente de Caixa Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir o shell mínimo do `apps/pos` pela Frente de Caixa do mock (layout + F-keys + modais PAF/Menu), integrada ao runtime local (`127.0.0.1:47831`) e ao catálogo SQLite — sem fechar venda E2E completo (plano 05).

**Architecture:** React no `apps/pos` espelhando `docs/superpowers/mocks/2026-12-11-pdv-frente-caixa.html`. Estado idle vs venda. Busca no cache local via novas rotas do `pos-local`. F2 abre venda; Enter adiciona item; F5 consulta preço; F9/F10 abrem modais. Fechamento F3/F6/F7/F8/F9 cartão e DANFE ficam stub/visíveis e chamam placeholders ou `sign-and-queue` mínimo se o body estiver pronto — **fechamento fiscal completo = plano 05**.

**Tech Stack:** React + Vite (`@erp-360/pos`), Fastify local (`@erp-360/pos-local`), CSS do mock.

**Spec:** `docs/superpowers/specs/2026-12-11-nfce-caixa-contingencia-design.md`  
**Mock:** `docs/superpowers/mocks/2026-12-11-pdv-frente-caixa.html`  
**Depende de:** plano 03 em `master`.

---

## Escopo

**Inclui**
- Layout PDV (header, qty+busca, cupom, painel produto, footer F-keys).
- Idle vs em venda (troca de F-keys).
- Busca local (código/nome/sku/barcode) + adicionar ao cupom.
- F5 consulta preço sem adicionar.
- Modal PAF Informações (F9 idle).
- Modal Menu (F10): suprimento, sangria, fechamento, formas — UI operacional; persistência de caixa via rotas locais novas.
- F11/F12 desabilitados “Reservado”.
- Tela/config atual (token, A1) acessível por atalho no Menu ou rota `/settings` simples.

**Fora (plano 05)**
- Assinatura/fechamento NFC-e completo com pagamento F6/F7/F9, desconto F8 aplicado de verdade no XML, DANFE preview/print, baixa estoque reconciliada.

Nesta fase: F3/F6/F7/F8/F9(em venda) podem abrir modal “Confirmar fechamento (próxima entrega)” **ou** chamar `sign-and-queue` com pagamento manual default se o implementador conseguir com pouco risco — **preferência do plano: UI + carrinho + menus; fechamento = botão que enfileira stub e mostra mensagem**, detalhe fiscal no 05.

---

## File map

| File | Responsibility |
|---|---|
| Create: `apps/pos/src/pdv/PdvApp.tsx` | Shell PDV |
| Create: `apps/pos/src/pdv/PdvHeader.tsx` | Header status/caixa/relógio |
| Create: `apps/pos/src/pdv/PdvEntry.tsx` | Qty + busca |
| Create: `apps/pos/src/pdv/PdvReceipt.tsx` | Tabela cupom + totais |
| Create: `apps/pos/src/pdv/PdvProductPanel.tsx` | Foto placeholder + detalhes |
| Create: `apps/pos/src/pdv/PdvFooter.tsx` | F-keys idle/venda |
| Create: `apps/pos/src/pdv/modals/*` | PAF, Menu, Suprimento, Sangria, Fechamento, Formas, Settings |
| Create: `apps/pos/src/pdv/usePdvKeys.ts` | Captura F2–F12 |
| Create: `apps/pos/src/pdv/localApi.ts` | Cliente HTTP local |
| Create: `apps/pos/src/pdv/pdv.css` | Estilos do mock |
| Modify: `apps/pos/src/App.tsx` / `main.tsx` | Renderizar PdvApp |
| Modify: `apps/pos/local/src/routes/*` | GET `/catalog/search`, POST `/cash/supply|withdraw`, etc. |
| Create: `apps/pos/local/test/catalog-search.test.ts` | Busca local |
| Create: `apps/pos/src/pdv/*.test.ts` opcional | Lógica pura de carrinho se extraída |

---

### Task 1: Rotas locais de catálogo e caixa

**Files:**
- Create: `apps/pos/local/src/routes/catalog.ts`
- Create: `apps/pos/local/src/routes/cash.ts`
- Modify: `apps/pos/local/src/server.ts`
- Create: `apps/pos/local/test/catalog-cash.test.ts`

- [ ] **Step 1: GET `/catalog/search?q=`**

Busca em `catalog_items` por `code`, `sku`, `barcode`, `name` (LIKE case-insensitive). Limite 20. Join saldo opcional.

- [ ] **Step 2: Caixa**

- `POST /cash/supply` `{ amountCents }` → grava `cash_movements` + outbox `cash_supply`
- `POST /cash/withdraw` `{ amountCents }` → idem `cash_withdraw`
- `GET /cash/movements?from=&to=` (lista simples para fechamento)

- [ ] **Step 3: GET `/paf/info`**

Retorna JSON estático/configurável (desenvolvedora + PAF + arquitetura) — constantes em `apps/pos/local/src/paf.ts`.

- [ ] **Step 4: Testes + commit**

```bash
pnpm --filter @erp-360/pos-local test
git commit -m "Expõe busca de catálogo, caixa e informações PAF no runtime local."
```

---

### Task 2: Cliente local + estado do carrinho

**Files:**
- Create: `apps/pos/src/pdv/localApi.ts`
- Create: `apps/pos/src/pdv/cart.ts` (funções puras: addLine, totals)
- Create: `apps/pos/src/pdv/cart.test.ts` (node:test ou vitest se já houver; preferir teste em `apps/pos/local/test` se vitest ausente — ou `node --import tsx --test` apontando para cart.test.ts)

- [ ] **Step 1: cart.ts**

```ts
export type CartLine = {
  key: string;
  itemId: string;
  code: string;
  name: string;
  quantity: number;
  unitPrice: number; // centavos
};

export function addCartLine(lines: CartLine[], input: Omit<CartLine, 'key'>): CartLine[]
export function cartTotals(lines: CartLine[]): { count: number; units: number; totalCents: number }
```

- [ ] **Step 2: localApi wrappers** search, cash, paf, health, sync status.

- [ ] **Step 3: Commit**

```bash
git commit -m "Adiciona o cliente local e a lógica pura do carrinho do PDV."
```

---

### Task 3: Layout PDV (visual do mock)

**Files:**
- Create components listed in file map
- Create `pdv.css` from mock styles
- Wire `main.tsx` → `<PdvApp />`

- [ ] **Step 1: Montar UI estática + estado React**

- Header: título, loja (config ou “Loja”), status cloud, caixa/série, clock
- Entry: qty ±, search autofocus, message live
- Body: receipt table + summary; product panel (placeholder sem imagem real)
- Footer: 6 botões conforme `saleOpen`

- [ ] **Step 2: Interações**

- Enter na busca → search API → se 1 hit, add; se vários, pegar o primeiro exact code/barcode senão first
- Click row → seleciona e atualiza painel
- F5 → consulta e atualiza painel **sem** add

- [ ] **Step 3: Commit**

```bash
git commit -m "Monta a Frente de Caixa no layout do mock PDV."
```

---

### Task 4: F-keys e modais

**Files:**
- `usePdvKeys.ts`
- modals: `PafInfoModal`, `MenuModal`, `SupplyModal`, `WithdrawModal`, `CloseCashModal`, `PaymentMethodsModal` (UI; persistência formas = editar lista local mock ou GET futuro — v1: formulário visual + toast “salvo localmente” em `localStorage` se API nuvem payment-methods for pesada)

- [ ] **Step 1: usePdvKeys**

Previne default F2–F12 quando modal fechado; despacha ações.

Idle: F2 abre venda (`saleOpen=true`, limpa carrinho). F9 PAF. F10 Menu.  
Venda: F3/F6/F7/F8/F9 → `onCloseAttempt(method)`. F10 Menu.

- [ ] **Step 2: Modais**

- PAF: consome `GET /paf/info`
- Suprimento/Sangria: ESC volta, F3 confirma → POST cash
- Fechamento: campos data/hora/checkboxes; F3 gera resumo texto/PDF window.print simples da lista GET `/cash/movements`
- Formas: tabela como spec (UI); salvar em `localStorage` chave `pos.paymentMethods` nesta fase

- [ ] **Step 3: Settings**

Entrada no Menu: “Configuração / A1” reutiliza formulários do App antigo (config + vault).

- [ ] **Step 4: Commit**

```bash
git commit -m "Liga F-keys, PAF e menus operacionais da Frente de Caixa."
```

---

### Task 5: Stub de fechamento + verificação

- [ ] **Step 1: onCloseAttempt**

Se carrinho vazio → mensagem. Senão modal confirmar; ao confirmar, chama `POST /sales/sign-and-queue` com body montado a partir do carrinho + pagamento default (`meansCode` 01 dinheiro / 20 PIX / 03 cartão conforme tecla) **se** o endpoint atual aceitar o shape; senão apenas `console` + mensagem “Fechamento completo no plano 05” e manter botão funcionalmente “quase”.

**Preferência:** integrar `sign-and-queue` de verdade com issuer mínimo vindo do config/vault taxId e endereço placeholder — só se não explodir escopo. Caso contrário stub claro.

- [ ] **Step 2: Testes pos-local + smoke Vite build**

```bash
pnpm --filter @erp-360/pos-local test
pnpm --filter @erp-360/pos build
```

- [ ] **Step 3: Commit se houver ajuste**

```bash
git commit -m "Conecta o fechamento preliminar do PDV ao runtime local."
```

---

## Self-review

| Spec UI | Task |
|---|---|
| Layout mock | 3 |
| F-keys idle/venda | 4 |
| PAF | 4 |
| Menu suprimento/sangria/fechamento/formas | 1, 4 |
| Busca + cupom | 1–3 |
| F11/F12 reservados | 3–4 |
| Fechamento fiscal E2E | plano 05 |
