CREATE TYPE "public"."check_status" AS ENUM('pending', 'ok', 'redirected', 'broken', 'blocked', 'temporary', 'missing', 'captcha', 'invalid_content');--> statement-breakpoint
CREATE TYPE "public"."circuit_state" AS ENUM('closed', 'open', 'half_open');--> statement-breakpoint
CREATE TYPE "public"."job_status" AS ENUM('draft', 'confirming', 'running', 'paused', 'stopped', 'completed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."link_type" AS ENUM('homepage', 'linkedin', 'researchgate', 'orcid', 'externalphoto', 'expertwitness', 'wikipedia', 'cv');--> statement-breakpoint
CREATE TABLE "domain_circuits" (
	"domain" text PRIMARY KEY NOT NULL,
	"state" "circuit_state" DEFAULT 'closed' NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"cooldown_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_doctors" (
	"id" serial PRIMARY KEY NOT NULL,
	"job_id" integer NOT NULL,
	"evoid" integer NOT NULL,
	"title" text,
	"firstname" text,
	"lastname" text,
	"city" text,
	"specialization" text,
	"additionalspecialization" text,
	"raw_urls" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "link_checks" (
	"id" serial PRIMARY KEY NOT NULL,
	"job_id" integer NOT NULL,
	"evoid" integer NOT NULL,
	"doctor_name" text,
	"link_type" "link_type" NOT NULL,
	"url" text NOT NULL,
	"status" "check_status" DEFAULT 'pending' NOT NULL,
	"http_code" integer,
	"normalized_error" text,
	"redirect_chain" jsonb,
	"mime" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"locked_at" timestamp with time zone,
	"locked_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "validation_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"status" "job_status" DEFAULT 'draft' NOT NULL,
	"filters" jsonb NOT NULL,
	"link_types" jsonb NOT NULL,
	"doctor_count" integer DEFAULT 0 NOT NULL,
	"url_count" integer DEFAULT 0 NOT NULL,
	"completed_count" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_doctors" ADD CONSTRAINT "job_doctors_job_id_validation_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."validation_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_checks" ADD CONSTRAINT "link_checks_job_id_validation_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."validation_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "job_doctors_job_id_idx" ON "job_doctors" USING btree ("job_id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_doctors_job_evoid_uidx" ON "job_doctors" USING btree ("job_id","evoid");--> statement-breakpoint
CREATE INDEX "link_checks_job_status_idx" ON "link_checks" USING btree ("job_id","status");--> statement-breakpoint
CREATE INDEX "link_checks_pending_idx" ON "link_checks" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "link_checks_job_type_idx" ON "link_checks" USING btree ("job_id","link_type");