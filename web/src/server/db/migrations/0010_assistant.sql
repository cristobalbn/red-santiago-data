CREATE TABLE "chat_usage" (
	"request_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid,
	"day" date NOT NULL,
	"reserved_micro_usd" integer NOT NULL,
	"cost_micro_usd" integer,
	"input_tokens" integer,
	"output_tokens" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_usage" ADD CONSTRAINT "chat_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_usage_day_idx" ON "chat_usage" USING btree ("day");--> statement-breakpoint
UPDATE "roles"
SET "permissions" = array_append("permissions", 'assistant:use')
WHERE "name" IN ('admin', 'analyst') AND "base_role" IS NULL AND NOT ('assistant:use' = ANY("permissions"));
