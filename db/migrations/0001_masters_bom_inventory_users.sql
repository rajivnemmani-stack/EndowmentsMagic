CREATE TYPE "public"."bom_status" AS ENUM('draft', 'active', 'archived');--> statement-breakpoint
CREATE TYPE "public"."item_type" AS ENUM('finished_good', 'raw_material', 'packing_material');--> statement-breakpoint
CREATE TYPE "public"."move_type" AS ENUM('receipt', 'production', 'consumption', 'issue', 'adjustment', 'expiry_writeoff');--> statement-breakpoint
CREATE TABLE "bom_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"bom_id" integer NOT NULL,
	"component_id" integer NOT NULL,
	"qty" numeric(14, 4) NOT NULL,
	"wastage_pct" numeric(5, 2) DEFAULT '0' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"notes" text,
	CONSTRAINT "bom_lines_qty_pos" CHECK ("bom_lines"."qty" > 0),
	CONSTRAINT "bom_lines_wastage_range" CHECK ("bom_lines"."wastage_pct" >= 0 AND "bom_lines"."wastage_pct" < 100)
);
--> statement-breakpoint
CREATE TABLE "boms" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"version" integer NOT NULL,
	"status" "bom_status" DEFAULT 'draft' NOT NULL,
	"output_qty" numeric(12, 3) DEFAULT '1' NOT NULL,
	"notes" text,
	"created_by" text NOT NULL,
	"activated_by" text,
	"activated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "boms_output_pos" CHECK ("boms"."output_qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"code" varchar(32) NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"permissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_lots" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"storage_id" integer,
	"lot_no" varchar(40) NOT NULL,
	"received_on" date NOT NULL,
	"expiry_date" date,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_moves" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"lot_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"type" "move_type" NOT NULL,
	"move_date" date NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"doc_no" varchar(40) NOT NULL,
	"bom_id" integer,
	"note" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moves_qty_nonzero" CHECK ("stock_moves"."qty" <> 0)
);
--> statement-breakpoint
CREATE TABLE "storage_locations" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"code" varchar(16) NOT NULL,
	"name" text NOT NULL,
	"name_local" text,
	"condition" text,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"username" varchar(32) NOT NULL,
	"display_name" text NOT NULL,
	"phone" varchar(15),
	"role_id" integer NOT NULL,
	"password_hash" text NOT NULL,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"failed_logins" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_fmt" CHECK ("users"."username" ~ '^[a-z0-9._-]{3,32}$')
);
--> statement-breakpoint
DROP INDEX "categories_org_name_uq";--> statement-breakpoint
DROP INDEX "items_org_name_uq";--> statement-breakpoint
ALTER TABLE "item_categories" ADD COLUMN "item_type" "item_type" DEFAULT 'finished_good' NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "item_type" "item_type" DEFAULT 'finished_good' NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "shelf_life_days" integer;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "storage_id" integer;--> statement-breakpoint
ALTER TABLE "projection_sheets" ADD COLUMN "submitted_by" text;--> statement-breakpoint
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_bom_id_boms_id_fk" FOREIGN KEY ("bom_id") REFERENCES "public"."boms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_component_id_items_id_fk" FOREIGN KEY ("component_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boms" ADD CONSTRAINT "boms_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "boms" ADD CONSTRAINT "boms_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_storage_id_storage_locations_id_fk" FOREIGN KEY ("storage_id") REFERENCES "public"."storage_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_lot_id_stock_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."stock_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_bom_id_boms_id_fk" FOREIGN KEY ("bom_id") REFERENCES "public"."boms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_locations" ADD CONSTRAINT "storage_locations_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bom_lines_component_uq" ON "bom_lines" USING btree ("bom_id","component_id");--> statement-breakpoint
CREATE UNIQUE INDEX "boms_item_version_uq" ON "boms" USING btree ("item_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "boms_one_active_uq" ON "boms" USING btree ("item_id") WHERE "boms"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "boms_one_draft_uq" ON "boms" USING btree ("item_id") WHERE "boms"."status" = 'draft';--> statement-breakpoint
CREATE UNIQUE INDEX "roles_org_code_uq" ON "roles" USING btree ("org_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "roles_org_name_uq" ON "roles" USING btree ("org_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_uq" ON "sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lots_item_lot_uq" ON "stock_lots" USING btree ("item_id","lot_no");--> statement-breakpoint
CREATE INDEX "lots_org_item_idx" ON "stock_lots" USING btree ("org_id","item_id");--> statement-breakpoint
CREATE INDEX "lots_expiry_idx" ON "stock_lots" USING btree ("org_id","expiry_date");--> statement-breakpoint
CREATE INDEX "moves_lot_idx" ON "stock_moves" USING btree ("lot_id");--> statement-breakpoint
CREATE INDEX "moves_org_item_idx" ON "stock_moves" USING btree ("org_id","item_id");--> statement-breakpoint
CREATE INDEX "moves_doc_idx" ON "stock_moves" USING btree ("org_id","doc_no");--> statement-breakpoint
CREATE INDEX "moves_org_date_idx" ON "stock_moves" USING btree ("org_id","move_date");--> statement-breakpoint
CREATE UNIQUE INDEX "storage_org_code_uq" ON "storage_locations" USING btree ("org_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "users_org_username_uq" ON "users" USING btree ("org_id","username");--> statement-breakpoint
CREATE UNIQUE INDEX "users_org_phone_uq" ON "users" USING btree ("org_id","phone");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_storage_id_storage_locations_id_fk" FOREIGN KEY ("storage_id") REFERENCES "public"."storage_locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_org_type_name_uq" ON "item_categories" USING btree ("org_id","item_type","name");--> statement-breakpoint
CREATE UNIQUE INDEX "items_org_type_name_uq" ON "items" USING btree ("org_id","item_type","name");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_shelf_life_range" CHECK ("items"."shelf_life_days" IS NULL OR ("items"."shelf_life_days" >= 0 AND "items"."shelf_life_days" <= 3650));