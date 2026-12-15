import { catalogItems } from '@erp-360/mod-catalog';
import { tenantColumns } from '@erp-360/mod-core';
import { paymentMethods } from '@erp-360/mod-financial';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const nfceDocumentStatusEnum = pgEnum('nfce_document_status', [
  'accepted',
  'rejected',
]);

export const nfceCashMovementTypeEnum = pgEnum('nfce_cash_movement_type', [
  'supply',
  'withdraw',
]);

export const nfceCashSessionStatusEnum = pgEnum('nfce_cash_session_status', [
  'open',
  'closed',
]);

export const nfceNonFiscalKindEnum = pgEnum('nfce_non_fiscal_kind', [
  'opening',
  'supply',
  'withdraw',
  'reconciliation',
  'closing',
]);

export const nfceDevices = pgTable(
  'nfce_devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    code: varchar('code', { length: 20 }).notNull(),
    name: varchar('name', { length: 60 }).notNull(),
    series: varchar('series', { length: 3 }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    unique('nfce_devices_id_tenant_id_unique').on(table.id, table.tenantId),
    unique('nfce_devices_tenant_code_unique').on(table.tenantId, table.code),
    unique('nfce_devices_tenant_series_unique').on(table.tenantId, table.series),
  ],
);

export const nfceNumberRanges = pgTable(
  'nfce_number_ranges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    deviceId: uuid('device_id').notNull(),
    series: varchar('series', { length: 3 }).notNull(),
    startNumber: integer('start_number').notNull(),
    endNumber: integer('end_number').notNull(),
    nextNumber: integer('next_number').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    unique('nfce_number_ranges_id_tenant_id_unique').on(table.id, table.tenantId),
    foreignKey({
      name: 'nfce_number_ranges_device_tenant_fk',
      columns: [table.deviceId, table.tenantId],
      foreignColumns: [nfceDevices.id, nfceDevices.tenantId],
    }).onDelete('restrict'),
    check('nfce_number_ranges_start_check', sql`${table.startNumber} >= 1`),
    check(
      'nfce_number_ranges_end_check',
      sql`${table.endNumber} >= ${table.startNumber}`,
    ),
    check(
      'nfce_number_ranges_next_start_check',
      sql`${table.nextNumber} >= ${table.startNumber}`,
    ),
    check(
      'nfce_number_ranges_next_end_check',
      sql`${table.nextNumber} <= ${table.endNumber} + 1`,
    ),
  ],
);

export const nfceDocuments = pgTable(
  'nfce_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    deviceId: uuid('device_id').notNull(),
    localSaleId: varchar('local_sale_id', { length: 64 }).notNull(),
    series: varchar('series', { length: 3 }).notNull(),
    number: integer('number').notNull(),
    status: nfceDocumentStatusEnum('status').notNull(),
    occurredOn: date('occurred_on').notNull(),
    signedXml: text('signed_xml').notNull(),
    totalAmount: integer('total_amount').notNull(),
    discountAmount: integer('discount_amount').default(0).notNull(),
    sessionId: uuid('session_id'),
    localSessionId: varchar('local_session_id', { length: 64 }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    unique('nfce_documents_id_tenant_id_unique').on(table.id, table.tenantId),
    unique('nfce_documents_tenant_device_sale_unique').on(
      table.tenantId,
      table.deviceId,
      table.localSaleId,
    ),
    unique('nfce_documents_tenant_series_number_unique').on(
      table.tenantId,
      table.series,
      table.number,
    ),
    foreignKey({
      name: 'nfce_documents_device_tenant_fk',
      columns: [table.deviceId, table.tenantId],
      foreignColumns: [nfceDevices.id, nfceDevices.tenantId],
    }).onDelete('restrict'),
  ],
);

export const nfceDocumentItems = pgTable(
  'nfce_document_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    documentId: uuid('document_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    itemId: uuid('item_id').notNull(),
    code: varchar('code', { length: 60 }).notNull(),
    description: varchar('description', { length: 120 }).notNull(),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    unitPrice: integer('unit_price').notNull(),
    totalAmount: integer('total_amount').notNull(),
  },
  (table) => [
    unique('nfce_document_items_id_tenant_id_unique').on(table.id, table.tenantId),
    unique('nfce_document_items_tenant_document_line_unique').on(
      table.tenantId,
      table.documentId,
      table.lineNumber,
    ),
    foreignKey({
      name: 'nfce_document_items_document_tenant_fk',
      columns: [table.documentId, table.tenantId],
      foreignColumns: [nfceDocuments.id, nfceDocuments.tenantId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'nfce_document_items_item_tenant_fk',
      columns: [table.itemId, table.tenantId],
      foreignColumns: [catalogItems.id, catalogItems.tenantId],
    }).onDelete('restrict'),
  ],
);

export const nfceDocumentPayments = pgTable(
  'nfce_document_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    documentId: uuid('document_id').notNull(),
    paymentMethodId: uuid('payment_method_id'),
    meansCode: varchar('means_code', { length: 2 }).notNull(),
    amount: integer('amount').notNull(),
  },
  (table) => [
    unique('nfce_document_payments_id_tenant_id_unique').on(table.id, table.tenantId),
    foreignKey({
      name: 'nfce_document_payments_document_tenant_fk',
      columns: [table.documentId, table.tenantId],
      foreignColumns: [nfceDocuments.id, nfceDocuments.tenantId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'nfce_document_payments_method_tenant_fk',
      columns: [table.paymentMethodId, table.tenantId],
      foreignColumns: [paymentMethods.id, paymentMethods.tenantId],
    }).onDelete('restrict'),
    check('nfce_document_payments_amount_check', sql`${table.amount} > 0`),
  ],
);

export const nfceCashMovements = pgTable(
  'nfce_cash_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    deviceId: uuid('device_id').notNull(),
    localMovementId: varchar('local_movement_id', { length: 64 }).notNull(),
    type: nfceCashMovementTypeEnum('type').notNull(),
    amount: integer('amount').notNull(),
    sessionId: uuid('session_id'),
    localSessionId: varchar('local_session_id', { length: 64 }),
    reason: varchar('reason', { length: 255 }),
    meansCode: varchar('means_code', { length: 2 }),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    unique('nfce_cash_movements_id_tenant_id_unique').on(table.id, table.tenantId),
    unique('nfce_cash_movements_tenant_device_local_unique').on(
      table.tenantId,
      table.deviceId,
      table.localMovementId,
    ),
    foreignKey({
      name: 'nfce_cash_movements_device_tenant_fk',
      columns: [table.deviceId, table.tenantId],
      foreignColumns: [nfceDevices.id, nfceDevices.tenantId],
    }).onDelete('restrict'),
    check('nfce_cash_movements_amount_check', sql`${table.amount} > 0`),
    check(
      'nfce_cash_movements_means_code_check',
      sql`${table.meansCode} is null or ${table.meansCode} ~ '^[0-9]{2}$'`,
    ),
  ],
);

export const nfceCashSessions = pgTable(
  'nfce_cash_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    deviceId: uuid('device_id').notNull(),
    localSessionId: varchar('local_session_id', { length: 64 }).notNull(),
    number: integer('number').notNull(),
    status: nfceCashSessionStatusEnum('status').notNull(),
    operatorName: varchar('operator_name', { length: 120 }).notNull(),
    openingAmount: integer('opening_amount').notNull(),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    countedAmount: integer('counted_amount'),
    differenceAmount: integer('difference_amount'),
    reconciledAt: timestamp('reconciled_at', { withTimezone: true }),
    issuerJson: text('issuer_json').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('nfce_cash_sessions_id_tenant_id_unique').on(table.id, table.tenantId),
    unique('nfce_cash_sessions_tenant_device_local_unique').on(
      table.tenantId,
      table.deviceId,
      table.localSessionId,
    ),
    unique('nfce_cash_sessions_tenant_device_number_unique').on(
      table.tenantId,
      table.deviceId,
      table.number,
    ),
    foreignKey({
      name: 'nfce_cash_sessions_device_tenant_fk',
      columns: [table.deviceId, table.tenantId],
      foreignColumns: [nfceDevices.id, nfceDevices.tenantId],
    }).onDelete('restrict'),
    uniqueIndex('nfce_cash_sessions_one_open_idx')
      .on(table.tenantId, table.deviceId)
      .where(sql`${table.status} = 'open'`),
    check('nfce_cash_sessions_number_check', sql`${table.number} >= 1`),
    check('nfce_cash_sessions_opening_check', sql`${table.openingAmount} >= 0`),
    check(
      'nfce_cash_sessions_counted_check',
      sql`${table.countedAmount} is null or ${table.countedAmount} >= 0`,
    ),
  ],
);

export const nfceNonFiscalDocuments = pgTable(
  'nfce_non_fiscal_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    deviceId: uuid('device_id').notNull(),
    localDocumentId: varchar('local_document_id', { length: 64 }).notNull(),
    sessionId: uuid('session_id'),
    localSessionId: varchar('local_session_id', { length: 64 }).notNull(),
    number: integer('number').notNull(),
    kind: nfceNonFiscalKindEnum('kind').notNull(),
    sourceLocalId: varchar('source_local_id', { length: 64 }),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    payloadJson: text('payload_json').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('nfce_non_fiscal_documents_id_tenant_id_unique').on(table.id, table.tenantId),
    unique('nfce_non_fiscal_documents_tenant_device_local_unique').on(
      table.tenantId,
      table.deviceId,
      table.localDocumentId,
    ),
    unique('nfce_non_fiscal_documents_tenant_device_number_unique').on(
      table.tenantId,
      table.deviceId,
      table.number,
    ),
    foreignKey({
      name: 'nfce_non_fiscal_documents_device_tenant_fk',
      columns: [table.deviceId, table.tenantId],
      foreignColumns: [nfceDevices.id, nfceDevices.tenantId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'nfce_non_fiscal_documents_session_tenant_fk',
      columns: [table.sessionId, table.tenantId],
      foreignColumns: [nfceCashSessions.id, nfceCashSessions.tenantId],
    }).onDelete('restrict'),
    check('nfce_non_fiscal_documents_number_check', sql`${table.number} >= 1`),
  ],
);

export const nfceDocumentPrints = pgTable(
  'nfce_document_prints',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    documentId: uuid('document_id').notNull(),
    localPrintId: varchar('local_print_id', { length: 64 }).notNull(),
    printedAt: timestamp('printed_at', { withTimezone: true }).notNull(),
    copyNumber: integer('copy_number').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('nfce_document_prints_id_tenant_id_unique').on(table.id, table.tenantId),
    unique('nfce_document_prints_tenant_local_unique').on(
      table.tenantId,
      table.localPrintId,
    ),
    foreignKey({
      name: 'nfce_document_prints_document_tenant_fk',
      columns: [table.documentId, table.tenantId],
      foreignColumns: [nfceNonFiscalDocuments.id, nfceNonFiscalDocuments.tenantId],
    }).onDelete('cascade'),
    check('nfce_document_prints_copy_check', sql`${table.copyNumber} >= 1`),
  ],
);

export const nfceStockDivergences = pgTable(
  'nfce_stock_divergences',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    documentId: uuid('document_id').notNull(),
    itemId: uuid('item_id').notNull(),
    quantityRequested: numeric('quantity_requested', {
      precision: 18,
      scale: 4,
    }).notNull(),
    quantityAvailable: numeric('quantity_available', {
      precision: 18,
      scale: 4,
    }).notNull(),
    quantityShort: numeric('quantity_short', { precision: 18, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('nfce_stock_divergences_id_tenant_id_unique').on(table.id, table.tenantId),
    foreignKey({
      name: 'nfce_stock_divergences_document_tenant_fk',
      columns: [table.documentId, table.tenantId],
      foreignColumns: [nfceDocuments.id, nfceDocuments.tenantId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'nfce_stock_divergences_item_tenant_fk',
      columns: [table.itemId, table.tenantId],
      foreignColumns: [catalogItems.id, catalogItems.tenantId],
    }).onDelete('restrict'),
    check(
      'nfce_stock_divergences_quantity_short_check',
      sql`${table.quantityShort} > 0`,
    ),
  ],
);
