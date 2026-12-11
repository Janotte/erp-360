# NFC-e 01 — Fundação nuvem Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Criar na nuvem o pacote `mod-nfce` com dispositivo de caixa, série/faixa de numeração, documento NFC-e (sem transmissão SEFAZ), movimentos de caixa e endpoints de registro/faixa/sync, além de estender `stock_movements` com origem `nfce`.

**Architecture:** Novo módulo Drizzle `@erp-360/mod-nfce` + rotas Fastify em `/nfce`. O caixa (planos 03+) registra o dispositivo, puxa faixas e empurra vendas/caixa via sync idempotente. Esta fase **não** monta XML, **não** cria Tauri e **não** implementa a UI do PDV.

**Tech Stack:** Fastify + Zod + Drizzle, `node:test` via `apps/api/scripts/run-tests.ts`, monorepo pnpm.

**Spec:** `docs/superpowers/specs/2026-12-11-nfce-caixa-contingencia-design.md`  
**Roadmap:** `docs/superpowers/plans/2026-12-11-nfce-roadmap.md`

---

## File map

| File | Responsibility |
|---|---|
| Create: `packages/modules/nfce/package.json` | Pacote `@erp-360/mod-nfce` |
| Create: `packages/modules/nfce/src/db/nfce.ts` | Tabelas: devices, series, number_ranges, documents, document_items, document_payments, cash_movements |
| Create: `packages/modules/nfce/src/index.ts` | Reexports |
| Modify: `packages/modules/inbound/src/db/inbound.ts` | Enum `stock_movement_source` + `nfce`; FKs opcionais para documento/linha NFC-e; check XOR atualizado |
| Create: `apps/api/src/db/migrations/0070_nfce_foundation.sql` | Migração |
| Modify: `apps/api/src/db/migrations/meta/_journal.json` | Entrada 0070 |
| Create: `apps/api/src/modules/nfce/devices.ts` | POST registrar dispositivo; GET listar |
| Create: `apps/api/src/modules/nfce/ranges.ts` | POST alocar faixa; GET status da série |
| Create: `apps/api/src/modules/nfce/sync.ts` | POST sync (venda + caixa) idempotente |
| Modify: `apps/api/src/app.ts` | Registrar rotas `/nfce` |
| Modify: `apps/api/package.json` / workspace | Dependência `@erp-360/mod-nfce` se necessário |
| Create: `apps/api/test/nfce-foundation.integration.test.ts` | Integração |
| Modify: `apps/api/scripts/run-tests.ts` | Incluir teste |

---

### Task 1: Pacote e schema Drizzle

**Files:**
- Create: `packages/modules/nfce/package.json`
- Create: `packages/modules/nfce/tsconfig.json` (espelhar `packages/modules/nfse`)
- Create: `packages/modules/nfce/src/db/nfce.ts`
- Create: `packages/modules/nfce/src/index.ts`
- Modify: root `pnpm-workspace` já cobre `packages/modules/*`

- [ ] **Step 1: Criar o pacote**

`packages/modules/nfce/package.json`:

```json
{
  "name": "@erp-360/mod-nfce",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "scripts": {
    "lint": "eslint ."
  },
  "dependencies": {
    "@erp-360/mod-catalog": "workspace:*",
    "@erp-360/mod-core": "workspace:*",
    "@erp-360/mod-financial": "workspace:*",
    "drizzle-orm": "^0.45.2"
  },
  "devDependencies": {
    "@erp-360/eslint-config": "workspace:*",
    "eslint": "^10.10.0",
    "typescript": "~6.0.2"
  }
}
```

Copiar `tsconfig.json` de `packages/modules/nfse`. Rodar `pnpm install` na raiz.

- [ ] **Step 2: Definir tabelas**

Criar `packages/modules/nfce/src/db/nfce.ts` com:

- `nfce_devices`: `id`, `tenantId`, `code` (ex. CAIXA01), `name`, `series` (varchar 3), `isActive`, `createdAt`; unique `(tenantId, code)`, unique `(tenantId, series)`.
- `nfce_number_ranges`: `id`, `tenantId`, `deviceId`, `series`, `startNumber` int, `endNumber` int, `nextNumber` int, `createdAt`; check `startNumber >= 1`, `endNumber >= startNumber`, `nextNumber >= startNumber`, `nextNumber <= endNumber + 1`.
- `nfce_documents`: `id`, `tenantId`, `deviceId`, `localSaleId` (varchar 64), `series`, `number` int, `status` enum `signed_local | synced | sync_error` (na nuvem após ingest: preferir `accepted` | `rejected` — usar `accepted` / `rejected` na nuvem), `occurredOn` date, `signedXml` text, `totalAmount` int (centavos), `discountAmount` int default 0, `createdAt`; unique `(tenantId, deviceId, localSaleId)`; unique `(tenantId, series, number)`.
- `nfce_document_items`: `id`, `tenantId`, `documentId`, `lineNumber` int, `itemId` uuid (FK catalog), `code`, `description`, `quantity` numeric(18,4), `unitPrice` int (centavos), `totalAmount` int; unique `(tenantId, documentId, lineNumber)`.
- `nfce_document_payments`: `id`, `tenantId`, `documentId`, `paymentMethodId` uuid nullable, `meansCode` varchar(2), `amount` int; check `amount > 0`.
- `nfce_cash_movements`: `id`, `tenantId`, `deviceId`, `localMovementId` varchar 64, `type` enum `supply | withdraw`, `amount` int, `occurredAt` timestamp, `createdAt`; unique `(tenantId, deviceId, localMovementId)`; check `amount > 0`.

Usar `tenantColumns` de `@erp-360/mod-core` no mesmo espírito dos outros módulos. Exportar enums e tabelas.

- [ ] **Step 3: Exportar**

`packages/modules/nfce/src/index.ts`:

```ts
export * from './db/nfce.ts';
```

- [ ] **Step 4: Commit**

```bash
git add packages/modules/nfce
git commit -m "Cria o pacote mod-nfce com o schema de dispositivo, faixa e documento."
```

---

### Task 2: Extender stock_movements + migração

**Files:**
- Modify: `packages/modules/inbound/src/db/inbound.ts` (`stockMovementSourceEnum`, `stockMovements`)
- Create: `apps/api/src/db/migrations/0070_nfce_foundation.sql`
- Modify: `apps/api/src/db/migrations/meta/_journal.json`

- [ ] **Step 1: Atualizar enum e FKs no Drizzle**

Em `stock_movements`:

- Incluir `'nfce'` em `stock_movement_source`.
- Colunas nullable: `nfceDocumentId`, `nfceDocumentItemId` (uuid).
- Atualizar o check XOR: exatamente um par preenchido entre `(documentId, lineId)` | `(adjustmentId, adjustmentLineId)` | `(nfceDocumentId, nfceDocumentItemId)`.

- [ ] **Step 2: Escrever SQL 0070**

Migração deve:

1. `CREATE TYPE` / alterar enum `stock_movement_source` para incluir `nfce` (no Postgres: criar tipo novo ou `ALTER TYPE ... ADD VALUE` — preferir `ADD VALUE IF NOT EXISTS` se a versão permitir; senão o padrão já usado no projeto).
2. Criar tabelas do `mod-nfce`.
3. `ALTER TABLE stock_movements` add colunas + FKs + dropar/recriar check XOR.

Espelhar o estilo de `0069_stock_adjustments.sql`.

- [ ] **Step 3: Journal**

Adicionar entrada `0070_nfce_foundation` em `_journal.json` com idx seguinte.

- [ ] **Step 4: Aplicar no banco de teste**

Rodar a migração como o projeto já faz em `prepare-database` / drizzle migrate (mesmo fluxo dos outros testes).

- [ ] **Step 5: Commit**

```bash
git add packages/modules/inbound/src/db/inbound.ts apps/api/src/db/migrations
git commit -m "Migra a fundação NFC-e e a origem nfce nos movimentos de estoque."
```

---

### Task 3: API — dispositivos e faixas

**Files:**
- Create: `apps/api/src/modules/nfce/devices.ts`
- Create: `apps/api/src/modules/nfce/ranges.ts`
- Modify: `apps/api/src/app.ts`
- Modify: `apps/api/package.json` (dependency `@erp-360/mod-nfce`)

- [ ] **Step 1: Registrar dispositivo**

`POST /nfce/devices` body:

```ts
z.object({
  code: z.string().trim().min(1).max(15),
  name: z.string().trim().min(1).max(60),
  series: z.string().regex(/^[0-9]{1,3}$/),
})
```

Autenticado (`autenticarETenant`). Insere `nfce_devices`. 409 se code ou series já existirem no tenant. Resposta: `{ id, code, name, series, isActive }`.

`GET /nfce/devices` lista do tenant.

- [ ] **Step 2: Alocar faixa**

`POST /nfce/devices/:deviceId/ranges` body:

```ts
z.object({
  size: z.number().int().min(1).max(500).default(50),
})
```

Lock do último range da série do device (ou max number dos documents + ranges). Aloca `[next, next+size-1]`, `nextNumber = start`. 404 se device inexistente/inativo.

`GET /nfce/devices/:deviceId/ranges/current` devolve a faixa com `nextNumber <= endNumber`, ou 404.

- [ ] **Step 3: Wire no app**

```ts
fastify.register(nfceDeviceRoutes, { prefix: '/nfce' });
fastify.register(nfceRangeRoutes, { prefix: '/nfce' });
```

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/modules/nfce apps/api/src/app.ts apps/api/package.json
git commit -m "Expõe registro de dispositivo NFC-e e alocação de faixa na API."
```

---

### Task 4: API — sync idempotente

**Files:**
- Create: `apps/api/src/modules/nfce/sync.ts`
- Modify: `apps/api/src/app.ts`

- [ ] **Step 1: Contrato do body**

`POST /nfce/sync` body:

```ts
z.object({
  deviceId: z.string().uuid(),
  sales: z.array(z.object({
    localSaleId: z.string().min(1).max(64),
    series: z.string(),
    number: z.number().int().positive(),
    occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    signedXml: z.string().min(1),
    discountAmount: z.number().int().nonnegative().default(0),
    items: z.array(z.object({
      lineNumber: z.number().int().positive(),
      itemId: z.string().uuid(),
      code: z.string(),
      description: z.string(),
      quantity: z.number().positive(),
      unitPrice: z.number().int().nonnegative(),
      totalAmount: z.number().int().nonnegative(),
    })).min(1),
    payments: z.array(z.object({
      paymentMethodId: z.string().uuid().optional(),
      meansCode: z.string().regex(/^[0-9]{2}$/),
      amount: z.number().int().positive(),
    })).min(1),
  })).default([]),
  cashMovements: z.array(z.object({
    localMovementId: z.string().min(1).max(64),
    type: z.enum(['supply', 'withdraw']),
    amount: z.number().int().positive(),
    occurredAt: z.string().datetime(),
  })).default([]),
})
```

- [ ] **Step 2: Semântica**

Para cada sale:

1. Se já existe `(tenantId, deviceId, localSaleId)` → retornar como `duplicate` (idempotente, 200).
2. Senão inserir document + items + payments.
3. Para cada item com `tracksStock`: lock saldo, baixa qty, insert `stock_movements` `source=nfce`, `direction=out`, `unitCost=averageCost` atual (CM inalterado na saída), FKs nfce.
4. Se saldo insuficiente na nuvem: ainda grava o documento; registra divergência em log/tabela simples `nfce_stock_divergences` (opcional nesta task: se aumentar escopo, criar tabela `nfce_stock_divergences` com documentId, itemId, quantityRequested, quantityAvailable — **incluir na migração 0070** se for nesta task; senão adiar para plano 05 e aqui **bloquear** sync da venda com 409 descrevendo o item — **decisão desta fundação:** gravar documento e movimento só até o disponível = 0, e inserir divergência; se qty local > saldo, movimento = saldo atual e divergence = diferença. Mais simples para fundação: **rejeitar a sale com erro de estoque** e não marcar duplicate — o caixa retenta. **Usar rejeição 409** nesta fase (divergência rica no plano 05).

Para cash: insert idempotente por `localMovementId`.

Resposta:

```ts
{
  sales: Array<{ localSaleId: string; status: 'accepted' | 'duplicate' | 'rejected'; reason?: string; documentId?: string }>,
  cashMovements: Array<{ localMovementId: string; status: 'accepted' | 'duplicate' | 'rejected'; reason?: string }>,
}
```

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/modules/nfce/sync.ts apps/api/src/app.ts
git commit -m "Aceita sync idempotente de vendas NFC-e e movimentos de caixa."
```

---

### Task 5: Testes de integração

**Files:**
- Create: `apps/api/test/nfce-foundation.integration.test.ts`
- Modify: `apps/api/scripts/run-tests.ts`

- [ ] **Step 1: Escrever testes**

Cobrir:

1. `POST /nfce/devices` cria dispositivo.
2. `POST .../ranges` aloca faixa size 10; `nextNumber === startNumber`.
3. `POST /nfce/sync` com uma venda (XML placeholder `<nfeProc/>`), um item tracksStock com saldo prévio, pagamento meansCode `01` → 200 accepted; saldo reduzido; movimento `source=nfce`.
4. Repetir sync com mesmo `localSaleId` → `duplicate`; saldo não muda de novo.
5. `POST` cash `supply` + replay → accepted depois duplicate.

Assert banco `erp360_test` como nos outros testes.

- [ ] **Step 2: Registrar no run-tests.ts**

Incluir `'test/nfce-foundation.integration.test.ts'`.

- [ ] **Step 3: Rodar**

```bash
# PowerShell
$env:DATABASE_NAME='erp360_test'; $env:NODE_ENV='test'
pnpm --filter @erp-360/api exec node --import tsx --test test/nfce-foundation.integration.test.ts
```

Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add apps/api/test/nfce-foundation.integration.test.ts apps/api/scripts/run-tests.ts
git commit -m "Cobre a fundação NFC-e com testes de dispositivo, faixa e sync."
```

---

## Self-review (plan vs spec)

| Spec (recorte fundação) | Task |
|---|---|
| Dispositivo + série | 1, 3 |
| Faixa de numeração | 1, 3 |
| Sync idempotente vendas/caixa | 1, 4, 5 |
| Estoque origem nfce | 2, 4, 5 |
| Sem SEFAZ / sem Tauri / sem UI PDV | explícito fora deste plano |
| XML real / DANFE / A1 local | plano 02 |
| PDV F-keys / PAF / formas | planos 04–05 |

**Desconto (F8):** regras de UI no plano 04; no sync, `discountAmount` em centavos já no contrato da Task 4.

**Formas de pagamento PDV:** edição no caixa = plano 04/05; sync só referencia `paymentMethodId` / `meansCode` existentes.
