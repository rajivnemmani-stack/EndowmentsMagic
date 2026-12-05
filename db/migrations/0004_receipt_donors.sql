CREATE TYPE "public"."receipt_source" AS ENUM('vendor', 'donor');--> statement-breakpoint
ALTER TABLE "goods_receipts" ALTER COLUMN "supplier_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD COLUMN "source" "receipt_source" DEFAULT 'vendor' NOT NULL;--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD COLUMN "donor_name" text;--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD COLUMN "donor_phone" varchar(20);--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD COLUMN "donor_address" text;--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD COLUMN "donor_pan" varchar(10);--> statement-breakpoint
CREATE INDEX "grn_donor_phone_idx" ON "goods_receipts" USING btree ("org_id","donor_phone");--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD CONSTRAINT "grn_source_party" CHECK (("goods_receipts"."source" = 'vendor' AND "goods_receipts"."supplier_id" IS NOT NULL) OR ("goods_receipts"."source" = 'donor' AND "goods_receipts"."donor_name" IS NOT NULL AND "goods_receipts"."po_id" IS NULL));