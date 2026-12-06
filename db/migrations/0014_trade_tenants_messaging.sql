CREATE TYPE "public"."tenant_status" AS ENUM('active', 'suspended');--> statement-breakpoint
CREATE TYPE "public"."message_channel" AS ENUM('whatsapp', 'email');--> statement-breakpoint
CREATE TYPE "public"."outbox_status" AS ENUM('queued', 'sent', 'delivered', 'read', 'failed', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."bill_status" AS ENUM('posted', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."draft_status" AS ENUM('pending', 'confirmed', 'cancelled', 'expired', 'failed');--> statement-breakpoint
CREATE TABLE "auth_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"purpose" varchar(16) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"name" text NOT NULL,
	"name_local" text,
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text DEFAULT 'system' NOT NULL,
	"updated_by" text DEFAULT 'system' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"plan" varchar(32) DEFAULT 'temple' NOT NULL,
	"modules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" "tenant_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text DEFAULT 'system' NOT NULL,
	"updated_by" text DEFAULT 'system' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inbox" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer,
	"channel" "message_channel" NOT NULL,
	"from_address" varchar(254) NOT NULL,
	"from_name" text,
	"body" text NOT NULL,
	"provider_message_id" varchar(120),
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"outcome" text,
	"raw" jsonb
);
--> statement-breakpoint
CREATE TABLE "outbox" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer,
	"channel" "message_channel" NOT NULL,
	"to_address" varchar(254) NOT NULL,
	"to_name" text,
	"subject" text,
	"body" text NOT NULL,
	"template" varchar(80),
	"template_params" jsonb,
	"ref" varchar(80),
	"dedupe_key" varchar(120),
	"status" "outbox_status" DEFAULT 'queued' NOT NULL,
	"provider" varchar(24),
	"provider_message_id" varchar(120),
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_by" text DEFAULT 'system' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bill_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"bill_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"rate" numeric(12, 2) NOT NULL,
	"list_rate" numeric(12, 2),
	CONSTRAINT "bill_line_qty" CHECK ("bill_lines"."qty" > 0),
	CONSTRAINT "bill_line_rate" CHECK ("bill_lines"."rate" >= 0)
);
--> statement-breakpoint
CREATE TABLE "bills" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"doc_no" varchar(40) NOT NULL,
	"client_id" integer NOT NULL,
	"bill_date" date NOT NULL,
	"due_date" date NOT NULL,
	"total" numeric(14, 2) NOT NULL,
	"status" "bill_status" DEFAULT 'posted' NOT NULL,
	"notes" text,
	"source" varchar(16) DEFAULT 'app' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_by" text,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	CONSTRAINT "bill_dates" CHECK ("bills"."due_date" >= "bills"."bill_date")
);
--> statement-breakpoint
CREATE TABLE "reseller_sales" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"reseller_id" integer NOT NULL,
	"sold_on" date NOT NULL,
	"buyer_name" text NOT NULL,
	"place" text,
	"item_id" integer,
	"item_text" text,
	"qty" numeric(14, 3) NOT NULL,
	"rate" numeric(12, 2),
	"source" varchar(16) DEFAULT 'app' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reseller_sale_qty" CHECK ("reseller_sales"."qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "assistant_drafts" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"user_id" integer,
	"phone" varchar(20) NOT NULL,
	"kind" varchar(24) NOT NULL,
	"payload" jsonb NOT NULL,
	"summary" text NOT NULL,
	"status" "draft_status" DEFAULT 'pending' NOT NULL,
	"result" text,
	"inbox_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
DROP INDEX "item_prices_item_from_uq";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email" varchar(254);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "is_platform_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "group_id" integer;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "is_reseller" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "whatsapp_opt_in" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "reminders_off" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "tenant_id" integer;--> statement-breakpoint
-- existing entities (the temples) become one business on the temple plan
INSERT INTO "tenants" ("name", "plan", "modules")
SELECT coalesce((SELECT "name" FROM "organizations" ORDER BY "id" LIMIT 1), 'Temple'), 'temple',
  '["projections","masters","production","inventory","daily_sales","purchases","payments","reports","admin","accounts","approvals","messages"]'::jsonb
WHERE EXISTS (SELECT 1 FROM "organizations");--> statement-breakpoint
UPDATE "organizations" SET "tenant_id" = (SELECT min("id") FROM "tenants") WHERE "tenant_id" IS NULL;--> statement-breakpoint
ALTER TABLE "organizations" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "settings" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "item_prices" ADD COLUMN "group_id" integer;--> statement-breakpoint
ALTER TABLE "dues" ADD COLUMN "source_ref" varchar(40);--> statement-breakpoint
ALTER TABLE "dues" ADD COLUMN "promised_on" date;--> statement-breakpoint
ALTER TABLE "dues" ADD COLUMN "reminder_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "dues" ADD COLUMN "last_reminded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_groups" ADD CONSTRAINT "client_groups_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox" ADD CONSTRAINT "inbox_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reseller_sales" ADD CONSTRAINT "reseller_sales_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reseller_sales" ADD CONSTRAINT "reseller_sales_reseller_id_clients_id_fk" FOREIGN KEY ("reseller_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reseller_sales" ADD CONSTRAINT "reseller_sales_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_drafts" ADD CONSTRAINT "assistant_drafts_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_drafts" ADD CONSTRAINT "assistant_drafts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_tokens_hash_uq" ON "auth_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "auth_tokens_user_idx" ON "auth_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "client_groups_org_name_uq" ON "client_groups" USING btree ("org_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "inbox_provider_msg_uq" ON "inbox" USING btree ("provider_message_id");--> statement-breakpoint
CREATE INDEX "inbox_org_idx" ON "inbox" USING btree ("org_id","received_at");--> statement-breakpoint
CREATE INDEX "inbox_from_idx" ON "inbox" USING btree ("from_address","received_at");--> statement-breakpoint
CREATE INDEX "outbox_status_idx" ON "outbox" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "outbox_org_idx" ON "outbox" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outbox_dedupe_uq" ON "outbox" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "outbox_provider_msg_idx" ON "outbox" USING btree ("provider_message_id");--> statement-breakpoint
CREATE INDEX "bill_lines_bill_idx" ON "bill_lines" USING btree ("bill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bills_org_doc_uq" ON "bills" USING btree ("org_id","doc_no");--> statement-breakpoint
CREATE INDEX "bills_client_idx" ON "bills" USING btree ("org_id","client_id","bill_date");--> statement-breakpoint
CREATE INDEX "reseller_sales_idx" ON "reseller_sales" USING btree ("org_id","reseller_id","sold_on");--> statement-breakpoint
CREATE INDEX "assistant_drafts_phone_idx" ON "assistant_drafts" USING btree ("phone","status","created_at");--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_group_id_client_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."client_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_prices" ADD CONSTRAINT "item_prices_group_id_client_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."client_groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_uq" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "clients_org_phone_idx" ON "clients" USING btree ("org_id","phone");--> statement-breakpoint
CREATE UNIQUE INDEX "item_prices_std_from_uq" ON "item_prices" USING btree ("item_id","effective_from") WHERE "item_prices"."group_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "item_prices_group_from_uq" ON "item_prices" USING btree ("item_id","group_id","effective_from") WHERE "item_prices"."group_id" is not null;--> statement-breakpoint
-- built-in roles get the new modules (customer bills, WhatsApp & email); the admin role is refreshed at start-up
UPDATE "roles" r SET "permissions" = (
  SELECT jsonb_agg(DISTINCT p) FROM jsonb_array_elements_text(r."permissions" || CASE r."code"
    WHEN 'eo' THEN '["billing.view","billing.edit","messages.view","messages.manage"]'::jsonb
    WHEN 'clerk' THEN '["billing.view","billing.edit"]'::jsonb
    WHEN 'accountant' THEN '["billing.view","messages.view"]'::jsonb
    WHEN 'viewer' THEN '["billing.view","messages.view"]'::jsonb
    ELSE '[]'::jsonb END) AS p
) WHERE r."is_system" AND r."code" IN ('eo', 'clerk', 'accountant', 'viewer');--> statement-breakpoint
-- whoever installed it (the first administrator) runs the platform
UPDATE "users" SET "is_platform_admin" = true WHERE "username" = 'admin';
