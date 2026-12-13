ALTER TABLE "items" ADD COLUMN "base_name" text;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "size" numeric(10, 3);--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "size_unit" varchar(4);--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_size_whole" CHECK (("items"."size" IS NULL) = ("items"."size_unit" IS NULL) AND ("items"."size" IS NULL OR "items"."size" > 0) AND ("items"."size_unit" IS NULL OR "items"."size_unit" IN ('ml', 'l', 'g', 'kg')));