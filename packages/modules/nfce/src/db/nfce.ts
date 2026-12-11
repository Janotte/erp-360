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
