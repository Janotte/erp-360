# NFC-e 03 — App Tauri + SQLite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scaffold do app de caixa Win/Linux (Tauri 2 + React), runtime local em Node (API + SQLite), snapshot pull da nuvem, outbox de sync, e cofre A1 — sem a UI completa do PDV (plano 04).

**Architecture:** `apps/pos` = shell Tauri (webview React). Sidecar/`local-server` Node em `127.0.0.1` reutiliza `@erp-360/mod-nfce` + `better-sqlite3` (Drizzle SQLite). Online: HTTPS para `apps/api` (`/nfce/*`, catálogo/estoque). Offline: opera no SQLite e enfileira outbox. A1 fica criptografado no app data dir.

**Tech Stack:** Tauri 2, React+Vite, Fastify local, Drizzle + better-sqlite3, `@erp-360/mod-nfce`, `node:crypto` (AES-GCM para cofre).

**Spec:** `docs/superpowers/specs/2026-12-11-nfce-caixa-contingencia-design.md`  
**Roadmap:** `docs/superpowers/plans/2026-12-11-nfce-roadmap.md`  
**Depende de:** planos 01 e 02 em `master`.

---

## Escopo e limites

**Inclui**
- Scaffold `apps/pos` (Tauri 2 + React TS) no monorepo pnpm.
- Servidor local Node (`apps/pos/local`) com SQLite, health, config de dispositivo, pull, outbox flush.
- Schema SQLite: config, catálogo/saldo cache, faixa, vendas locais, outbox, caixa, cofre A1 (metadados).
- Cofre A1: importar PFX/PEM, guardar chave/cert criptografados no disco do app.
- Worker simples: detectar nuvem, pull snapshot, push outbox.
- Shell React mínimo: status online/offline, deviceId, botões Pull / Flush / Importar A1 (não é o mock PDV completo).

**Fora**
- UI Frente de Caixa completa (F-keys, cupom) → plano 04.
- Fechamento E2E de venda com baixa → plano 05 (pode haver stub `POST /local/sales/sign-preview`).
- ESC/POS real; DANFE só via HTML já existente em mod-nfce.
- Transmissão SEFAZ.

---

## File map

| File | Responsibility |
|---|---|
| Create: `apps/pos/package.json` | App Tauri + scripts |
| Create: `apps/pos/src-tauri/**` | Config Rust Tauri 2, sidecar spawn |
| Create: `apps/pos/src/**` | React shell mínimo |
| Create: `apps/pos/local/package.json` | Runtime local (ou workspace package interno) |
| Create: `apps/pos/local/src/db/schema.ts` | Drizzle SQLite |
| Create: `apps/pos/local/src/db/client.ts` | Conexão better-sqlite3 |
| Create: `apps/pos/local/src/server.ts` | Fastify 127.0.0.1 |
| Create: `apps/pos/local/src/vault.ts` | Cofre A1 |
| Create: `apps/pos/local/src/sync/pull.ts` | Snapshot nuvem → SQLite |
| Create: `apps/pos/local/src/sync/push.ts` | Outbox → `POST /nfce/sync` |
| Create: `apps/pos/local/src/cloud.ts` | Cliente HTTP nuvem (token + device) |
| Create: `apps/api/test/nfce-pos-local*.test.ts` | Testes do runtime local (SQLite em tmp) |
| Modify: root `pnpm-workspace` / turbo se necessário | Já cobre `apps/*` |

---

### Task 1: Scaffold Tauri + React no monorepo

**Files:**
- Create: `apps/pos/**` (template react-ts)

- [ ] **Step 1: Gerar scaffold**

No diretório do monorepo (PowerShell), criar em `apps/pos`:

```powershell
cd c:\Projetos\erp-360
pnpm create tauri-app apps/pos --template react-ts --manager pnpm --yes
```

Se o CLI for interativo, usar flags equivalentes (`--template react-ts`). Identifier: `br.inf.hobby.erp360.pos`. Nome: `erp360-pos`.

Ajustar `apps/pos/package.json`:
- `"name": "@erp-360/pos"`
- scripts `dev`, `build`, `tauri`, `lint`
- dependency workspace `@erp-360/mod-nfce` e `@erp-360/shared` (para o shell futuro)

Garantir que `pnpm-workspace` inclui `apps/*` (já inclui).

- [ ] **Step 2: Instalar e smoke**

```powershell
pnpm install
pnpm --filter @erp-360/pos exec tsc -b --pretty false
```

Expected: typecheck do frontend ok (Rust/`tauri build` pode exigir toolchain; documentar `pnpm --filter @erp-360/pos tauri dev` como smoke manual).

- [ ] **Step 3: Commit**

```bash
git add apps/pos
git commit -m "Adiciona o scaffold Tauri do app de caixa NFC-e."
```

---

### Task 2: Schema SQLite + cliente

**Files:**
- Create: `apps/pos/local/package.json` (`@erp-360/pos-local`)
- Create: `apps/pos/local/src/db/schema.ts`
- Create: `apps/pos/local/src/db/client.ts`
- Create: `apps/pos/local/src/db/migrate.ts`

- [ ] **Step 1: Pacote local**

```json
{
  "name": "@erp-360/pos-local",
  "private": true,
  "type": "module",
  "main": "./src/server.ts",
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "start": "tsx src/server.ts",
    "test": "tsx --test test/**/*.test.ts"
  },
  "dependencies": {
    "@erp-360/mod-nfce": "workspace:*",
    "@erp-360/shared": "workspace:*",
    "better-sqlite3": "^11.0.0",
    "drizzle-orm": "^0.45.2",
    "fastify": "^5.12.5",
    "zod": "^4.0.0"
  }
}
```

(Ajustar versões às do monorepo.)

- [ ] **Step 2: Schema**

Tabelas SQLite (drizzle-orm/sqlite-core):

- `device_config` (singleton): `cloudBaseUrl`, `tenantHint`, `deviceId`, `accessToken`, `series`, `updatedAt`
- `catalog_items`: `itemId`, `code`, `sku`, `barcode`, `name`, `unitPrice` (centavos), `tracksStock`, `updatedAt`
- `stock_balances`: `itemId`, `quantity` (text/numeric), `averageCost`, `updatedAt`
- `number_ranges`: `id`, `series`, `startNumber`, `endNumber`, `nextNumber`
- `local_sales`: `localSaleId` PK, `series`, `number`, `status` (`draft|signed_local|synced|sync_error`), `signedXml`, `payloadJson`, `createdAt`, `syncedAt`, `lastError`
- `outbox`: `id`, `kind` (`sale|cash_supply|cash_withdraw`), `localId`, `bodyJson`, `status` (`pending|done|error`), `attempts`, `updatedAt`
- `cash_movements`: `localMovementId` PK, `type`, `amount`, `occurredAt`, `synced`
- `certificate_vault`: `id` fixed `default`, `certificatePemEnc`, `privateKeyPemEnc`, `taxId`, `validUntil`, `updatedAt`

- [ ] **Step 3: Abrir DB em path configurável**

`openPosDb(filePath: string)` → aplica migrate SQL embutido (string `CREATE TABLE IF NOT EXISTS ...`).

- [ ] **Step 4: Teste unitário tmp**

`apps/pos/local/test/db.test.ts`: cria arquivo temp, migrate, insert config, read back.

```bash
pnpm --filter @erp-360/pos-local test
```

- [ ] **Step 5: Commit**

```bash
git commit -m "Cria o schema SQLite do runtime local do caixa."
```

---

### Task 3: Cofre A1

**Files:**
- Create: `apps/pos/local/src/vault.ts`
- Create: `apps/pos/local/test/vault.test.ts`

- [ ] **Step 1: API do cofre**

```ts
export function sealPem(plain: string, secret: Buffer): string // base64 iv+ciphertext+tag
export function openPem(sealed: string, secret: Buffer): string
export function importCertificate(db, input: {
  certificatePem: string;
  privateKeyPem: string;
  taxId: string;
  validUntil: string;
  secret: Buffer;
}): void
export function loadSigningMaterial(db, secret: Buffer): {
  certificatePem: string;
  privateKeyPem: string;
  taxId: string;
}
```

AES-256-GCM com `node:crypto`. Secret deriva de variável `POS_VAULT_SECRET` (32+ bytes) ou arquivo no app data — para testes, secret fixo.

- [ ] **Step 2: Teste round-trip** seal/open + import/load.

- [ ] **Step 3: Commit**

```bash
git commit -m "Guarda o certificado A1 criptografado no cofre local do caixa."
```

---

### Task 4: Servidor local Fastify

**Files:**
- Create: `apps/pos/local/src/server.ts`
- Create: `apps/pos/local/src/routes/health.ts`
- Create: `apps/pos/local/src/routes/config.ts`
- Create: `apps/pos/local/src/routes/vault.ts`

- [ ] **Step 1: Rotas**

Bind **somente** `127.0.0.1` (porta default `47831`, env `POS_LOCAL_PORT`).

- `GET /health` → `{ ok: true, cloud: 'online'|'offline'|'unknown' }`
- `PUT /config` body: `{ cloudBaseUrl, deviceId, accessToken, series }`
- `GET /config` (sem devolver token completo — mascarado)
- `POST /vault/import` body: `{ certificatePem, privateKeyPem, taxId, validUntil }`
- `GET /vault/status` → `{ configured: boolean, taxId?, validUntil? }`

- [ ] **Step 2: Teste inject Fastify** (sem Tauri)

- [ ] **Step 3: Commit**

```bash
git commit -m "Sobe a API local do caixa em 127.0.0.1."
```

---

### Task 5: Pull snapshot + push outbox

**Files:**
- Create: `apps/pos/local/src/cloud.ts`
- Create: `apps/pos/local/src/sync/pull.ts`
- Create: `apps/pos/local/src/sync/push.ts`
- Create: `apps/pos/local/src/routes/sync.ts`

- [ ] **Step 1: Cliente nuvem**

`cloudFetch(config, path, init)` com `Authorization: Bearer ${accessToken}`.

Endpoints usados (já existentes no plano 01):
- `GET /nfce/devices`
- `POST /nfce/devices/:id/ranges` / `GET .../ranges/current`
- `POST /nfce/sync`

Para catálogo/estoque nesta fase: puxar via endpoints existentes se houver listagem autenticada de itens+saldos; **mínimo aceitável:** 
- pull de faixa (`ranges/current` + alocar se vazio)
- stubs de tabela catálogo preenchíveis por `POST /local/dev/seed-catalog` **somente em NODE_ENV=test**  
**OU** reutilizar `GET /stock` + `GET /catalog/items` da API nuvem (preferir isto se auth JWT do operador funcionar com o mesmo token).

Preferência: usar `GET /stock?limit=50` e `GET /catalog/items` (ou o contrato real do monorepo) para popular cache. Se o token do device for só NFCe, documentar que o config usa **JWT de usuário** do ERP na v1 do POS.

- [ ] **Step 2: Pull**

`POST /sync/pull`:
1. Ping cloud
2. Atualiza faixa local
3. Upsert catálogo/saldos
4. Return counts

- [ ] **Step 3: Push**

`POST /sync/push`:
1. Lê outbox `pending`
2. Monta body `sales` / `cashMovements`
3. `POST /nfce/sync`
4. Marca `duplicate|accepted` → outbox done + sale `synced`; `rejected` → error

- [ ] **Step 4: Enfileirar venda assinada (stub)**

`POST /sales/sign-and-queue` body mínimo (draft + usa cofre + `buildUnsignedNfceXml` + `signNfceXml` + `toNfceSyncSalePayload`):
- Consome `nextNumber` local da faixa
- Grava `local_sales` + outbox `sale`
- **Não** baixa estoque ainda de forma completa (plano 05); opcional reduzir saldo cache se `tracksStock`

- [ ] **Step 5: Testes com mock cloud** (http intercept ou servidor fake em test)

- [ ] **Step 6: Commit**

```bash
git commit -m "Sincroniza snapshot e outbox entre o caixa local e a nuvem."
```

---

### Task 6: Shell React + spawn do local server

**Files:**
- Modify: `apps/pos/src/App.tsx` (shell mínimo)
- Modify: `apps/pos/src-tauri/tauri.conf.json` / capabilities
- Modify: `apps/pos/src-tauri/src/lib.rs` ou main — sidecar/`Command` para iniciar `pos-local`

- [ ] **Step 1: UI mínima**

Tela com:
- Status cloud (poll `GET http://127.0.0.1:47831/health`)
- Formulário config (URL, deviceId, token)
- Botões: Salvar config · Importar A1 (textarea PEM) · Pull · Push
- Lista curta: outbox pendente / última mensagem

Estilo pode ser simples; layout PDV fica no plano 04.

- [ ] **Step 2: Sidecar**

Documentar e, se possível, configurar Tauri external bin / `Command::new("node")` apontando para `tsx apps/pos/local/src/server.ts` em dev.

Em Windows/Linux: script `pnpm --filter @erp-360/pos-local start` deve funcionar standalone.

- [ ] **Step 3: README curto** em `apps/pos/README.md`:

```
# Dev
pnpm --filter @erp-360/pos-local dev
pnpm --filter @erp-360/pos tauri dev
```

- [ ] **Step 4: Commit**

```bash
git commit -m "Liga o shell do caixa ao runtime local e aos comandos de sync."
```

---

### Task 7: Verificação

- [ ] **Step 1: Testes pos-local**

```bash
pnpm --filter @erp-360/pos-local test
```

Expected: PASS.

- [ ] **Step 2: Smoke manual**

1. Subir API nuvem + migrar 0070.
2. Registrar device + faixa via API.
3. Subir `pos-local`, configurar token, importar A1 de teste, pull, sign-and-queue, push.
4. Conferir documento na nuvem / movimento estoque se item com saldo.

- [ ] **Step 3: Commit só se houver correção**

---

## Self-review (plan vs spec)

| Spec (recorte app local) | Task |
|---|---|
| Tauri Win/Linux | 1, 6 |
| SQLite + runtime local | 2, 4 |
| Outbox + sync | 5 |
| Cofre A1 | 3 |
| Snapshot catálogo/saldo/faixa | 5 |
| UI PDV completa | plano 04 |
| Fechamento E2E | plano 05 |

**Premissa auth v1:** token JWT de usuário do ERP no `device_config` (não inventar OAuth de device nesta fase).
