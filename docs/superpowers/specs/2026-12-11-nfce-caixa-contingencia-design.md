# NFC-e — caixa com contingência (sem SEFAZ na v1)

## Para que serve

Permitir venda com NFC-e no ponto de atendimento mesmo quando a nuvem ou (no futuro) a SEFAZ estão inacessíveis. O operador usa **sempre o mesmo app de caixa**; ele prefere a nuvem e degrada para operação local automaticamente.

Na primeira entrega **não há transmissão à SEFAZ**: o XML é montado e assinado com certificado **A1** no caixa, a DANFE pode ser vista em **PDF 80 colunas** (testes) ou impressa em térmica (produção), e as vendas pendentes sincronizam com o ERP quando a nuvem voltar.

## O que já existe

- ERP nuvem: Fastify (`apps/api`) + React (`apps/ui`), monorepo pnpm/turbo.
- NF-e de entrada (DF-e), NFS-e, certificado A1 no servidor, estoque (`stock_balances` / `stock_movements` com `inbound` | `adjustment`).
- Faturamento de OS já prevê NFC-e como entrega futura (ainda não implementada).
- Não há PDV, série NFC-e, XML de saída ao consumidor nem app desktop.

## Decisões

- Contigência = falha de comunicação com **nuvem** e/ou **SEFAZ** (fase SEFAZ depois). Não é PDV “sempre offline” como produto separado.
- App de caixa único (Windows e Linux): **Tauri 2** + UI React + runtime local + **SQLite**.
- Online: usa nuvem; mantém snapshot local (catálogo, saldos, faixas de numeração).
- Sem nuvem: vende no SQLite, assina A1, imprime/exibe DANFE, enfileira **outbox**.
- Pacotes TS compartilhados com o monorepo (`@erp-360/shared`, futuro `@erp-360/mod-nfce`) para regras de documento, preço e estoque.
- Pagamentos na v1: **somente manuais** (dinheiro / PIX / cartão informado). Sem TEF.
- Estoque: baixa **local** na venda; no sync a nuvem aplica o movimento e registra divergência se o saldo nuvem não bater (venda assinada não é desfeita).
- Numeração: série por **dispositivo**; nuvem reserva **faixas**; sem faixa e sem nuvem → bloqueia nova venda.
- Impressão: um renderer DANFE → **PDF 80 colunas** (homologação/teste) e **ESC/POS** (produção).
- A1 fica no cofre local do app (chave privada não sobe à nuvem).
- Identificadores em inglês; rótulos e mensagens em português.
- ERP web continua como backoffice/consulta; o PDV do dia a dia é o app Tauri.

## Fora desta entrega

- Transmissão, cancelamento, inutilização e contingência fiscal oficial junto à SEFAZ.
- TEF / PIN-pad.
- Certificado A3 / token.
- Multi-empresa no mesmo app de caixa.
- Baixa de estoque “só após sync”.
- PWA como substituto do app desktop.

## Arquitetura

```
┌─────────────────────────────┐         ┌──────────────────────────┐
│  App Caixa (Tauri Win/Linux)│         │  ERP Nuvem               │
│  ├ UI React (PDV)           │  HTTPS  │  apps/api + apps/ui      │
│  ├ Runtime local            │◄───────►│  mod-nfce / sync         │
│  │  · API local             │  sync   │  backoffice / consulta   │
│  │  · SQLite                │         └──────────────────────────┘
│  │  · Outbox                │
│  ├ Assinador A1             │
│  └ Impressor (PDF | ESC/POS)│
└─────────────────────────────┘
         pacotes TS compartilhados
```

**Fronteiras**
- Nuvem: verdade após sync (documentos, estoque reconciliado, cadastros mestres, faixas).
- Caixa: verdade operacional no momento da venda (número da faixa local, saldo local, XML assinado).
- Dispositivo registrado (`deviceId` + credencial de tenant).

## Componentes

| Peça | Responsabilidade |
|---|---|
| UI PDV | Busca, carrinho, pagamento manual, fechar venda, reimpressão, status de sync |
| Runtime local | Modo online/offline, orquestração da venda, outbox, impressão |
| SQLite | Snapshot + vendas locais + outbox + faixas |
| Assinador A1 | Monta e assina XML NFC-e (sem transmitir na v1) |
| Impressor | DANFE → PDF 80 colunas e/ou ESC/POS |
| Sync worker | Push outbox; pull catálogo/saldos/séries |
| Nuvem `mod-nfce` | Ingesta sync, reconcilia estoque, consulta no ERP |

## Fluxo da venda

1. Validar itens, preços e saldo local.
2. Reservar próximo número da série/faixa do dispositivo.
3. Baixar estoque no SQLite.
4. Gerar XML → assinar A1 → persistir venda `signed_local`.
5. Emitir DANFE (PDF 80 colunas e/ou térmica).
6. Se nuvem ok: sync imediato; senão outbox `pending_sync`.
7. UI confirma sucesso mesmo com sync pendente.

**Estados locais:** `draft` → `signed_local` → `synced` | `sync_error` (retry).

## Numeração e sync

- Série NFC-e por dispositivo, cadastrada na nuvem.
- Pull de faixa (próximos N números); consumo local; no sync, confirma usados e repõe faixa.
- Outbox idempotente por (`deviceId`, `localSaleId`).
- Nuvem grava documento (XML assinado), pagamentos manuais e movimento de estoque de saída NFC-e.
- Rejeição de sync: permanece `sync_error` com motivo; não reutiliza número.

## Estoque

- Baixa local na confirmação da venda.
- Sync aplica a mesma baixa na nuvem.
- Divergência de saldo na nuvem → registra para ajuste; não invalida XML já assinado.
- Tela Estoque do ERP permanece para inventário/ajuste após sync.

## Erros e segurança

- Sem nuvem: opera local; indica sincronização pendente.
- Sem faixa: bloqueia fechamento.
- Falha A1: não grava `signed_local`.
- Falha de impressão: venda permanece; permite reimpressão.
- SQLite e A1 no perfil/cofre do app; sync autenticado.

## Stack

| Camada | Tecnologia |
|---|---|
| App desktop | Tauri 2 (Windows + Linux) |
| UI | React (alinhada ao `apps/ui`) |
| Runtime / API local | TypeScript (espírito Fastify/Node no host) |
| Banco local | SQLite + Drizzle (ou equivalente alinhado ao monorepo) |
| Nuvem | `apps/api` + pacote `mod-nfce` |
| Domínio compartilhado | `@erp-360/shared` + regras NFC-e compartilhadas |
| Sync | Outbox + HTTPS idempotente |
| DANFE | Renderer único → PDF 80 colunas / ESC/POS |

## Testes

- Unitário: XML, faixa/numeração, baixa local, outbox idempotente.
- Integração nuvem: sync aceita venda assinada e aplica estoque.
- Manual: venda online; derrubar API → venda local + PDF 80 colunas; restaurar → sync e conferência no ERP.

## Fases seguintes (não v1)

1. Transmissão SEFAZ + contingência fiscal oficial.
2. TEF.
3. Cancelamento / inutilização / eventos.
4. Ajustes finos de reconciliação de estoque e inutilização de faixas.
