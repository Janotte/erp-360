import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const deviceConfig = sqliteTable('device_config', {
  id: text('id').primaryKey(),
  cloudBaseUrl: text('cloud_base_url').notNull(),
  tenantHint: text('tenant_hint'),
  deviceId: text('device_id').notNull(),
  deviceCode: text('device_code'),
  operatorEmail: text('operator_email'),
  emitterTaxId: text('emitter_tax_id'),
  accessToken: text('access_token').notNull(),
  series: integer('series').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const catalogItems = sqliteTable('catalog_items', {
  itemId: text('item_id').primaryKey(),
  code: text('code').notNull(),
  sku: text('sku'),
  barcode: text('barcode'),
  name: text('name').notNull(),
  unitPrice: integer('unit_price').notNull(),
  tracksStock: integer('tracks_stock', { mode: 'boolean' }).notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const stockBalances = sqliteTable('stock_balances', {
  itemId: text('item_id').primaryKey(),
  quantity: text('quantity').notNull(),
  averageCost: integer('average_cost').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const numberRanges = sqliteTable('number_ranges', {
  id: text('id').primaryKey(),
  series: integer('series').notNull(),
  startNumber: integer('start_number').notNull(),
  endNumber: integer('end_number').notNull(),
  nextNumber: integer('next_number').notNull(),
});

export const localSales = sqliteTable('local_sales', {
  localSaleId: text('local_sale_id').primaryKey(),
  series: integer('series').notNull(),
  number: integer('number').notNull(),
  status: text('status', {
    enum: ['draft', 'signed_local', 'synced', 'sync_error'],
  }).notNull(),
  signedXml: text('signed_xml'),
  payloadJson: text('payload_json').notNull(),
  createdAt: text('created_at').notNull(),
  syncedAt: text('synced_at'),
  lastError: text('last_error'),
});

export const outbox = sqliteTable('outbox', {
  id: text('id').primaryKey(),
  kind: text('kind', {
    enum: ['sale', 'cash_supply', 'cash_withdraw'],
  }).notNull(),
  localId: text('local_id').notNull(),
  bodyJson: text('body_json').notNull(),
  status: text('status', { enum: ['pending', 'done', 'error'] }).notNull(),
  attempts: integer('attempts').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const cashMovements = sqliteTable('cash_movements', {
  localMovementId: text('local_movement_id').primaryKey(),
  type: text('type').notNull(),
  amount: integer('amount').notNull(),
  occurredAt: text('occurred_at').notNull(),
  synced: integer('synced', { mode: 'boolean' }).notNull(),
});

export const certificateVault = sqliteTable('certificate_vault', {
  id: text('id').primaryKey(),
  certificatePemEnc: text('certificate_pem_enc').notNull(),
  privateKeyPemEnc: text('private_key_pem_enc').notNull(),
  taxId: text('tax_id').notNull(),
  validUntil: text('valid_until').notNull(),
  updatedAt: text('updated_at').notNull(),
});
