# NFC-e / Frente de Caixa — Roadmap de planos

**Spec:** `docs/superpowers/specs/2026-12-11-nfce-caixa-contingencia-design.md`  
**Mock UI:** `docs/superpowers/mocks/2026-12-11-pdv-frente-caixa.html`

O escopo v1 cobre vários subsistemas independentes. Cada plano abaixo deve entregar software testável sozinho.

| Plano | Entrega | Dependências |
|---|---|---|
| **01 — Fundação nuvem** | Pacote `mod-nfce`, schema (dispositivo, série/faixa, documentos, caixa), APIs de registro/faixa/sync ingest, `stock_movements.source` inclui `nfce` | Nenhuma |
| **02 — Domínio compartilhado** | Montagem XML NFC-e + assinatura A1 (regras puras), DANFE PDF 80 colunas, tipos de outbox/venda | 01 |
| **03 — App Tauri + SQLite** | Scaffold Win/Linux, banco local, snapshot pull, outbox worker, cofre A1 | 01, 02 |
| **04 — UI Frente de Caixa** | Layout do mock, F-keys idle/venda, PAF, menus (suprimento/sangria/fechamento/formas) | 03 |
| **05 — Fechamento E2E** | Fecha venda (F6/F7/F8/F9/F3), baixa estoque, sync, reimpressão, divergência de estoque | 02–04 |

**Ordem recomendada:** 01 → 02 → 03 → 04 → 05.

| Status | Plano detalhado |
|---|---|
| ✅ Feito (master) | `docs/superpowers/plans/2026-12-11-nfce-01-fundacao-nuvem.md` |
| ✅ Feito (master) | `docs/superpowers/plans/2026-12-11-nfce-02-dominio-compartilhado.md` |
| ✅ Feito (master) | `docs/superpowers/plans/2026-12-11-nfce-03-app-tauri-sqlite.md` |
| ✅ Feito (master) | `docs/superpowers/plans/2026-12-11-nfce-04-ui-frente-caixa.md` |
| ✅ Feito | `docs/superpowers/plans/2026-12-11-nfce-05-fechamento-e2e.md` |

**Status v1:** planos **01–05** concluídos — NFC-e caixa completa no escopo v1 (fundação nuvem, domínio compartilhado, app Tauri/SQLite, UI frente de caixa, fechamento E2E).

**Próximas fases:** integração SEFAZ (autorização, contingência real, etc.) fica **fora do v1**, conforme a spec.
