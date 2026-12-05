CREATE TYPE "public"."account_type" AS ENUM('asset', 'liability', 'fund', 'income', 'expense');--> statement-breakpoint
CREATE TYPE "public"."voucher_type" AS ENUM('receipt', 'payment', 'contra', 'journal', 'sales', 'purchase');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"code" varchar(12) NOT NULL,
	"name" text NOT NULL,
	"name_local" text,
	"type" "account_type" NOT NULL,
	"group_name" text NOT NULL,
	"is_cash" boolean DEFAULT false NOT NULL,
	"system_key" varchar(40),
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text DEFAULT 'system' NOT NULL,
	"updated_by" text DEFAULT 'system' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "period_locks" (
	"org_id" integer PRIMARY KEY NOT NULL,
	"locked_up_to" date NOT NULL,
	"locked_by" text NOT NULL,
	"locked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "voucher_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"voucher_id" integer NOT NULL,
	"account_id" integer NOT NULL,
	"debit" numeric(14, 2) DEFAULT '0' NOT NULL,
	"credit" numeric(14, 2) DEFAULT '0' NOT NULL,
	"supplier_id" integer,
	"note" text,
	CONSTRAINT "vline_one_side" CHECK (("voucher_lines"."debit" >= 0 and "voucher_lines"."credit" >= 0 and ("voucher_lines"."debit" = 0) <> ("voucher_lines"."credit" = 0)))
);
--> statement-breakpoint
CREATE TABLE "vouchers" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"voucher_no" varchar(40) NOT NULL,
	"type" "voucher_type" NOT NULL,
	"voucher_date" date NOT NULL,
	"narration" text NOT NULL,
	"source" varchar(20) DEFAULT 'manual' NOT NULL,
	"source_ref" varchar(60),
	"party_name" text,
	"party_pan" varchar(10),
	"instrument_ref" varchar(60),
	"reverses_id" integer,
	"reversed_by_id" integer,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "period_locks" ADD CONSTRAINT "period_locks_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_org_code_uq" ON "accounts" USING btree ("org_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_org_key_uq" ON "accounts" USING btree ("org_id","system_key");--> statement-breakpoint
CREATE INDEX "vlines_voucher_idx" ON "voucher_lines" USING btree ("voucher_id");--> statement-breakpoint
CREATE INDEX "vlines_account_idx" ON "voucher_lines" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vouchers_org_no_uq" ON "vouchers" USING btree ("org_id","voucher_no");--> statement-breakpoint
CREATE INDEX "vouchers_org_date_idx" ON "vouchers" USING btree ("org_id","voucher_date");--> statement-breakpoint
CREATE INDEX "vouchers_source_idx" ON "vouchers" USING btree ("org_id","source","source_ref");--> statement-breakpoint
UPDATE "roles" SET "permissions" = "permissions" || '["accounts.view","accounts.post","accounts.close"]'::jsonb WHERE "is_system" AND "code" = 'eo' AND NOT ("permissions" ? 'accounts.view');--> statement-breakpoint
UPDATE "roles" SET "permissions" = "permissions" || '["accounts.view"]'::jsonb WHERE "is_system" AND "code" = 'viewer' AND NOT ("permissions" ? 'accounts.view');
