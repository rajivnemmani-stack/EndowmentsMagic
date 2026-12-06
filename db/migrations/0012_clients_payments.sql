CREATE TYPE "public"."due_direction" AS ENUM('pay', 'receive');--> statement-breakpoint
CREATE TYPE "public"."due_status" AS ENUM('open', 'part_paid', 'settled', 'cancelled');--> statement-breakpoint
CREATE TABLE "clients" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"name" text NOT NULL,
	"contact_person" text,
	"phone" varchar(20),
	"email" text,
	"address" text,
	"gstin" varchar(15),
	"pan" varchar(10),
	"credit_days" integer DEFAULT 30 NOT NULL,
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text DEFAULT 'system' NOT NULL,
	"updated_by" text DEFAULT 'system' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "due_payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"due_id" integer NOT NULL,
	"paid_on" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"cash_account_id" integer NOT NULL,
	"voucher_id" integer NOT NULL,
	"instrument_ref" varchar(60),
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "due_payment_positive" CHECK ("due_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "dues" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"direction" "due_direction" NOT NULL,
	"doc_no" varchar(40) NOT NULL,
	"supplier_id" integer,
	"client_id" integer,
	"bill_no" varchar(60),
	"description" text NOT NULL,
	"bill_date" date NOT NULL,
	"due_date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"paid" numeric(14, 2) DEFAULT '0' NOT NULL,
	"status" "due_status" DEFAULT 'open' NOT NULL,
	"account_id" integer,
	"voucher_id" integer,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "due_one_party" CHECK (("dues"."direction" = 'pay' and "dues"."supplier_id" is not null and "dues"."client_id" is null) or ("dues"."direction" = 'receive' and "dues"."client_id" is not null and "dues"."supplier_id" is null)),
	CONSTRAINT "due_amounts" CHECK ("dues"."amount" > 0 and "dues"."paid" >= 0 and "dues"."paid" <= "dues"."amount"),
	CONSTRAINT "due_dates" CHECK ("dues"."due_date" >= "dues"."bill_date")
);
--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD COLUMN "client_id" integer;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_payments" ADD CONSTRAINT "due_payments_due_id_dues_id_fk" FOREIGN KEY ("due_id") REFERENCES "public"."dues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_payments" ADD CONSTRAINT "due_payments_cash_account_id_accounts_id_fk" FOREIGN KEY ("cash_account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_payments" ADD CONSTRAINT "due_payments_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dues" ADD CONSTRAINT "dues_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dues" ADD CONSTRAINT "dues_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dues" ADD CONSTRAINT "dues_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dues" ADD CONSTRAINT "dues_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dues" ADD CONSTRAINT "dues_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "clients_org_name_uq" ON "clients" USING btree ("org_id","name");--> statement-breakpoint
CREATE INDEX "due_payments_due_idx" ON "due_payments" USING btree ("due_id");--> statement-breakpoint
CREATE UNIQUE INDEX "dues_org_doc_uq" ON "dues" USING btree ("org_id","doc_no");--> statement-breakpoint
CREATE INDEX "dues_open_idx" ON "dues" USING btree ("org_id","direction","status","due_date");--> statement-breakpoint
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Built-in roles of existing entities get the Payments module defaults (custom roles are left alone).
UPDATE "roles" r SET "permissions" = (
  SELECT jsonb_agg(DISTINCT p) FROM jsonb_array_elements_text(r."permissions" || CASE r."code"
    WHEN 'eo' THEN '["payments.view","payments.edit"]'::jsonb
    WHEN 'accountant' THEN '["payments.view","payments.edit"]'::jsonb
    WHEN 'viewer' THEN '["payments.view"]'::jsonb
    ELSE '[]'::jsonb END) p
) WHERE r."is_system" AND r."code" IN ('eo', 'accountant', 'viewer');
