# NFC-e — caixa com contingência (sem SEFAZ na v1)

## Para que serve

Permitir venda com NFC-e no ponto de atendimento mesmo quando a nuvem ou (no futuro) a SEFAZ estão inacessíveis. O operador usa **sempre o mesmo app de caixa**; ele prefere a nuvem e degrada para operação local automaticamente.

Na primeira entrega **não há transmissão à SEFAZ**: o XML é montado e assinado com certificado **A1** no caixa, a DANFE pode ser vista em **PDF 80 colunas** (testes) ou impressa em térmica (produção), e as vendas pendentes sincronizam com o ERP quando a nuvem voltar.

A **Frente de Caixa** opera por teclado (F-keys), com layout de cupom, menus fiscais/operacionais e configuração de formas de pagamento do PDV.

## O que já existe

- ERP nuvem: Fastify (`apps/api`) + React (`apps/ui`), monorepo pnpm/turbo.
- NF-e de entrada (DF-e), NFS-e, certificado A1 no servidor, estoque (`stock_balances` / `stock_movements` com `inbound` | `adjustment`).
- Formas comerciais `payment_methods` + catálogo fiscal `means_of_payment` (tPag), com flags `useInPos` e afins.
- Faturamento de OS já prevê NFC-e como entrega futura (ainda não implementada).
- Não há PDV, série NFC-e, XML de saída ao consumidor nem app desktop.

## Decisões

- Contigência = falha de comunicação com **nuvem** e/ou **SEFAZ** (fase SEFAZ depois). Não é PDV “sempre offline” como produto separado.
- App de caixa único (Windows e Linux): **Tauri 2** + UI React + runtime local + **SQLite**.
- Online: usa nuvem; mantém snapshot local (catálogo, saldos, faixas de numeração).
- Sem nuvem: vende no SQLite, assina A1, imprime/exibe DANFE, enfileira **outbox**.
- Pacotes TS compartilhados com o monorepo (`@erp-360/shared`, futuro `@erp-360/mod-nfce`) para regras de documento, preço e estoque.
- Pagamentos na v1: **manuais** (dinheiro / PIX / cartão informado via atalhos e formas ativas do PDV). Sem TEF.
- Formas de pagamento do PDV reutilizam `payment_methods` + `means_of_payment` (não criar catálogo paralelo); a tela do caixa configura uso no PDV (ativo, índice/tPag, gerar receber, dias, atalho F6 no PIX quando couber).
- Estoque: baixa **local** na venda; no sync a nuvem aplica o movimento e registra divergência se o saldo nuvem não bater (venda assinada não é desfeita).
- Numeração: série por **dispositivo**; nuvem reserva **faixas**; sem faixa e sem nuvem → bloqueia nova venda.
- Impressão: um renderer DANFE → **PDF 80 colunas** (homologação/teste) e **ESC/POS** (produção).
- A1 fica no cofre local do app (chave privada não sobe à nuvem).
- Identificadores em inglês; rótulos e mensagens em português.
- ERP web continua como backoffice/consulta; o PDV do dia a dia é o app Tauri.
- Escopo UI v1 (**C**): shell + venda + PAF Informações + suprimento/sangria/fechamento + formas de pagamento + atalhos F6/F7/F8/F9 (cartão) operacionais; **fora** importar orçamento/OS e imagem do produto (só reserva de layout).

## Fora desta entrega

- Transmissão, cancelamento, inutilização e contingência fiscal oficial junto à SEFAZ.
- TEF / PIN-pad.
- Certificado A3 / token.
- Multi-empresa no mesmo app de caixa.
- Importar orçamento (F11) e importar ordem de serviço (F12) — botões visíveis, ação “em breve” ou desabilitada.
- Imagem do produto no cupom (espaço reservado vazio).
- Baixa de estoque “só após sync”.
- PWA como substituto do app desktop.

## Arquitetura

```
┌─────────────────────────────┐         ┌──────────────────────────┐
│  App Caixa (Tauri Win/Linux)│         │  ERP Nuvem               │
│  ├ UI React (PDV / F-keys)  │  HTTPS  │  apps/api + apps/ui      │
│  ├ Runtime local            │◄───────►│  mod-nfce / sync         │
│  │  · API local             │  sync   │  backoffice / consulta   │
│  │  · SQLite                │         │  payment_methods         │
│  │  · Outbox                │         └──────────────────────────┘
│  ├ Assinador A1             │
│  └ Impressor (PDF | ESC/POS)│
└─────────────────────────────┘
         pacotes TS compartilhados
```

**Fronteiras**
- Nuvem: verdade após sync (documentos, estoque reconciliado, cadastros mestres, faixas, formas de pagamento).
- Caixa: verdade operacional no momento da venda (número da faixa local, saldo local, XML assinado, movimentos de caixa locais).
- Dispositivo registrado (`deviceId` + credencial de tenant).

## Componentes

| Peça | Responsabilidade |
|---|---|
| UI PDV | Frente de caixa (topo/corpo/rodapé), F-keys, modais, cupom |
| Runtime local | Modo online/offline, venda, caixa (suprimento/sangria), outbox, impressão |
| SQLite | Snapshot + vendas + outbox + faixas + movimentos de caixa locais |
| Assinador A1 | Monta e assina XML NFC-e (sem transmitir na v1) |
| Impressor | DANFE → PDF 80 colunas e/ou ESC/POS |
| Sync worker | Push outbox (vendas + caixa); pull catálogo/saldos/séries/formas |
| Nuvem `mod-nfce` | Ingesta sync, reconcilia estoque, consulta no ERP |

## UI — Frente de Caixa

Referência visual: [`docs/superpowers/mocks/2026-12-11-pdv-frente-caixa.html`](../mocks/2026-12-11-pdv-frente-caixa.html) (protótipo HTML). A UI do app Tauri segue esse layout e comportamento de teclado.

### Estrutura (como no mock)

```
┌ header: Frente de Caixa · loja · status · caixa · operador · relógio ┐
├ quantidade (− / +) │ busca (código, descrição, EAN/GTIN/SKU)          │
├────────────────────┴──────────────────────────────────────────────────┤
│  cupom (tabela # · código · descrição · qtde · vl unit · vl total)   │
│  resumo: itens | quantidade                          TOTAL grande     │
│                                              │ foto + código + nome   │
│                                              │ + preço unitário       │
├──────────────────────────────────────────────────────────────────────┤
│  footer F-keys (botões grandes; F11/F12 reservados/desabilitados)    │
└──────────────────────────────────────────────────────────────────────┘
```

- **Header** escuro: título, loja, indicador online/offline, caixa, operador, horário.
- **Entrada:** quantidade com (−)/(+) e busca com autofocus; Enter adiciona; F5 consulta sem adicionar.
- **Corpo em duas colunas:** esquerda = cupom + totais; direita = painel do produto (foto reservada na v1 + detalhes + preço unitário em destaque).
- **Rodapé:** grade de F-keys; primeira ação (F2 idle / F3 em venda) em destaque verde; F11/F12 visíveis e desabilitados (“Reservado”).
- Seleção de linha no cupom atualiza o painel do produto.
- Cores/tipografia do mock (fundo `#eef2f7`, header/footer `#142238`, total verde, preço azul) são a base visual do PDV — não o chrome padrão do ERP web.

### Rodapé (F-keys)

**Idle (sem venda aberta)**

| Tecla | Ação |
|---|---|
| F2 | Abre NFC-e |
| F5 | Consulta preço |
| F9 | Menu fiscal |
| F10 | Menu |
| F11 | Importa orçamento *(reservado)* |
| F12 | Importa ordem de serviço *(reservado)* |

**Em venda**

| Tecla | Ação |
|---|---|
| F3 | Fecha NFC-e |
| F5 | Consulta preço |
| F6 | Fecha no PIX |
| F7 | Fecha no dinheiro |
| F8 | Desconto |
| F9 | Fecha no cartão |
| F10 | Menu |
| F11 | Importa orçamento *(reservado)* |
| F12 | Importa ordem de serviço *(reservado)* |

Inclusão: selecionar item + informar quantidade → adiciona à lista do cupom.

### F9 Menu fiscal (idle) — Identificação do PAF-NFC-e

Modal **Informações**:

- **Empresa desenvolvedora:** CNPJ, razão social, endereço, telefone, contato.
- **PAF-NFC-e:** nome comercial e versão.
- **Arquitetura do sistema de gestão:** tipo de armazenamento; dados integralmente armazenados fora do estabelecimento em equipamento diverso do especificado.
- **Arquitetura do PAF-NFC-e:** tipo de armazenamento = PAF-NFC-e interno; programa integralmente executado no estabelecimento em equipamento diverso do especificado.

Textos/valores de conformidade configuráveis (ou constantes de build) para não hardcodar só na UI.

### F10 Menu

Modais com **ESC | Voltar** e **F3 | Confirmar**.

**Suprimento de caixa**  
Campo: valor do reforço.

**Sangria de caixa**  
Campo: valor da retirada.

**Fechamento de caixa**  
- Datas: inicial e final.  
- Horas: inicial e final.  
- Checkboxes: Caixas · Relacionar contas recebidas · Exportar para PDF.

**Formas de pagamento**  
Grade editável alinhada a `payment_methods` / `means_of_payment`:

| Ativo | Forma | Meio (tPag) | Gerar receber | Dias venc. | Extras |
|---|---|---|---|---|---|
| ☐ | Dinheiro | 01 | ☐ | | |
| ☐ | Cartão crédito | 03 | ☐ | 30 | |
| ☐ | Cartão débito | 04 | ☐ | 1 | |
| ☐ | PIX | 20 | ☐ | 0 | Manual/Estático · Finalização com F6 |
| ☐ | … | select tPag | ☐ | | |

Linhas extras para novas formas. Persistência na nuvem (com cache local para o PDV).

## Fluxo da venda

1. F2 abre venda (ou início implícito ao adicionar o primeiro item — preferência: **F2 abre** explicitamente).
2. Busca/seleção + quantidade → item no cupom; estoque local ainda não baixa (baixa no fechamento).
3. F8 aplica desconto (regras a detalhar no plano: item ou total, % ou valor).
4. F6 / F7 / F9 (cartão) / F3: fechar com a forma escolhida (manual, sem TEF).
5. Reservar número da faixa; baixar estoque local; gerar XML → assinar A1 → `signed_local`.
6. DANFE (PDF 80 colunas e/ou térmica).
7. Sync imediato se nuvem ok; senão outbox `pending_sync`.

**Estados locais da venda:** `draft` → `signed_local` → `synced` | `sync_error` (retry).

## Numeração e sync

- Série NFC-e por dispositivo, cadastrada na nuvem.
- Pull de faixa (próximos N números); consumo local; no sync, confirma usados e repõe faixa.
- Outbox idempotente por (`deviceId`, `localSaleId`) e eventos de caixa (`cash_supply`, `cash_withdraw`, fechamento).
- Nuvem grava documento (XML assinado), pagamentos manuais e movimento de estoque de saída NFC-e.
- Rejeição de sync: permanece `sync_error` com motivo; não reutiliza número.

## Estoque

- Baixa local na **confirmação** da venda (fechamento).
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
| UI | React (alinhada ao `apps/ui`), foco em teclado |
| Runtime / API local | TypeScript (espírito Fastify/Node no host) |
| Banco local | SQLite + Drizzle (ou equivalente alinhado ao monorepo) |
| Nuvem | `apps/api` + pacote `mod-nfce` |
| Domínio compartilhado | `@erp-360/shared` + regras NFC-e compartilhadas |
| Pagamentos | `payment_methods` + `means_of_payment` existentes |
| Sync | Outbox + HTTPS idempotente |
| DANFE | Renderer único → PDF 80 colunas / ESC/POS |

## Testes

- Unitário: XML, faixa/numeração, baixa local, outbox idempotente, atalhos de pagamento.
- Integração nuvem: sync aceita venda assinada e aplica estoque; formas POS; movimentos de caixa.
- Manual: idle/venda com F-keys; PDF 80 colunas; PAF Informações; suprimento/sangria; derrubar API → venda local → sync.

## Fases seguintes (não v1)

1. Transmissão SEFAZ + contingência fiscal oficial.
2. TEF.
3. Cancelamento / inutilização / eventos.
4. Importar orçamento e ordem de serviço (F11/F12).
5. Imagem do produto no cupom.
6. Ajustes finos de reconciliação de estoque e inutilização de faixas.
