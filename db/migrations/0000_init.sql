CREATE TYPE "public"."line_source" AS ENUM('manual', 'form_ocr', 'ai_ocr');--> statement-breakpoint
CREATE TYPE "public"."org_type" AS ENUM('temple', 'retail', 'restaurant', 'manufacturing', 'other');--> statement-breakpoint
CREATE TYPE "public"."sheet_status" AS ENUM('draft', 'submitted');--> statement-breakpoint
CREATE TABLE "item_categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"name" text NOT NULL,
	"name_local" text,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"code" varchar(32),
	"name" text NOT NULL,
	"name_local" text,
	"category_id" integer,
	"unit_id" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"name_local" text,
	"org_type" "org_type" DEFAULT 'other' NOT NULL,
	"local_language" varchar(8),
	"logo_url" text,
	"banner_url" text,
	"brand_color" varchar(9),
	"labels" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projection_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"sheet_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"qty" numeric(7, 2) NOT NULL,
	"source" "line_source" DEFAULT 'manual' NOT NULL,
	"confidence" real,
	"needs_review" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lines_qty_range" CHECK ("projection_lines"."qty" > 0 AND "projection_lines"."qty" <= 10000)
);
--> statement-breakpoint
CREATE TABLE "projection_sheets" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"period" varchar(7) NOT NULL,
	"status" "sheet_status" DEFAULT 'draft' NOT NULL,
	"source_image_path" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	CONSTRAINT "sheets_period_fmt" CHECK ("projection_sheets"."period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
CREATE TABLE "units" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"code" varchar(16) NOT NULL,
	"name" text NOT NULL,
	"name_local" text,
	"allow_decimal" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE "item_categories" ADD CONSTRAINT "item_categories_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_category_id_item_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."item_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projection_lines" ADD CONSTRAINT "projection_lines_sheet_id_projection_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."projection_sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projection_lines" ADD CONSTRAINT "projection_lines_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projection_sheets" ADD CONSTRAINT "projection_sheets_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "units" ADD CONSTRAINT "units_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_org_name_uq" ON "item_categories" USING btree ("org_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "items_org_name_uq" ON "items" USING btree ("org_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "items_org_code_uq" ON "items" USING btree ("org_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "lines_sheet_item_uq" ON "projection_lines" USING btree ("sheet_id","item_id");--> statement-breakpoint
CREATE INDEX "lines_sheet_idx" ON "projection_lines" USING btree ("sheet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sheets_org_period_uq" ON "projection_sheets" USING btree ("org_id","period");--> statement-breakpoint
CREATE UNIQUE INDEX "units_org_code_uq" ON "units" USING btree ("org_id","code");