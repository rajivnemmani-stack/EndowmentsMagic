CREATE TABLE "item_prices" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"price" numeric(12, 2) NOT NULL,
	"effective_from" date NOT NULL,
	"note" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_prices_nonneg" CHECK ("item_prices"."price" >= 0)
);
--> statement-breakpoint
ALTER TABLE "item_prices" ADD CONSTRAINT "item_prices_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_prices" ADD CONSTRAINT "item_prices_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "item_prices_item_from_uq" ON "item_prices" USING btree ("item_id","effective_from");--> statement-breakpoint
CREATE INDEX "item_prices_org_idx" ON "item_prices" USING btree ("org_id");--> statement-breakpoint
-- carry over any selling price already set on items as the first revision
INSERT INTO "item_prices" ("org_id", "item_id", "price", "effective_from", "note", "created_by")
SELECT "org_id", "id", "sale_price", DATE '2026-04-01', 'Opening price', 'system' FROM "items" WHERE "sale_price" IS NOT NULL AND "item_type" = 'finished_good';
--> statement-breakpoint
UPDATE "roles" SET "permissions" = "permissions" || '["prices.edit"]'::jsonb WHERE "is_system" AND "code" = 'eo';
