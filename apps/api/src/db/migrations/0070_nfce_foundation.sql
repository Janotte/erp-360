ALTER TYPE "public"."stock_movement_source" ADD VALUE 'nfce';--> statement-breakpoint
CREATE TYPE "public"."nfce_document_status" AS ENUM('accepted', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."nfce_cash_movement_type" AS ENUM('supply', 'withdraw');--> statement-breakpoint
CREATE TABLE "nfce_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"code" varchar(20) NOT NULL,
	"name" varchar(60) NOT NULL,
	"series" varchar(3) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "nfce_devices_id_tenant_id_unique" UNIQUE("id","tenant_id"),
	CONSTRAINT "nfce_devices_tenant_code_unique" UNIQUE("tenant_id","code"),
	CONSTRAINT "nfce_devices_tenant_series_unique" UNIQUE("tenant_id","series")
);
--> statement-breakpoint
CREATE TABLE "nfce_number_ranges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"series" varchar(3) NOT NULL,
	"start_number" integer NOT NULL,
	"end_number" integer NOT NULL,
	"next_number" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "nfce_number_ranges_id_tenant_id_unique" UNIQUE("id","tenant_id"),
	CONSTRAINT "nfce_number_ranges_start_check" CHECK ("nfce_number_ranges"."start_number" >= 1),
	CONSTRAINT "nfce_number_ranges_end_check" CHECK ("nfce_number_ranges"."end_number" >= "nfce_number_ranges"."start_number"),
	CONSTRAINT "nfce_number_ranges_next_start_check" CHECK ("nfce_number_ranges"."next_number" >= "nfce_number_ranges"."start_number"),
	CONSTRAINT "nfce_number_ranges_next_end_check" CHECK ("nfce_number_ranges"."next_number" <= "nfce_number_ranges"."end_number" + 1)
);
--> statement-breakpoint
CREATE TABLE "nfce_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"local_sale_id" varchar(64) NOT NULL,
	"series" varchar(3) NOT NULL,
	"number" integer NOT NULL,
	"status" "nfce_document_status" NOT NULL,
	"occurred_on" date NOT NULL,
	"signed_xml" text NOT NULL,
	"total_amount" integer NOT NULL,
	"discount_amount" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "nfce_documents_id_tenant_id_unique" UNIQUE("id","tenant_id"),
	CONSTRAINT "nfce_documents_tenant_device_sale_unique" UNIQUE("tenant_id","device_id","local_sale_id"),
	CONSTRAINT "nfce_documents_tenant_series_number_unique" UNIQUE("tenant_id","series","number")
);
--> statement-breakpoint
CREATE TABLE "nfce_document_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"item_id" uuid NOT NULL,
	"code" varchar(60) NOT NULL,
	"description" varchar(120) NOT NULL,
	"quantity" numeric(18, 4) NOT NULL,
	"unit_price" integer NOT NULL,
	"total_amount" integer NOT NULL,
	CONSTRAINT "nfce_document_items_id_tenant_id_unique" UNIQUE("id","tenant_id"),
	CONSTRAINT "nfce_document_items_tenant_document_line_unique" UNIQUE("tenant_id","document_id","line_number")
);
--> statement-breakpoint
CREATE TABLE "nfce_document_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"payment_method_id" uuid,
	"means_code" varchar(2) NOT NULL,
	"amount" integer NOT NULL,
	CONSTRAINT "nfce_document_payments_id_tenant_id_unique" UNIQUE("id","tenant_id"),
	CONSTRAINT "nfce_document_payments_amount_check" CHECK ("nfce_document_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "nfce_cash_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"local_movement_id" varchar(64) NOT NULL,
	"type" "nfce_cash_movement_type" NOT NULL,
	"amount" integer NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "nfce_cash_movements_id_tenant_id_unique" UNIQUE("id","tenant_id"),
	CONSTRAINT "nfce_cash_movements_tenant_device_local_unique" UNIQUE("tenant_id","device_id","local_movement_id"),
	CONSTRAINT "nfce_cash_movements_amount_check" CHECK ("nfce_cash_movements"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "nfce_devices" ADD CONSTRAINT "nfce_devices_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_number_ranges" ADD CONSTRAINT "nfce_number_ranges_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_number_ranges" ADD CONSTRAINT "nfce_number_ranges_device_tenant_fk" FOREIGN KEY ("device_id","tenant_id") REFERENCES "public"."nfce_devices"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_documents" ADD CONSTRAINT "nfce_documents_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_documents" ADD CONSTRAINT "nfce_documents_device_tenant_fk" FOREIGN KEY ("device_id","tenant_id") REFERENCES "public"."nfce_devices"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_document_items" ADD CONSTRAINT "nfce_document_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_document_items" ADD CONSTRAINT "nfce_document_items_document_tenant_fk" FOREIGN KEY ("document_id","tenant_id") REFERENCES "public"."nfce_documents"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_document_items" ADD CONSTRAINT "nfce_document_items_item_tenant_fk" FOREIGN KEY ("item_id","tenant_id") REFERENCES "public"."catalog_items"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_document_payments" ADD CONSTRAINT "nfce_document_payments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_document_payments" ADD CONSTRAINT "nfce_document_payments_document_tenant_fk" FOREIGN KEY ("document_id","tenant_id") REFERENCES "public"."nfce_documents"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_document_payments" ADD CONSTRAINT "nfce_document_payments_method_tenant_fk" FOREIGN KEY ("payment_method_id","tenant_id") REFERENCES "public"."payment_methods"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_cash_movements" ADD CONSTRAINT "nfce_cash_movements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_cash_movements" ADD CONSTRAINT "nfce_cash_movements_device_tenant_fk" FOREIGN KEY ("device_id","tenant_id") REFERENCES "public"."nfce_devices"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "nfce_document_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "nfce_document_item_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_nfce_document_tenant_fk" FOREIGN KEY ("nfce_document_id","tenant_id") REFERENCES "public"."nfce_documents"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_nfce_document_item_tenant_fk" FOREIGN KEY ("nfce_document_item_id","tenant_id") REFERENCES "public"."nfce_document_items"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_source_check";--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_source_check" CHECK (
	(
		"stock_movements"."source"::text = 'inbound'
		and "stock_movements"."document_id" is not null
		and "stock_movements"."line_id" is not null
		and "stock_movements"."adjustment_id" is null
		and "stock_movements"."adjustment_line_id" is null
		and "stock_movements"."nfce_document_id" is null
		and "stock_movements"."nfce_document_item_id" is null
	) or (
		"stock_movements"."source"::text = 'adjustment'
		and "stock_movements"."adjustment_id" is not null
		and "stock_movements"."adjustment_line_id" is not null
		and "stock_movements"."document_id" is null
		and "stock_movements"."line_id" is null
		and "stock_movements"."nfce_document_id" is null
		and "stock_movements"."nfce_document_item_id" is null
	) or (
		"stock_movements"."source"::text = 'nfce'
		and "stock_movements"."nfce_document_id" is not null
		and "stock_movements"."nfce_document_item_id" is not null
		and "stock_movements"."document_id" is null
		and "stock_movements"."line_id" is null
		and "stock_movements"."adjustment_id" is null
		and "stock_movements"."adjustment_line_id" is null
	)
);
