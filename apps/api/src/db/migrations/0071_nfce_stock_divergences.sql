CREATE TABLE "nfce_stock_divergences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity_requested" numeric(18, 4) NOT NULL,
	"quantity_available" numeric(18, 4) NOT NULL,
	"quantity_short" numeric(18, 4) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nfce_stock_divergences_id_tenant_id_unique" UNIQUE("id","tenant_id"),
	CONSTRAINT "nfce_stock_divergences_quantity_short_check" CHECK ("nfce_stock_divergences"."quantity_short" > 0)
);
--> statement-breakpoint
ALTER TABLE "nfce_stock_divergences" ADD CONSTRAINT "nfce_stock_divergences_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_stock_divergences" ADD CONSTRAINT "nfce_stock_divergences_document_tenant_fk" FOREIGN KEY ("document_id","tenant_id") REFERENCES "public"."nfce_documents"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nfce_stock_divergences" ADD CONSTRAINT "nfce_stock_divergences_item_tenant_fk" FOREIGN KEY ("item_id","tenant_id") REFERENCES "public"."catalog_items"("id","tenant_id") ON DELETE restrict ON UPDATE no action;
