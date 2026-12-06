CREATE TABLE "due_promises" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"client_id" integer NOT NULL,
	"promised_on" date NOT NULL,
	"made_on" date NOT NULL,
	"owed_then" numeric(14, 2) NOT NULL,
	"source" varchar(12) NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "due_promises" ADD CONSTRAINT "due_promises_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "due_promises" ADD CONSTRAINT "due_promises_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "due_promises_client_idx" ON "due_promises" USING btree ("org_id","client_id","promised_on");