CREATE TABLE "data_quality_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invocation_id" text NOT NULL,
	"test_id" text NOT NULL,
	"rule" text NOT NULL,
	"test_name" text NOT NULL,
	"dataset" text NOT NULL,
	"column_name" text,
	"severity" text NOT NULL,
	"status" text NOT NULL,
	"passed" boolean NOT NULL,
	"failing_rows" bigint DEFAULT 0 NOT NULL,
	"message" text,
	"checked_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "dq_results_invocation_test_uq" ON "data_quality_results" USING btree ("invocation_id","test_id");--> statement-breakpoint
CREATE INDEX "dq_results_checked_idx" ON "data_quality_results" USING btree ("checked_at" DESC NULLS LAST);