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
      kind IN ('sale', 'cash_supply', 'cash_withdraw')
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
  name: string,
  definition: string,
): void {
  const columns = sqlite.prepare('PRAGMA table_info(device_config)').all() as Array<{
    name: string;
  }>;
  if (columns.some((column) => column.name === name)) {
    return;
  }
  sqlite.exec(`ALTER TABLE device_config ADD COLUMN ${name} ${definition}`);
}

export function migratePosDb(sqlite: Database.Database): void {
  sqlite.transaction(() => {
    sqlite.exec(MIGRATION_SQL);
    addColumn(sqlite, 'device_code', 'TEXT');
    addColumn(sqlite, 'operator_email', 'TEXT');
    addColumn(sqlite, 'emitter_tax_id', 'TEXT');
  })();
}
