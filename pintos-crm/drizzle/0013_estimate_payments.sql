ALTER TABLE "estimates" ADD COLUMN "ghl_invoice_id" text;--> statement-breakpoint
ALTER TABLE "estimates" ADD COLUMN "pay_url" text;--> statement-breakpoint
ALTER TABLE "estimates" ADD COLUMN "paid_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "estimates" ADD COLUMN "pay_mode" text;