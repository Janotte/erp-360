import { catalogItems } from '@erp-360/mod-catalog';
import { tenantColumns, users } from '@erp-360/mod-core';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

export const stockAdjustmentTypeEnum = pgEnum('stock_adjustment_type', [
  'opening',
  'count',
  'correction',
]);

export const stockAdjustmentModeEnum = pgEnum('stock_adjustment_mode', [
  'absolute',
  'relative',
]);

export const stockAdjustments = pgTable(
  'stock_adjustments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    type: stockAdjustmentTypeEnum('type').notNull(),
    occurredOn: date('occurred_on').notNull(),
    reason: text('reason').notNull(),
    createdByUserId: uuid('created_by_user_id').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    unique('stock_adjustments_id_tenant_id_unique').on(table.id, table.tenantId),
    foreignKey({
      name: 'stock_adjustments_created_by_user_tenant_fk',
      columns: [table.createdByUserId, table.tenantId],
      foreignColumns: [users.id, users.tenantId],
    }).onDelete('restrict'),
    check(
      'stock_adjustments_reason_check',
      sql`length(trim(${table.reason})) between 1 and 500`,
    ),
  ],
);

export const stockAdjustmentLines = pgTable(
  'stock_adjustment_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...tenantColumns,
    adjustmentId: uuid('adjustment_id').notNull(),
    itemId: uuid('item_id').notNull(),
    mode: stockAdjustmentModeEnum('mode').notNull(),
    quantity: numeric('quantity', { precision: 18, scale: 4 }).notNull(),
    unitCost: numeric('unit_cost', { precision: 15, scale: 4 }).notNull(),
    quantityBefore: numeric('quantity_before', { precision: 18, scale: 4 }).notNull(),
    averageCostBefore: numeric('average_cost_before', {
      precision: 15,
      scale: 4,
    }).notNull(),
    quantityAfter: numeric('quantity_after', { precision: 18, scale: 4 }).notNull(),
    averageCostAfter: numeric('average_cost_after', {
      precision: 15,
      scale: 4,
    }).notNull(),
  },
  (table) => [
    unique('stock_adjustment_lines_id_tenant_id_unique').on(table.id, table.tenantId),
    foreignKey({
      name: 'stock_adjustment_lines_adjustment_tenant_fk',
      columns: [table.adjustmentId, table.tenantId],
      foreignColumns: [stockAdjustments.id, stockAdjustments.tenantId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'stock_adjustment_lines_item_tenant_fk',
      columns: [table.itemId, table.tenantId],
      foreignColumns: [catalogItems.id, catalogItems.tenantId],
    }).onDelete('restrict'),
    check(
      'stock_adjustment_lines_quantity_after_non_negative',
      sql`${table.quantityAfter} >= 0`,
    ),
    check(
      'stock_adjustment_lines_unit_cost_non_negative',
      sql`${table.unitCost} >= 0`,
    ),
  ],
);
