# NFC-e 05 — Fechamento E2E Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Completar o fechamento da venda no PDV: desconto F8, baixa de estoque local, DANFE (preview/reimpressão), sync imediato quando a nuvem estiver ok, e divergência de estoque na nuvem sem invalidar XML já assinado.

**Architecture:** Estender `POST /sales/sign-and-queue` no `pos-local` para baixar `stock_balances` na mesma transação da assinatura. UI aplica desconto no draft (`discountAmount`) e abre DANFE HTML 80mm via `renderNfceDanfeHtml`. Após 201, tenta `POST /sync/push`. Na nuvem, sync deixa de rejeitar por saldo insuficiente: aplica até zerar e grava `nfce_stock_divergences`.

**Tech Stack:** `@erp-360/pos`, `@erp-360/pos-local`, `@erp-360/mod-nfce` (DANFE/sale), `apps/api` sync NFC-e, Drizzle/Postgres + SQLite.

**Spec:** `docs/superpowers/specs/2026-12-11-nfce-caixa-contingencia-design.md`  
**Roadmap:** `docs/superpowers/plans/2026-12-11-nfce-roadmap.md`  
**Depende de:** planos 01–04 em `master`.

---

## Escopo

**Inclui**
- F8: modal desconto (valor R$ no total da venda); aplica em `discountAmount` e ajusta pagamento.
- Fechamento F3/F6/F7/F9: já chama `sign-and-queue` (04) — garantir totais com desconto, meios corretos (F6 PIX / F7 Dinheiro / F9 Cartão / F3 default).
- Baixa estoque **local** no fechamento (itens `tracksStock`); bloquear se saldo local insuficiente (mensagem clara).
- Após assinatura: abrir DANFE HTML (`renderNfceDanfeHtml`) em janela imprimível; guardar última venda para reimpressão.
- Sync push automático pós-fechamento se health/cloud ok; senão outbox permanece pending.
- Nuvem: tabela `nfce_stock_divergences` + sync aplica movimento até saldo 0 e registra divergência (não rejeita venda assinada).
- Testes unitários/integração cobrindo baixa local, desconto, divergência, DANFE render mínimo.

**Fora**
- SEFAZ, TEF, ESC/POS nativo (HTML print basta), F11/F12, imagem produto.
- UI ERP para listar divergências (só persistir + API mínima GET se útil; backoffice rico = depois).

---

## File map

| File | Responsibility |
|---|---|
| Modify: `apps/pos/local/src/routes/sales.ts` | Baixa estoque local na transação sign-and-queue |
| Create: `apps/pos/local/src/sales/applyLocalStock.ts` | Função pura/tx: debitar saldos |
| Create: `apps/pos/local/test/sales-stock.test.ts` | Testes baixa local / insuficiência |
| Create: `apps/pos/src/pdv/modals/DiscountModal.tsx` | F8 desconto |
| Modify: `apps/pos/src/pdv/cart.ts` / `saleClose.ts` | Desconto no body e totais UI |
| Modify: `apps/pos/src/pdv/PdvApp.tsx` | Fluxo F8, DANFE, push, reprint |
| Create: `apps/pos/src/pdv/danfePreview.ts` | Monta HTML a partir da resposta/local sale |
| Create: `apps/pos/local/src/routes/sales-danfe.ts` ou estender sales | `GET /sales/:localSaleId/danfe` |
| Modify: `packages/modules/nfce` schema + migração API | `nfce_stock_divergences` |
| Modify: `apps/api/src/modules/nfce/sync.ts` | Divergência em vez de 409 estoque |
| Create/Modify: testes API sync divergência | |

---

### Task 1: Baixa de estoque local no fechamento

**Files:**
- Create: `apps/pos/local/src/sales/applyLocalStock.ts`
- Modify: `apps/pos/local/src/routes/sales.ts`
- Create: `apps/pos/local/test/sales-stock.test.ts`

- [ ] **Step 1: Função `applyLocalStockOut(tx, items)`**

Para cada `itemId` com qty agregada: se `catalog_items.tracksStock`, ler `stock_balances`, se `quantity < requested` → throw `InsufficientLocalStockError` com código/nome; senão `quantityAfter = quantity - requested` (string decimal 4 casas, mesmo espírito da nuvem).

- [ ] **Step 2: Chamar dentro da transaction de `sign-and-queue`** antes de consumir faixa/inserir sale (ou junto — se falhar estoque, não consome número).

Preferência: validar/debitar estoque **antes** de incrementar `nextNumber`, para não queimar número em falha de estoque.

- [ ] **Step 3: Testes** — item com estoque ok debitado; insuficiente → 409 `{ error: 'insufficient_stock', itemId, code }`; item sem tracksStock ignora.

- [ ] **Step 4: Commit**

```bash
pnpm --filter @erp-360/pos-local test
git commit -m "Baixa o estoque local no fechamento da NFC-e."
```

---

### Task 2: Desconto F8 no PDV

**Files:**
- Create: `apps/pos/src/pdv/modals/DiscountModal.tsx`
- Modify: `apps/pos/src/pdv/cart.ts` — opcional `discountCents` no estado da venda (em `PdvApp`, não necessariamente no cart)
- Modify: `apps/pos/src/pdv/saleClose.ts` — passar `discountAmount`; pagamento = `itemsTotal - discount`
- Modify: `apps/pos/src/pdv/PdvApp.tsx` / `usePdvKeys` — F8 abre modal (não fecha venda)
- Test: `apps/pos/src/pdv/saleClose.test.ts`

Regras v1:
- Desconto em **valor (centavos)** sobre o **total** da venda (não por item).
- `0 ≤ discount ≤ itemsTotal`.
- UI: input R$, F3 confirma, ESC cancela.
- Receipt/summary mostra desconto e total líquido.
- `buildSignAndQueueBody` inclui `discountAmount` e payment amount = total líquido.

- [ ] **Step 1–4: TDD saleClose + modal + wire F8 + commit**

```bash
pnpm --filter @erp-360/pos run test:pdv
pnpm --filter @erp-360/pos build
git commit -m "Aplica desconto F8 no cupom e no fechamento da NFC-e."
```

---

### Task 3: DANFE preview e reimpressão

**Files:**
- Modify: `apps/pos/local/src/routes/sales.ts` — após assinar, resposta inclui `accessKey` + campos necessários **ou**
- Create: `GET /sales/:localSaleId/danfe` → HTML usando `renderNfceDanfeHtml` a partir de `payloadJson`/`signedXml` + draft reconstruído
- Create: `apps/pos/src/pdv/danfePreview.ts` — `window.open` + `document.write(html)` + print
- Modify: `PdvApp` — após fechamento OK, abrir DANFE; menu ou atalho “Reimprimir última” (Menu ou botão no ConfirmClose success)

Nota: `renderNfceDanfeHtml` precisa de `draft`, `accessKey`, `totals`. Preferir persistir no `payloadJson` (já sync payload) ou reparse. Se payload sync já tiver draft-equivalent, mapear; senão guardar `danfeJson` em `local_sales` (coluna nova SQLite) — **preferência:** estender resposta de sign-and-queue com `{ ..., accessKey, danfeHtml }` gerado no servidor local (sem coluna extra).

- [ ] **Step 1: Servidor local retorna `danfeHtml` (ou gera via GET)**
- [ ] **Step 2: UI abre preview após venda; reimpressão da última `localSaleId`**
- [ ] **Step 3: Teste mínimo** — sign-and-queue response contém HTML com chave/total (inject)
- [ ] **Step 4: Commit**

```bash
git commit -m "Exibe e reimprime a DANFE HTML após o fechamento da NFC-e."
```

---

### Task 4: Sync push automático pós-venda

**Files:**
- Modify: `apps/pos/src/pdv/PdvApp.tsx` (ou `localApi`)
- Possibly: `apps/pos/local/src/routes/sync.ts` — já tem POST `/sync/push`

- [ ] **Step 1:** Após 201 do fechamento, chamar `POST /sync/push` (fire-and-forget com await + mensagem). Sucesso → “Sincronizado”; falha de rede → “Venda local ok; sync pendente”.
- [ ] **Step 2:** Atualizar badge outbox no header (já existe polling).
- [ ] **Step 3: Commit**

```bash
git commit -m "Dispara o sync da outbox logo após fechar a NFC-e."
```

---

### Task 5: Divergência de estoque na nuvem

**Files:**
- Modify: schema `@erp-360/mod-nfce` — tabela `nfce_stock_divergences`
- Nova migração Drizzle/SQL em `apps/api` (próximo número após 0070)
- Modify: `apps/api/src/modules/nfce/sync.ts`
- Test: `apps/api/test/` sync case estoque insuficiente

Comportamento (spec):
- XML/documento **sempre** aceitos se assinatura/faixa ok.
- Se `quantityAvailable < requested`: movimento `out` = `available` (pode ser 0); inserir divergência `{ documentId, itemId, quantityRequested, quantityAvailable, quantityShort }`.
- **Não** retornar 409 por estoque (substituir rejeição atual).
- Resposta sync: `accepted` + opcional `divergences: [...]` no payload da sale result.

- [ ] **Step 1: Schema + migração**
- [ ] **Step 2: Alterar sync + testes (rejeição → divergência)**
- [ ] **Step 3: Commit**

```bash
git commit -m "Registra divergência de estoque no sync da NFC-e sem rejeitar a venda."
```

---

### Task 6: Verificação E2E local + roadmap

- [ ] **Step 1:** Rodar  
  `pnpm --filter @erp-360/pos-local test`  
  `pnpm --filter @erp-360/pos run test:pdv`  
  `pnpm --filter @erp-360/pos build`  
  testes API NFC-e sync relevantes (`DATABASE_NAME=erp360_test` se necessário)
- [ ] **Step 2:** Atualizar roadmap 05 → ✅; próximo = fases SEFAZ (fora v1) ou nota “v1 completa”
- [ ] **Step 3: Commit roadmap**

```bash
git commit -m "Conclui o plano 05 de fechamento E2E da NFC-e."
```

---

## Self-review checklist

| Spec | Task |
|---|---|
| Baixa estoque local no fechamento | 1 |
| F8 desconto | 2 |
| DANFE PDF/HTML 80 colunas + reimpressão | 3 |
| Sync imediato / outbox | 4 |
| Divergência nuvem sem invalidar XML | 5 |
| F6/F7/F9/F3 meios | já 04; reforçar com desconto em 2 |
