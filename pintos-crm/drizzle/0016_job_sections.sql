CREATE TABLE "job_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"contact_id" text NOT NULL,
	"service" text NOT NULL,
	"place" text DEFAULT '' NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"staff_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_sections" ADD CONSTRAINT "job_sections_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "job_sections_job_idx" ON "job_sections" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "job_sections_contact_idx" ON "job_sections" USING btree ("contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_sections_running_idx" ON "job_sections" USING btree ("job_id") WHERE "job_sections"."ended_at" is null;