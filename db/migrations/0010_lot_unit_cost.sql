ALTER TABLE "stock_lots" ADD COLUMN "unit_cost" numeric(14, 4);--> statement-breakpoint
UPDATE "stock_lots" l SET "unit_cost" = g."rate" FROM "grn_lines" g WHERE g."lot_id" = l."id" AND g."rate" IS NOT NULL;
