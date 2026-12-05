CREATE TYPE "public"."po_status" AS ENUM('draft', 'ordered', 'partly_received', 'received', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."sales_day_status" AS ENUM('open', 'closed');--> statement-breakpoint
CREATE TABLE "doc_sequences" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"prefix" varchar(10) NOT NULL,
	"fy" integer NOT NULL,
	"last" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goods_receipts" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"grn_no" varchar(40) NOT NULL,
	"po_id" integer,
	"supplier_id" integer NOT NULL,
	"received_on" date NOT NULL,
	"invoice_no" varchar(60),
	"notes" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "grn_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"grn_id" integer NOT NULL,
	"po_line_id" integer,
	"item_id" integer NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"rate" numeric(12, 2),
	"lot_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "po_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"po_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"rate" numeric(12, 2),
	"received_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "po_lines_qty_pos" CHECK ("po_lines"."qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"po_no" varchar(40) NOT NULL,
	"supplier_id" integer NOT NULL,
	"status" "po_status" DEFAULT 'draft' NOT NULL,
	"order_date" date NOT NULL,
	"expected_date" date,
	"notes" text,
	"created_by" text NOT NULL,
	"ordered_by" text,
	"ordered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_days" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"sale_date" date NOT NULL,
	"status" "sales_day_status" DEFAULT 'open' NOT NULL,
	"doc_no" varchar(40) NOT NULL,
	"notes" text,
	"reopen_count" integer DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text NOT NULL,
	"closed_by" text,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"sales_day_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"rate" numeric(12, 2),
	CONSTRAINT "sales_lines_qty_pos" CHECK ("sales_lines"."qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"name" text NOT NULL,
	"contact_person" text,
	"phone" varchar(20),
	"email" text,
	"address" text,
	"gstin" varchar(15),
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "sale_price" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "preferred_supplier_id" integer;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "purchase_price" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "doc_sequences" ADD CONSTRAINT "doc_sequences_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_po_id_purchase_orders_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grn_lines" ADD CONSTRAINT "grn_lines_grn_id_goods_receipts_id_fk" FOREIGN KEY ("grn_id") REFERENCES "public"."goods_receipts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grn_lines" ADD CONSTRAINT "grn_lines_po_line_id_po_lines_id_fk" FOREIGN KEY ("po_line_id") REFERENCES "public"."po_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grn_lines" ADD CONSTRAINT "grn_lines_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grn_lines" ADD CONSTRAINT "grn_lines_lot_id_stock_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."stock_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "po_lines" ADD CONSTRAINT "po_lines_po_id_purchase_orders_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "po_lines" ADD CONSTRAINT "po_lines_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_days" ADD CONSTRAINT "sales_days_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_lines" ADD CONSTRAINT "sales_lines_sales_day_id_sales_days_id_fk" FOREIGN KEY ("sales_day_id") REFERENCES "public"."sales_days"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_lines" ADD CONSTRAINT "sales_lines_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "doc_seq_uq" ON "doc_sequences" USING btree ("org_id","prefix","fy");--> statement-breakpoint
CREATE UNIQUE INDEX "grn_org_no_uq" ON "goods_receipts" USING btree ("org_id","grn_no");--> statement-breakpoint
CREATE INDEX "grn_po_idx" ON "goods_receipts" USING btree ("po_id");--> statement-breakpoint
CREATE UNIQUE INDEX "po_lines_po_item_uq" ON "po_lines" USING btree ("po_id","item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "po_org_no_uq" ON "purchase_orders" USING btree ("org_id","po_no");--> statement-breakpoint
CREATE INDEX "po_org_status_idx" ON "purchase_orders" USING btree ("org_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_days_org_date_uq" ON "sales_days" USING btree ("org_id","sale_date");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_lines_day_item_uq" ON "sales_lines" USING btree ("sales_day_id","item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_org_name_uq" ON "suppliers" USING btree ("org_id","name");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_preferred_supplier_fk" FOREIGN KEY ("preferred_supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
-- One-time: give existing built-in roles the new Sales / Purchases permissions (admin is synced to ALL at startup).
UPDATE "roles" SET "permissions" = "permissions" || '["sales.view","sales.edit","sales.close","purchases.view","purchases.edit","purchases.receive"]'::jsonb WHERE "is_system" AND "code" = 'eo';
--> statement-breakpoint
UPDATE "roles" SET "permissions" = "permissions" || '["sales.view","sales.edit","purchases.view","purchases.receive"]'::jsonb WHERE "is_system" AND "code" = 'clerk';
--> statement-breakpoint
UPDATE "roles" SET "permissions" = "permissions" || '["sales.view","purchases.view"]'::jsonb WHERE "is_system" AND "code" = 'viewer';
