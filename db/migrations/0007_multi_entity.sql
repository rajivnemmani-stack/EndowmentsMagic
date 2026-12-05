CREATE TABLE "user_access" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"org_id" integer NOT NULL,
	"role_id" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" text DEFAULT 'system' NOT NULL,
	"updated_by" text DEFAULT 'system' NOT NULL
);
--> statement-breakpoint
DROP INDEX "users_org_username_uq";--> statement-breakpoint
DROP INDEX "users_org_phone_uq";--> statement-breakpoint
ALTER TABLE "user_access" ADD CONSTRAINT "user_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_access" ADD CONSTRAINT "user_access_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_access" ADD CONSTRAINT "user_access_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_access_user_org_uq" ON "user_access" USING btree ("user_id","org_id");--> statement-breakpoint
CREATE INDEX "user_access_org_idx" ON "user_access" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_uq" ON "users" USING btree ("username");--> statement-breakpoint
CREATE UNIQUE INDEX "users_phone_uq" ON "users" USING btree ("phone");--> statement-breakpoint
-- every existing user keeps exactly the access they had
INSERT INTO "user_access" ("user_id", "org_id", "role_id", "active") SELECT "id", "org_id", "role_id", "active" FROM "users" ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE "roles" SET "permissions" = "permissions" || '["dashboard.view"]'::jsonb WHERE "is_system" AND "code" IN ('eo', 'viewer');
