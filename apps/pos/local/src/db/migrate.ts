import type Database from 'better-sqlite3';

const MIGRATION_SQL = `
  CREATE TABLE IF NOT EXISTS device_config (
    id TEXT PRIMARY KEY NOT NULL,
    cloud_base_url TEXT NOT NULL,
    tenant_hint TEXT,
    device_id TEXT NOT NULL,
    device_code TEXT,
    operator_email TEXT,
    emitter_tax_id TEXT,
    access_token TEXT NOT NULL,
    series INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS catalog_items (
    item_id TEXT PRIMARY KEY NOT NULL,
    code TEXT NOT NULL,
    sku TEXT,
    barcode TEXT,
    name TEXT NOT NULL,
    unit_price INTEGER NOT NULL,
    tracks_stock INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS stock_balances (
    item_id TEXT PRIMARY KEY NOT NULL,
    quantity TEXT NOT NULL,
    average_cost INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS number_ranges (
    id TEXT PRIMARY KEY NOT NULL,
    series INTEGER NOT NULL,
    start_number INTEGER NOT NULL,
    end_number INTEGER NOT NULL,
    next_number INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS local_sales (
    local_sale_id TEXT PRIMARY KEY NOT NULL,
    series INTEGER NOT NULL,
    number INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (
      status IN ('draft', 'signed_local', 'synced', 'sync_error')
    ),
    signed_xml TEXT,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    synced_at TEXT,
    last_error TEXT
  );

  CREATE TABLE IF NOT EXISTS outbox (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (
      kind IN (
        'sale',
        'cash_supply',
        'cash_withdraw',
        'cash_session',
        'non_fiscal_document',
        'document_print'
      )
    ),
    local_id TEXT NOT NULL,
    body_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'done', 'error')),
    attempts INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cash_movements (
    local_movement_id TEXT PRIMARY KEY NOT NULL,
    type TEXT NOT NULL,
    amount INTEGER NOT NULL,
    occurred_at TEXT NOT NULL,
    synced INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS certificate_vault (
    id TEXT PRIMARY KEY NOT NULL,
    certificate_pem_enc TEXT NOT NULL,
    private_key_pem_enc TEXT NOT NULL,
    tax_id TEXT NOT NULL,
    valid_until TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

function addColumn(
  sqlite: Database.Database,
  table: string,
  name: string,
  definition: string,
): void {
  const columns = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  if (columns.some((column) => column.name === name)) {
    return;
  }
  sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
}

function widenOutboxKinds(sqlite: Database.Database): void {
  const row = sqlite
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'outbox'")
    .get() as { sql: string } | undefined;
  if (!row || row.sql.includes('cash_session')) {
    return;
  }
  sqlite.exec(`
    CREATE TABLE outbox_next (
      id TEXT PRIMARY KEY NOT NULL,
      kind TEXT NOT NULL CHECK (
        kind IN (
          'sale',
          'cash_supply',
          'cash_withdraw',
          'cash_session',
          'non_fiscal_document',
          'document_print'
        )
      ),
      local_id TEXT NOT NULL,
      body_json TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'done', 'error')),
      attempts INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    INSERT INTO outbox_next (id, kind, local_id, body_json, status, attempts, updated_at)
      SELECT id, kind, local_id, body_json, status, attempts, updated_at FROM outbox;
    DROP TABLE outbox;
    ALTER TABLE outbox_next RENAME TO outbox;
  `);
}

const SESSION_SQL = `
  CREATE TABLE IF NOT EXISTS cash_sessions (
    local_session_id TEXT PRIMARY KEY NOT NULL,
    number INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
    operator_name TEXT NOT NULL,
    opening_amount INTEGER NOT NULL,
    opened_at TEXT NOT NULL,
    closed_at TEXT,
    counted_amount INTEGER,
    difference_amount INTEGER,
    reconciled_at TEXT,
    issuer_json TEXT NOT NULL,
    device_code TEXT,
    synced INTEGER NOT NULL DEFAULT 0
  );

  CREATE UNIQUE INDEX IF NOT EXISTS cash_sessions_one_open
    ON cash_sessions(status) WHERE status = 'open';

  CREATE TABLE IF NOT EXISTS non_fiscal_documents (
    local_document_id TEXT PRIMARY KEY NOT NULL,
    local_session_id TEXT NOT NULL,
    number INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (
      kind IN ('opening', 'supply', 'withdraw', 'reconciliation', 'closing')
    ),
    source_local_id TEXT,
    issued_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    synced INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS document_prints (
    local_print_id TEXT PRIMARY KEY NOT NULL,
    local_document_id TEXT NOT NULL,
    printed_at TEXT NOT NULL,
    copy_number INTEGER NOT NULL,
    synced INTEGER NOT NULL DEFAULT 0
  );
`;

export function migratePosDb(sqlite: Database.Database): void {
  sqlite.transaction(() => {
    sqlite.exec(MIGRATION_SQL);
    sqlite.exec(SESSION_SQL);
    widenOutboxKinds(sqlite);
    addColumn(sqlite, 'device_config', 'device_code', 'TEXT');
    addColumn(sqlite, 'device_config', 'operator_email', 'TEXT');
    addColumn(sqlite, 'device_config', 'emitter_tax_id', 'TEXT');
    addColumn(sqlite, 'local_sales', 'local_session_id', 'TEXT');
    addColumn(sqlite, 'cash_movements', 'local_session_id', 'TEXT');
    addColumn(sqlite, 'cash_movements', 'reason', 'TEXT');
    addColumn(sqlite, 'cash_movements', 'means_code', 'TEXT');
  })();
}
