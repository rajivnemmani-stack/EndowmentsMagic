CREATE TYPE "public"."approval_operation" AS ENUM('create', 'update', 'delete', 'reopen', 'reverse', 'unlock', 'other');--> statement-breakpoint
CREATE TYPE "public"."approval_status" AS ENUM('pending', 'applying', 'approved', 'rejected', 'withdrawn', 'failed');--> statement-breakpoint
CREATE TYPE "public"."approval_step" AS ENUM('submitted', 'approved', 'rejected', 'withdrawn', 'failed');--> statement-breakpoint
CREATE TABLE "approval_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"step" "approval_step" NOT NULL,
	"by_user" integer NOT NULL,
	"by_name" text NOT NULL,
	"by_role" text NOT NULL,
	"note" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "approval_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"action" varchar(60) NOT NULL,
	"operation" "approval_operation" NOT NULL,
	"ref" varchar(80),
	"title" text NOT NULL,
	"reason" text,
	"payload" jsonb NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"status" "approval_status" DEFAULT 'pending' NOT NULL,
	"requested_by" integer NOT NULL,
	"requested_by_name" text NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" integer,
	"decided_by_name" text,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"error" text,
	"requester_seen_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "approval_events" ADD CONSTRAINT "approval_events_request_id_approval_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."approval_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval_events" ADD CONSTRAINT "approval_events_by_user_users_id_fk" FOREIGN KEY ("by_user") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "approval_events_by_request" ON "approval_events" USING btree ("request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "approval_one_open_per_record" ON "approval_requests" USING btree ("org_id","ref") WHERE "approval_requests"."status" in ('pending', 'applying') and "approval_requests"."ref" is not null;--> statement-breakpoint
CREATE INDEX "approval_by_status" ON "approval_requests" USING btree ("org_id","status");--> statement-breakpoint
CREATE INDEX "approval_by_requester" ON "approval_requests" USING btree ("requested_by","status");--> statement-breakpoint
-- Built-in roles of existing entities get the approval workflow defaults (custom roles are left alone).
UPDATE "roles" r SET "permissions" = (
  SELECT jsonb_agg(DISTINCT p) FROM jsonb_array_elements_text(r."permissions" || CASE r."code"
    WHEN 'eo' THEN '["approvals.decide","approvals.view"]'::jsonb
    WHEN 'viewer' THEN '["approvals.view"]'::jsonb
    WHEN 'clerk' THEN '["masters.edit","sales.reopen"]'::jsonb
    WHEN 'accountant' THEN '["accounts.close"]'::jsonb
    ELSE '[]'::jsonb END) p
) WHERE r."is_system" AND r."code" IN ('eo', 'viewer', 'clerk', 'accountant');
