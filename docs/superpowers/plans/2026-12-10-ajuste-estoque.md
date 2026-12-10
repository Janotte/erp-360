# Ajuste e carga inicial de estoque Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tela Estoque com listagem de saldos e `POST` de ajuste (carga inicial / inventário / correção), atualizando quantidade e custo médio sem NF-e nem financeiro.

**Architecture:** Novas tabelas `stock_adjustments` + `stock_adjustment_lines`. `stock_movements` ganha `source` e FKs opcionais para ajuste. API em `/stock` aplica regras absolutas/relativas com lock no saldo. UI `ListStock` + diálogo, menu e rota `/stock`.

**Tech Stack:** Fastify + Zod + Drizzle, React + React Query + Dialog, `nextAverage` / `round4` em `@erp-360/shared`, testes `node:test` via `apps/api/scripts/run-tests.ts`.

**Spec:** `docs/superpowers/specs/2026-12-10-ajuste-estoque-design.md`

---

## File map

| File | Responsibility |
|---|---|
| Create: `packages/modules/inbound/src/db/stock_adjustments.ts` | Enums + tabelas de ajuste |
| Modify: `packages/modules/inbound/src/db/inbound.ts` | `source` e FKs em `stock_movements` |
| Modify: `packages/modules/inbound/src/index.ts` | Reexport |
| Create: `apps/api/src/db/migrations/0069_stock_adjustments.sql` | Migração |
| Modify: `apps/api/src/db/migrations/meta/_journal.json` | Entrada 0069 |
| Modify: `apps/api/src/modules/inbound/post.ts` | Inserir movimentos com `source: 'inbound'` |
| Create: `packages/shared/src/utils/stockAdjustment.ts` | Cálculo absoluto/relativo puro |
| Modify: `packages/shared/src/index.ts` | Export |
| Create: `apps/api/test/stock-adjustment.test.ts` | Unitário do cálculo |
| Create: `apps/api/src/modules/stock/stock.ts` | Rotas GET/POST |
| Modify: `apps/api/src/app.ts` | Registrar `/stock` |
| Create: `apps/api/test/stock.integration.test.ts` | Integração |
| Modify: `apps/api/scripts/run-tests.ts` | Incluir testes |
| Create: `apps/ui/src/services/stock.ts` | Cliente |
| Create: `apps/ui/src/components/Stock/ListStock.tsx` | Lista + diálogo |
| Modify: `apps/ui/src/components/AppSidebar.tsx` | Menu Estoque |
| Modify: `apps/ui/src/App.tsx` | Rota `/stock` |

---

### Task 1: Schema e migração

**Files:**
- Create: `packages/modules/inbound/src/db/stock_adjustments.ts`
- Modify: `packages/modules/inbound/src/db/inbound.ts` (`stockMovements`)
- Modify: `packages/modules/inbound/src/index.ts`
- Create: `apps/api/src/db/migrations/0069_stock_adjustments.sql`
- Modify: `apps/api/src/db/migrations/meta/_journal.json`
- Modify: `apps/api/src/modules/inbound/post.ts` (e o insert de estorno no mesmo arquivo)

- [ ] **Step 1: Criar tabelas de ajuste**

Criar `packages/modules/inbound/src/db/stock_adjustments.ts`:

```ts
import { tenants, users } from '@erp-360/mod-core';
import { catalogItems } from '@erp-360/mod-catalog';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { tenantColumns } from './inbound.ts';

export const stockAdjustmentTypeEnum = pgEnum('stock_adjustment_type', [
  'opening',
  'count',
  'correction',
]);

export const stockAdjustmentModeEnum = pgEnum('stock_adjustment_mode', [
  'absolute',
  'relative',
]);

export const stockAdjustments = pgTable(
  'stock_adjustments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    type: stockAdjustmentTypeEnum('type').notNull(),
    occurredOn: date('occurred_on').notNull(),
    reason: text('reason').notNull(),
    createdByUserId: uuid('created_by_user_id').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    unique('stock_adjustments_id_tenant_id_unique').on(table.id, table.tenantId),
    foreignKey({
      name: 'stock_adjustments_tenant_fk',
      columns: [table.tenantId],
      foreignColumns: [tenants.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'stock_adjustments_user_fk',
      columns: [table.createdByUserId],
      foreignColumns: [users.id],
    }).onDelete('restrict'),
    check(
      'stock_adjustments_reason_check',
      sql`length(trim(${table.reason})) > 0 and length(${table.reason}) <= 500`,
    ),
  ],
);

export const stockAdjustmentLines = pgTable(
  'stock_adjustment_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    adjustmentId: uuid('adjustment_id').notNull(),
    itemId: uuid('item_id').notNull(),
    mode: stockAdjustmentModeEnum('mode').notNull(),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    unitCost: numeric('unit_cost', { precision: 15, scale: 4 }).notNull(),
    quantityBefore: numeric('quantity_before', { precision: 18, scale: 4 }).notNull(),
    averageCostBefore: numeric('average_cost_before', { precision: 15, scale: 4 }).notNull(),
    quantityAfter: numeric('quantity_after', { precision: 18, scale: 4 }).notNull(),
    averageCostAfter: numeric('average_cost_after', { precision: 15, scale: 4 }).notNull(),
  },
  (table) => [
    unique('stock_adjustment_lines_id_tenant_id_unique').on(table.id, table.tenantId),
    foreignKey({
      name: 'stock_adjustment_lines_adjustment_tenant_fk',
      columns: [table.adjustmentId, table.tenantId],
      foreignColumns: [stockAdjustments.id, stockAdjustments.tenantId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'stock_adjustment_lines_item_tenant_fk',
      columns: [table.itemId, table.tenantId],
      foreignColumns: [catalogItems.id, catalogItems.tenantId],
    }).onDelete('restrict'),
    check('stock_adjustment_lines_quantity_after_non_negative', sql`${table.quantityAfter} >= 0`),
    check('stock_adjustment_lines_unit_cost_non_negative', sql`${table.unitCost} >= 0`),
  ],
);
```

Se `tenantColumns` não for exportado de `inbound.ts`, copiar o mesmo padrão (`tenantId` uuid notNull) inline neste arquivo em vez de importar.

Exportar em `packages/modules/inbound/src/index.ts`:

```ts
export * from './db/stock_adjustments.ts';
```

- [ ] **Step 2: Evoluir `stock_movements`**

Em `packages/modules/inbound/src/db/inbound.ts`, adicionar enum e colunas:

```ts
export const stockMovementSourceEnum = pgEnum('stock_movement_source', [
  'inbound',
  'adjustment',
]);
```

Em `stockMovements`:

- `source: stockMovementSourceEnum('source').default('inbound').notNull()`
- `documentId` e `lineId` → **nullable**
- `adjustmentId: uuid('adjustment_id')`
- `adjustmentLineId: uuid('adjustment_line_id')`
- FK para `stock_adjustments` / `stock_adjustment_lines` (tenant composto), onDelete restrict
- Check:

```sql
(
  (source = 'inbound' and document_id is not null and line_id is not null
    and adjustment_id is null and adjustment_line_id is null)
  or
  (source = 'adjustment' and adjustment_id is not null and adjustment_line_id is not null
    and document_id is null and line_id is null)
)
```

Como `stock_adjustments` está em outro arquivo, importar as tabelas em `inbound.ts` **ou** definir o check só na SQL da migração e as FKs de ajuste na migração + Drizzle no arquivo de adjustments referenciando movements. Preferência: migração SQL completa; Drizzle espelha o estado final. Se circular import atrapalhar, declarar FKs de ajuste só no SQL e no Drizzle de `stockMovements` usar `.references` lazy / omitir FK Drizzle das cols de ajuste (manter check no SQL).

- [ ] **Step 3: Migração `0069_stock_adjustments.sql`**

```sql
CREATE TYPE "public"."stock_adjustment_type" AS ENUM('opening', 'count', 'correction');
--> statement-breakpoint
CREATE TYPE "public"."stock_adjustment_mode" AS ENUM('absolute', 'relative');
--> statement-breakpoint
CREATE TYPE "public"."stock_movement_source" AS ENUM('inbound', 'adjustment');
--> statement-breakpoint
CREATE TABLE "stock_adjustments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL,
  "type" "stock_adjustment_type" NOT NULL,
  "occurred_on" date NOT NULL,
  "reason" text NOT NULL,
  "created_by_user_id" uuid NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_adjustment_lines" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL,
  "adjustment_id" uuid NOT NULL,
  "item_id" uuid NOT NULL,
  "mode" "stock_adjustment_mode" NOT NULL,
  "quantity" numeric(18, 4) NOT NULL,
  "unit_cost" numeric(15, 4) NOT NULL,
  "quantity_before" numeric(18, 4) NOT NULL,
  "average_cost_before" numeric(15, 4) NOT NULL,
  "quantity_after" numeric(18, 4) NOT NULL,
  "average_cost_after" numeric(15, 4) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "source" "stock_movement_source" DEFAULT 'inbound' NOT NULL;
--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "adjustment_id" uuid;
--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "adjustment_line_id" uuid;
--> statement-breakpoint
ALTER TABLE "stock_movements" ALTER COLUMN "document_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "stock_movements" ALTER COLUMN "line_id" DROP NOT NULL;
--> statement-breakpoint
-- uniques, FKs, checks (reason, source xor, qty after >= 0, etc.)
UPDATE "stock_movements" SET "source" = 'inbound' WHERE "source" IS NULL;
```

Completar FKs/checks/uniques alinhados ao Drizzle. Registrar tag `0069_stock_adjustments` no `_journal.json` (idx 69).

- [ ] **Step 4: Atualizar inserts de movimento no post/estorno**

Em `apps/api/src/modules/inbound/post.ts`, em todo `insert(stockMovements)`, incluir `source: 'inbound'` e **não** enviar ids de ajuste. Conferir o insert do estorno no mesmo arquivo.

- [ ] **Step 5: Migrar**

Run: `pnpm --filter @erp-360/api db:migrate`

Expected: migrations applied successfully.

- [ ] **Step 6: Commit**

```bash
git add packages/modules/inbound apps/api/src/db/migrations apps/api/src/modules/inbound/post.ts
git commit -m "Cria o documento de ajuste de estoque e a origem dos movimentos."
```

---

### Task 2: Cálculo puro (TDD)

**Files:**
- Create: `packages/shared/src/utils/stockAdjustment.ts`
- Modify: `packages/shared/src/index.ts`
- Create: `apps/api/test/stock-adjustment.test.ts`
- Modify: `apps/api/scripts/run-tests.ts`

- [ ] **Step 1: Teste que falha**

Criar `apps/api/test/stock-adjustment.test.ts`:

```ts
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { applyStockAbsolute, applyStockRelative } from '@erp-360/shared';

describe('cálculo de ajuste de estoque', () => {
  it('carga absoluta de zero para N', () => {
    const result = applyStockAbsolute({
      quantityBefore: 0,
      averageCostBefore: 0,
      quantityAfter: 10,
      averageCostAfter: 5,
    });
    assert.equal(result.quantityAfter, 10);
    assert.equal(result.averageCostAfter, 5);
    assert.deepEqual(result.movement, {
      direction: 'in',
      quantity: 10,
      unitCost: 5,
    });
  });

  it('absoluto só altera CM sem movimento', () => {
    const result = applyStockAbsolute({
      quantityBefore: 10,
      averageCostBefore: 5,
      quantityAfter: 10,
      averageCostAfter: 7,
    });
    assert.equal(result.movement, null);
    assert.equal(result.averageCostAfter, 7);
  });

  it('absoluto recusa linha sem mudança', () => {
    assert.throws(() =>
      applyStockAbsolute({
        quantityBefore: 2,
        averageCostBefore: 3,
        quantityAfter: 2,
        averageCostAfter: 3,
      }),
    );
  });

  it('relativo entrada recalcula CM', () => {
    const result = applyStockRelative({
      quantityBefore: 10,
      averageCostBefore: 4,
      delta: 10,
      unitCost: 6,
    });
    assert.equal(result.quantityAfter, 20);
    assert.equal(result.averageCostAfter, 5);
    assert.equal(result.movement?.direction, 'in');
  });

  it('relativo saída bloqueia negativo', () => {
    assert.throws(() =>
      applyStockRelative({
        quantityBefore: 1,
        averageCostBefore: 4,
        delta: -2,
        unitCost: 0,
      }),
    );
  });

  it('relativo saída mantém CM', () => {
    const result = applyStockRelative({
      quantityBefore: 10,
      averageCostBefore: 4,
      delta: -3,
      unitCost: 0,
    });
    assert.equal(result.quantityAfter, 7);
    assert.equal(result.averageCostAfter, 4);
    assert.deepEqual(result.movement, {
      direction: 'out',
      quantity: 3,
      unitCost: 4,
    });
  });
});
```

Incluir em `run-tests.ts`.

- [ ] **Step 2: Rodar e ver falha**

Run: `pnpm --filter @erp-360/api exec node --import tsx --test test/stock-adjustment.test.ts`

Expected: FAIL (export inexistente).

- [ ] **Step 3: Implementar**

Criar `packages/shared/src/utils/stockAdjustment.ts`:

```ts
import { nextAverage, round4 } from './pricing.ts';

export type StockMovementDraft = {
  direction: 'in' | 'out';
  quantity: number;
  unitCost: number;
};

export type StockApplyResult = {
  quantityAfter: number;
  averageCostAfter: number;
  movement: StockMovementDraft | null;
};

export function unitCostForAbsoluteIn(input: {
  quantityBefore: number;
  averageCostBefore: number;
  delta: number;
  averageCostAfter: number;
}) {
  const { quantityBefore, averageCostBefore, delta, averageCostAfter } = input;
  if (delta <= 0) throw new Error('Delta inválido.');
  if (quantityBefore <= 0) return round4(averageCostAfter);
  return round4(
    (averageCostAfter * (quantityBefore + delta) - quantityBefore * averageCostBefore) /
      delta,
  );
}

export function applyStockAbsolute(input: {
  quantityBefore: number;
  averageCostBefore: number;
  quantityAfter: number;
  averageCostAfter: number;
}): StockApplyResult {
  const quantityBefore = round4(input.quantityBefore);
  const averageCostBefore = round4(input.averageCostBefore);
  const quantityAfter = round4(input.quantityAfter);
  let averageCostAfter = round4(input.averageCostAfter);
  if (quantityAfter < 0) throw new Error('A quantidade final não pode ser negativa.');
  if (averageCostAfter < 0) throw new Error('O custo médio final não pode ser negativo.');
  if (quantityAfter === 0) averageCostAfter = 0;
  if (quantityAfter === quantityBefore && averageCostAfter === averageCostBefore) {
    throw new Error('Informe uma quantidade ou custo médio diferente do saldo atual.');
  }
  const delta = round4(quantityAfter - quantityBefore);
  if (delta > 0) {
    return {
      quantityAfter,
      averageCostAfter,
      movement: {
        direction: 'in',
        quantity: delta,
        unitCost: unitCostForAbsoluteIn({
          quantityBefore,
          averageCostBefore,
          delta,
          averageCostAfter,
        }),
      },
    };
  }
  if (delta < 0) {
    return {
      quantityAfter,
      averageCostAfter,
      movement: {
        direction: 'out',
        quantity: round4(-delta),
        unitCost: averageCostBefore,
      },
    };
  }
  return { quantityAfter, averageCostAfter, movement: null };
}

export function applyStockRelative(input: {
  quantityBefore: number;
  averageCostBefore: number;
  delta: number;
  unitCost: number;
}): StockApplyResult {
  const quantityBefore = round4(input.quantityBefore);
  const averageCostBefore = round4(input.averageCostBefore);
  const delta = round4(input.delta);
  const unitCost = round4(input.unitCost);
  if (delta === 0) throw new Error('Informe uma quantidade diferente de zero.');
  if (delta > 0) {
    if (unitCost < 0) throw new Error('O custo unitário não pode ser negativo.');
    const quantityAfter = round4(quantityBefore + delta);
    const averageCostAfter = nextAverage(
      quantityBefore,
      averageCostBefore,
      delta,
      unitCost,
    );
    return {
      quantityAfter,
      averageCostAfter,
      movement: { direction: 'in', quantity: delta, unitCost },
    };
  }
  const outQty = round4(-delta);
  const quantityAfter = round4(quantityBefore - outQty);
  if (quantityAfter < 0) {
    throw new Error('A saída deixaria o estoque negativo.');
  }
  return {
    quantityAfter,
    averageCostAfter: quantityAfter === 0 ? 0 : averageCostBefore,
    movement: {
      direction: 'out',
      quantity: outQty,
      unitCost: averageCostBefore,
    },
  };
}
```

Exportar em `packages/shared/src/index.ts`.

- [ ] **Step 4: Passar o teste**

Run: `pnpm --filter @erp-360/api exec node --import tsx --test test/stock-adjustment.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/api/test/stock-adjustment.test.ts apps/api/scripts/run-tests.ts
git commit -m "Calcula ajuste absoluto e relativo de estoque sem tocar no banco."
```

---

### Task 3: API `/stock`

**Files:**
- Create: `apps/api/src/modules/stock/stock.ts`
- Modify: `apps/api/src/app.ts`
- Create: `apps/api/test/stock.integration.test.ts`
- Modify: `apps/api/scripts/run-tests.ts`

- [ ] **Step 1: Teste de integração que falha**

Criar empresa + item `tracksStock` + item sem estoque. Casos:

1. `GET /stock` → item com qty/CM 0 (sem saldo) aparece; item sem `tracksStock` não.
2. `POST /stock/adjustments` tipo `opening`, linha absolute 10 @ 5 → 200; saldo 10/5; movimento `source=adjustment`, `direction=in`.
3. `POST` `correction` relative +5 @ 7 → CM ponderado; movimento `in`.
4. `POST` saída maior que saldo → 400.
5. `GET /stock/:itemId/movements` → traz o ajuste (motivo na referência).

Espelhar fixtures de `nfse-list.integration.test.ts` / catálogo (`createCompany`, insert `catalogItems` + measure se obrigatório).

- [ ] **Step 2: Rodar e ver falha**

Run: `pnpm --filter @erp-360/api exec node --import tsx --test test/stock.integration.test.ts`

Expected: rota 404.

- [ ] **Step 3: Implementar rotas**

Criar `apps/api/src/modules/stock/stock.ts`:

- Hook `autenticarETenant`
- `GET /` com `listPageQuery` + `q`; join `catalogItems` left `stockBalances` where `tracksStock`; busca `ilike` name/code/sku; `stockValue` = qty * CM (números)
- `POST /adjustments` body Zod:

```ts
z.object({
  type: z.enum(['opening', 'count', 'correction']),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().min(1).max(500),
  lines: z.array(z.object({
    itemId: z.string().uuid(),
    mode: z.enum(['absolute', 'relative']),
    quantity: z.number(),
    unitCost: z.number().nonnegative(),
  })).min(1),
})
```

Validar type/mode: `opening|count` ⇒ todas absolute; `correction` ⇒ todas relative.

Transação:

1. Insert `stock_adjustments`
2. Para cada linha: lock item + saldo (`FOR UPDATE`); garantir linha de saldo (insert 0 se faltar); `applyStockAbsolute` / `applyStockRelative`; update saldo; insert line com snapshots; se `movement`, insert `stock_movements` com `source: 'adjustment'` e ids do ajuste (document/line null)
3. Erros com `error.status = 400|404`

- `GET /:itemId/movements` — últimos 50, order by `createdAt` desc; left join ajuste para `reason` ou documento inbound para número/chave; campo `reference` string.

Registrar: `fastify.register(stockRoutes, { prefix: '/stock' })`.

- [ ] **Step 4: Passar integração**

Run: `pnpm --filter @erp-360/api exec node --import tsx --test test/stock.integration.test.ts test/stock-adjustment.test.ts`

Expected: PASS. Rodar também um teste de post de entrada existente que grava movimento (se houver cobertura) ou checar no código que `source: 'inbound'` está no insert.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/stock apps/api/src/app.ts apps/api/test/stock.integration.test.ts apps/api/scripts/run-tests.ts
git commit -m "Expõe listagem e confirmação de ajuste de estoque na API."
```

---

### Task 4: UI Estoque

**Files:**
- Create: `apps/ui/src/services/stock.ts`
- Create: `apps/ui/src/components/Stock/ListStock.tsx`
- Modify: `apps/ui/src/components/AppSidebar.tsx`
- Modify: `apps/ui/src/App.tsx`

- [ ] **Step 1: Cliente**

Criar `apps/ui/src/services/stock.ts` com tipos alinhados à API e:

```ts
export const stockService = {
  list: async (filter: { page?: number; limit?: number; q?: string }) => { /* GET /stock */ },
  adjust: async (body: StockAdjustmentInput) => { /* POST /stock/adjustments */ },
  movements: async (itemId: string) => { /* GET /stock/:itemId/movements */ },
};
```

Mensagens de erro em português a partir de `body.message`.

- [ ] **Step 2: `ListStock`**

Espelhar `ListNfse` / `ListItems`:

- `ListPageHeader` título **Estoque**, descrição curta
- Busca `q`, paginação
- Colunas: código, nome, disponível, custo médio, valor
- Botão **Ajustar** / **Carga inicial**
- Diálogo: `type` select (`opening` com atalho), `occurredOn`, `reason`, linhas (item select ou item pré-escolhido da linha, mode conforme tipo, quantity, unitCost), preview local usando as mesmas funções se exportadas ao UI **ou** só texto “ao confirmar o saldo será atualizado”
- Preferência: importar `applyStockAbsolute` / `applyStockRelative` de `@erp-360/shared` para preview no cliente
- Ao focar um item na linha do diálogo, `useQuery` de movements
- Confirmar → `stockService.adjust` → toast → invalidate `['stock']`

- [ ] **Step 3: Menu e rota**

`AppSidebar`: item **Estoque** (ícone `Warehouse` ou `Packages` do lucide), perto de Catálogo.

`App.tsx`: rota autenticada `/stock` → `<ListStock />`.

- [ ] **Step 4: Commit**

```bash
git add apps/ui/src/services/stock.ts apps/ui/src/components/Stock apps/ui/src/components/AppSidebar.tsx apps/ui/src/App.tsx
git commit -m "Adiciona a tela de estoque com carga inicial e ajuste."
```

---

### Task 5: Verificação final

- [ ] **Step 1: Testes API**

Run: `pnpm --filter @erp-360/api exec node --import tsx --test test/stock-adjustment.test.ts test/stock.integration.test.ts`

Expected: PASS.

- [ ] **Step 2: Smoke manual**

1. Abrir `/stock` — itens com controle de estoque.
2. Carga inicial: qty 10, CM 5 → lista atualiza.
3. Correção +2 @ custo diferente → CM ponderado.
4. Tentativa de saída > saldo → erro.
5. Movimentos do item mostram o ajuste; entrada NF-e antiga (se houver) permanece `inbound`.

- [ ] **Step 3: Commit só se houver correção de smoke**

Sem commit vazio.

---

## Self-review (plan vs spec)

| Spec | Task |
|---|---|
| Menu/rota Estoque | 4 |
| GET lista saldos | 3–4 |
| POST opening/count/correction | 2–3 |
| Absolute + relative | 2 |
| Sem financeiro | 3 (só estoque) |
| Evolução `stock_movements` | 1 |
| GET movements | 3–4 |
| Catálogo só leitura | sem mudança |
| Testes unit + integração | 2–3 |

Sem TBD de implementação: fórmula do `unitCost` absoluto documentada em `unitCostForAbsoluteIn`; type/mode travados na validação Zod.
