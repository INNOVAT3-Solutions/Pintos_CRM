CREATE TABLE "team_profiles" (
	"ghl_user_id" text PRIMARY KEY NOT NULL,
	"display_name" text,
	"photo" text,
	"photo_updated_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "confirm_token" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "confirm_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "confirmed_via" text;--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_confirm_token_idx" ON "jobs" USING btree ("confirm_token");