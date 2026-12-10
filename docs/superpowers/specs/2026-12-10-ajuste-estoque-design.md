# Ajuste e carga inicial de estoque

## Para que serve

Na implantação e no dia a dia, a empresa informa ou corrige quantidade e custo médio dos itens que controlam estoque, sem NF-e e sem lançamento financeiro.

A tela **Estoque** lista os saldos e permite ajustar em modo absoluto (inventário / carga inicial) ou relativo (entra/sai com custo).

## O que já existe

- `stock_balances`: quantidade e custo médio por `(tenant, item)`.
- `stock_movements`: ledger hoje só ligado a documento/linha de **Entrada** NF-e.
- Lançamento de entrada recalcula CM com `nextAverage` (`packages/shared/src/utils/pricing.ts`).
- Catálogo mostra disponível e CM em **somente leitura**.
- Não há menu Estoque, ajuste, inventário nem carga inicial.
- Saída operacional (venda/OS) ainda não existe; estorno de entrada é a única saída atual.

## Decisões

- Identificadores em inglês. Rótulos e mensagens em português. Quantidade com 4 casas; custo com 4 casas (mesmo espírito do saldo atual). Dinheiro de valor em estoque = qty × CM, só exibição.
- Menu de primeiro nível **Estoque**. Rota `/stock`.
- Documento de ajuste (`stock_adjustments` + linhas), confirmado em **um passo** (sem rascunho persistente nesta entrega).
- Tipos: `opening` (carga inicial), `count` (inventário / saldo absoluto), `correction` (correção relativa).
- Modos de linha:
  - **absolute:** quantidade final + custo médio final; o sistema gera o movimento da diferença.
  - **relative:** quantidade com sinal (entrada positiva / saída negativa) + custo unitário na entrada; na saída, reduz qty e mantém o CM atual.
- Só estoque: sem título a pagar/receber, sem caixa, sem natureza de operação de compra.
- Só itens com `tracksStock`.
- Quantidade final ≥ 0. Custo médio / unitário ≥ 0.
- Motivo obrigatório (texto curto).
- Catálogo continua sem editar qty/CM.
- `stock_movements` ganha origem `inbound` | `adjustment`, com FKs cruzados nullable e check de consistência (entrada **ou** ajuste, não os dois, não nenhum).
- Lock `FOR UPDATE` no saldo na confirmação, no espírito do post de Entradas.
- Histórico: `GET /stock/:itemId/movements` (lista curta) para conferência; não é kardex completo.

## Fora desta entrega

- Integração financeira ou contábil do ajuste.
- Multi-depósito / localização.
- Baixa por venda, OS ou NF-e de saída.
- Importação CSV / planilha em massa.
- Rascunho salvo de ajuste para editar depois.
- Kardex completo com filtros avançados.
- Alterar qty/CM direto no formulário do item.

## Arquitetura

```
ListStock (/stock)
  → GET /stock
  → POST /stock/adjustments  (tipo, data, motivo, linhas)
       → valida
       → lock saldo
       → atualiza stock_balances
       → insere stock_adjustments + lines
       → insere stock_movements (source = adjustment)
  → GET /stock/:itemId/movements  (opcional no diálogo)
```

## Modelo de dados

### `stock_adjustments`

| Campo | Regra |
|---|---|
| `id`, `tenant_id` | PK / tenant |
| `type` | `opening` \| `count` \| `correction` |
| `occurred_on` | data civil do ajuste |
| `reason` | texto obrigatório, trim, até 500 chars |
| `created_by_user_id` | usuário que confirmou |
| `created_at` | instante |

### `stock_adjustment_lines`

| Campo | Regra |
|---|---|
| `adjustment_id`, `item_id` | refs |
| `mode` | `absolute` \| `relative` |
| `quantity` | absoluto: qty final; relativo: delta (≠ 0) |
| `unit_cost` | absoluto: CM final; relativo entrada: custo unitário informado; relativo saída: grava o CM atual do saldo (o CM do saldo não muda) |
| `quantity_before`, `average_cost_before` | snapshot |
| `quantity_after`, `average_cost_after` | snapshot |

Tipos `opening` e `count` usam linhas em modo `absolute`. Tipo `correction` usa `relative` (pode-se permitir absolute em `count`/`opening` apenas; `correction` só relative — regra fixa nesta entrega).

### `stock_movements` (evolução)

- `source`: `inbound` \| `adjustment`
- `document_id` / `line_id`: preenchidos se `inbound`
- `adjustment_id` / `adjustment_line_id`: preenchidos se `adjustment`
- Check: exatamente um dos pares preenchido
- Migração dos movimentos existentes: `source = inbound`

## Regras de cálculo

### Absoluto (`opening`, `count`)

Entrada na linha: quantidade final e custo médio final.

- Se qty e CM finais iguais ao saldo atual: recusar a linha (nada a fazer).
- Atualiza o saldo para `(quantity_after, average_cost_after)` (se qty final = 0, CM = 0).
- Delta qty = after − before. Grava **no máximo um** `stock_movements`:
  - delta > 0 → `in`, quantity = delta; se beforeQty = 0, `unit_cost = afterCm`; se beforeQty > 0, `unit_cost` é o valor que faz `nextAverage(beforeQty, beforeCm, delta, unitCost) == afterCm`.
  - delta < 0 → `out`, quantity = |delta|, `unit_cost = beforeCm`; CM do saldo fica `afterCm` (ou 0 se afterQty = 0).
  - delta = 0 e só CM muda → atualiza só o saldo; **não** cria movimento (o check atual exige qty > 0). A linha do ajuste e os snapshots permanecem.

### Relativo (`correction`)

- qty > 0: `in`; novo CM = `nextAverage(...)`; unit_cost informado (≥ 0).
- qty < 0: `out` de |qty|; CM do saldo inalterado; unit_cost do movimento = CM atual.
- Resultado qty < 0: erro.

## API

### `GET /stock`

Query: `page`, `limit`, `q` (nome/código). Só itens `tracksStock` do tenant, com left join no saldo (qty/CM 0 se ainda sem linha).

Item da lista: `itemId`, `name`, `sku` (ou código existente), `quantity`, `averageCost`, `stockValue` (qty × CM).

### `POST /stock/adjustments`

Body:

```ts
{
  type: 'opening' | 'count' | 'correction'
  occurredOn: string // YYYY-MM-DD
  reason: string
  lines: Array<{
    itemId: string
    mode: 'absolute' | 'relative'
    quantity: number  // absolute: final; relative: delta
    unitCost: number  // absolute: CM final; relative in: custo; relative out: ignorado/opcional
  }>
}
```

Valida combinação type/mode (`opening`/`count` → absolute; `correction` → relative). Confirma na hora. Resposta: ajuste criado + saldos afetados.

### `GET /stock/:itemId/movements`

Últimos N movimentos do item (entrada e ajuste), ordenados do mais recente. Campos: data, source, direction, quantity, unitCost, referência (número NF ou motivo do ajuste).

## UI

- `ListStock`: `ListShell`, busca, paginação, colunas acima, botão **Ajustar**.
- Diálogo de ajuste: tipo, data, motivo, linhas dinâmicas, preview do saldo/CM após, confirmar.
- Atalho de tipo **Carga inicial** pré-seleciona `opening`.
- Painel ou seção no diálogo: últimos movimentos do item selecionado (`GET .../movements`).
- `AppSidebar` + rota em `App.tsx`.

## Testes

- Unitário: absoluto 0→N; absoluto com redução; relativo entrada recalcula CM; relativo saída bloqueia negativo; mudança só de CM em absoluto.
- Integração: listagem; POST opening; POST correction; movimento com `source = adjustment`; POST de entrada NF-e ainda grava `source = inbound`.
- UI segue o padrão das listas; sem teste E2E obrigatório nesta entrega.

## Relação com Entradas

O post/estorno de NF-e continua responsável pelos movimentos `inbound`. Ajuste não cria documento de entrada nem altera títulos.
