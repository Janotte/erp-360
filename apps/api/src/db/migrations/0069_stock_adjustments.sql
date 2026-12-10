CREATE TYPE "public"."stock_adjustment_type" AS ENUM('opening', 'count', 'correction');--> statement-breakpoint
CREATE TYPE "public"."stock_adjustment_mode" AS ENUM('absolute', 'relative');--> statement-breakpoint
CREATE TYPE "public"."stock_movement_source" AS ENUM('inbound', 'adjustment');--> statement-breakpoint
CREATE TABLE "stock_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"type" "stock_adjustment_type" NOT NULL,
	"occurred_on" date NOT NULL,
	"reason" text NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "stock_adjustments_id_tenant_id_unique" UNIQUE("id","tenant_id"),
	CONSTRAINT "stock_adjustments_reason_check" CHECK (length(trim("stock_adjustments"."reason")) between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "stock_adjustment_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"adjustment_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"mode" "stock_adjustment_mode" NOT NULL,
	"quantity" numeric(18, 4) NOT NULL,
	"unit_cost" numeric(15, 4) NOT NULL,
	"quantity_before" numeric(18, 4) NOT NULL,
	"average_cost_before" numeric(15, 4) NOT NULL,
	"quantity_after" numeric(18, 4) NOT NULL,
	"average_cost_after" numeric(15, 4) NOT NULL,
	CONSTRAINT "stock_adjustment_lines_id_tenant_id_unique" UNIQUE("id","tenant_id"),
	CONSTRAINT "stock_adjustment_lines_quantity_after_non_negative" CHECK ("stock_adjustment_lines"."quantity_after" >= 0),
	CONSTRAINT "stock_adjustment_lines_unit_cost_non_negative" CHECK ("stock_adjustment_lines"."unit_cost" >= 0)
);
--> statement-breakpoint
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_created_by_user_tenant_fk" FOREIGN KEY ("created_by_user_id","tenant_id") REFERENCES "public"."users"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustment_lines" ADD CONSTRAINT "stock_adjustment_lines_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustment_lines" ADD CONSTRAINT "stock_adjustment_lines_adjustment_tenant_fk" FOREIGN KEY ("adjustment_id","tenant_id") REFERENCES "public"."stock_adjustments"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustment_lines" ADD CONSTRAINT "stock_adjustment_lines_item_tenant_fk" FOREIGN KEY ("item_id","tenant_id") REFERENCES "public"."catalog_items"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "source" "stock_movement_source" DEFAULT 'inbound' NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ALTER COLUMN "document_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ALTER COLUMN "line_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "adjustment_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "adjustment_line_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_adjustment_tenant_fk" FOREIGN KEY ("adjustment_id","tenant_id") REFERENCES "public"."stock_adjustments"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_adjustment_line_tenant_fk" FOREIGN KEY ("adjustment_line_id","tenant_id") REFERENCES "public"."stock_adjustment_lines"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_source_check" CHECK (
	(
		"stock_movements"."source" = 'inbound'
		and "stock_movements"."document_id" is not null
		and "stock_movements"."line_id" is not null
		and "stock_movements"."adjustment_id" is null
		and "stock_movements"."adjustment_line_id" is null
	) or (
		"stock_movements"."source" = 'adjustment'
		and "stock_movements"."adjustment_id" is not null
		and "stock_movements"."adjustment_line_id" is not null
		and "stock_movements"."document_id" is null
		and "stock_movements"."line_id" is null
	)
);
