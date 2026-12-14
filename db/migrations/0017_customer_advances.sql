CREATE TABLE "customer_advances" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"client_id" integer NOT NULL,
	"doc_no" varchar(40) NOT NULL,
	"received_on" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"used" numeric(14, 2) DEFAULT '0' NOT NULL,
	"cash_account_id" integer NOT NULL,
	"voucher_id" integer NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	CONSTRAINT "advance_amounts" CHECK ("customer_advances"."amount" > 0 and "customer_advances"."used" >= 0 and "customer_advances"."used" <= "customer_advances"."amount")
);
--> statement-breakpoint
ALTER TABLE "due_payments" ADD COLUMN "advance_id" integer;--> statement-breakpoint
ALTER TABLE "customer_advances" ADD CONSTRAINT "customer_advances_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_advances" ADD CONSTRAINT "customer_advances_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_advances" ADD CONSTRAINT "customer_advances_cash_account_id_accounts_id_fk" FOREIGN KEY ("cash_account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_advances" ADD CONSTRAINT "customer_advances_voucher_id_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."vouchers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "advances_org_doc_uq" ON "customer_advances" USING btree ("org_id","doc_no");--> statement-breakpoint
CREATE INDEX "advances_client_idx" ON "customer_advances" USING btree ("org_id","client_id");--> statement-breakpoint
ALTER TABLE "due_payments" ADD CONSTRAINT "due_payments_advance_id_customer_advances_id_fk" FOREIGN KEY ("advance_id") REFERENCES "public"."customer_advances"("id") ON DELETE no action ON UPDATE no action;