CREATE TYPE "public"."nfce_cash_session_status" AS ENUM('open', 'closed');--> statement-breakpoint
CREATE TYPE "public"."nfce_non_fiscal_kind" AS ENUM('opening', 'supply', 'withdraw', 'reconciliation', 'closing');--> statement-breakpoint
CREATE TABLE "nfce_cash_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"local_session_id" varchar(64) NOT NULL,
	"number" integer NOT NULL,
	"status" "nfce_cash_session_status" NOT NULL,
	"operator_name" varchar(120) NOT NULL,
	"opening_amount" integer NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"counted_amount" integer,
	"difference_amount" integer,
	"reconciled_at" timestamp with time zone,
	"issuer_json" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nfce_cash_sessions_id_tenant_id_unique" UNIQUE("id","tenant_id"),
	CONSTRAINT "nfce_cash_sessions_tenant_device_local_unique" UNIQUE("tenant_id","device_id","local_session_id"),
	CONSTRAINT "nfce_cash_sessions_tenant_device_number_unique" UNIQUE("tenant_id","device_id","number"),
	CONSTRAINT "nfce_cash_sessions_number_check" CHECK ("nfce_cash_sessions"."number" >= 1),
	CONSTRAINT "nfce_cash_sessions_opening_check" CHECK ("nfce_cash_sessions"."opening_amount" >= 0),
	CONSTRAINT "nfce_cash_sessions_counted_check" CHECK ("nfce_cash_sessions"."counted_amount" is null or "nfce_cash_sessions"."counted_amount" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "nfce_cash_sessions_one_open_idx" ON "nfce_cash_sessions" ("tenant_id","device_id") WHERE "status" = 'open';--> statement-breakpoint
ALTER TABLE "nfce_cash_sessions" ADD CONSTRAINT "nfce_cash_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_cash_sessions" ADD CONSTRAINT "nfce_cash_sessions_device_tenant_fk" FOREIGN KEY ("device_id","tenant_id") REFERENCES "public"."nfce_devices"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_documents" ADD COLUMN "session_id" uuid;--> statement-breakpoint
ALTER TABLE "nfce_documents" ADD COLUMN "local_session_id" varchar(64);--> statement-breakpoint
ALTER TABLE "nfce_documents" ADD CONSTRAINT "nfce_documents_session_tenant_fk" FOREIGN KEY ("session_id","tenant_id") REFERENCES "public"."nfce_cash_sessions"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_cash_movements" ADD COLUMN "session_id" uuid;--> statement-breakpoint
ALTER TABLE "nfce_cash_movements" ADD COLUMN "local_session_id" varchar(64);--> statement-breakpoint
ALTER TABLE "nfce_cash_movements" ADD COLUMN "reason" varchar(255);--> statement-breakpoint
ALTER TABLE "nfce_cash_movements" ADD COLUMN "means_code" varchar(2);--> statement-breakpoint
ALTER TABLE "nfce_cash_movements" ADD CONSTRAINT "nfce_cash_movements_means_code_check" CHECK ("nfce_cash_movements"."means_code" is null or "nfce_cash_movements"."means_code" ~ '^[0-9]{2}$');--> statement-breakpoint
ALTER TABLE "nfce_cash_movements" ADD CONSTRAINT "nfce_cash_movements_session_tenant_fk" FOREIGN KEY ("session_id","tenant_id") REFERENCES "public"."nfce_cash_sessions"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "nfce_non_fiscal_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"local_document_id" varchar(64) NOT NULL,
	"session_id" uuid,
	"local_session_id" varchar(64) NOT NULL,
	"number" integer NOT NULL,
	"kind" "nfce_non_fiscal_kind" NOT NULL,
	"source_local_id" varchar(64),
	"issued_at" timestamp with time zone NOT NULL,
	"payload_json" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nfce_non_fiscal_documents_id_tenant_id_unique" UNIQUE("id","tenant_id"),
	CONSTRAINT "nfce_non_fiscal_documents_tenant_device_local_unique" UNIQUE("tenant_id","device_id","local_document_id"),
	CONSTRAINT "nfce_non_fiscal_documents_tenant_device_number_unique" UNIQUE("tenant_id","device_id","number"),
	CONSTRAINT "nfce_non_fiscal_documents_number_check" CHECK ("nfce_non_fiscal_documents"."number" >= 1)
);
--> statement-breakpoint
ALTER TABLE "nfce_non_fiscal_documents" ADD CONSTRAINT "nfce_non_fiscal_documents_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_non_fiscal_documents" ADD CONSTRAINT "nfce_non_fiscal_documents_device_tenant_fk" FOREIGN KEY ("device_id","tenant_id") REFERENCES "public"."nfce_devices"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_non_fiscal_documents" ADD CONSTRAINT "nfce_non_fiscal_documents_session_tenant_fk" FOREIGN KEY ("session_id","tenant_id") REFERENCES "public"."nfce_cash_sessions"("id","tenant_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "nfce_document_prints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"local_print_id" varchar(64) NOT NULL,
	"printed_at" timestamp with time zone NOT NULL,
	"copy_number" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nfce_document_prints_id_tenant_id_unique" UNIQUE("id","tenant_id"),
	CONSTRAINT "nfce_document_prints_tenant_local_unique" UNIQUE("tenant_id","local_print_id"),
	CONSTRAINT "nfce_document_prints_copy_check" CHECK ("nfce_document_prints"."copy_number" >= 1)
);
--> statement-breakpoint
ALTER TABLE "nfce_document_prints" ADD CONSTRAINT "nfce_document_prints_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_document_prints" ADD CONSTRAINT "nfce_document_prints_document_tenant_fk" FOREIGN KEY ("document_id","tenant_id") REFERENCES "public"."nfce_non_fiscal_documents"("id","tenant_id") ON DELETE cascade ON UPDATE no action;
