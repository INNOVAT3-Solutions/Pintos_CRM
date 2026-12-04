ALTER TABLE "jobs" ADD COLUMN "done_token" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "done_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "job_id" uuid;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_done_token_idx" ON "jobs" USING btree ("done_token");--> statement-breakpoint
CREATE INDEX "photos_job_idx" ON "photos" USING btree ("job_id");