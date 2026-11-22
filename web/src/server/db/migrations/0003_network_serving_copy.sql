CREATE TABLE "network_changes" (
	"route_code" text NOT NULL,
	"content_hash" text NOT NULL,
	"change_date" date NOT NULL,
	"change_type" text NOT NULL,
	"operator_changed" boolean DEFAULT false NOT NULL,
	"stops_changed" boolean DEFAULT false NOT NULL,
	"shape_changed" boolean DEFAULT false NOT NULL,
	"schedule_changed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "network_changes_route_code_content_hash_pk" PRIMARY KEY("route_code","content_hash")
);
--> statement-breakpoint
CREATE TABLE "network_directions" (
	"route_code" text NOT NULL,
	"direction" text NOT NULL,
	"destination" text,
	"is_itinerary" boolean DEFAULT false NOT NULL,
	"stop_count" integer DEFAULT 0 NOT NULL,
	"length_meters" integer DEFAULT 0 NOT NULL,
	"path" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "network_directions_route_code_direction_pk" PRIMARY KEY("route_code","direction")
);
--> statement-breakpoint
CREATE TABLE "network_route_stops" (
	"route_code" text NOT NULL,
	"direction" text NOT NULL,
	"stop_sequence" integer NOT NULL,
	"stop_code" text,
	"stop_name" text,
	"comuna" text,
	"street_axis" text,
	"lat" double precision,
	"lon" double precision,
	CONSTRAINT "network_route_stops_route_code_direction_stop_sequence_pk" PRIMARY KEY("route_code","direction","stop_sequence")
);
--> statement-breakpoint
CREATE TABLE "network_routes" (
	"route_code" text PRIMARY KEY NOT NULL,
	"content_hash" text NOT NULL,
	"operator_id" integer,
	"operator_name" text,
	"operator_color" text,
	"has_ida" boolean NOT NULL,
	"has_regreso" boolean NOT NULL,
	"stop_count" integer DEFAULT 0 NOT NULL,
	"valid_from" date,
	"first_seen" date,
	"version_count" integer DEFAULT 1 NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "network_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"route_code" text NOT NULL,
	"direction" text NOT NULL,
	"day_type" text NOT NULL,
	"day_type_raw" text,
	"start_time" text,
	"end_time" text
);
--> statement-breakpoint
CREATE TABLE "network_stops" (
	"stop_code" text PRIMARY KEY NOT NULL,
	"stop_name" text,
	"comuna" text,
	"street_axis" text,
	"lat" double precision NOT NULL,
	"lon" double precision NOT NULL
);
--> statement-breakpoint
ALTER TABLE "network_directions" ADD CONSTRAINT "network_directions_route_code_network_routes_route_code_fk" FOREIGN KEY ("route_code") REFERENCES "public"."network_routes"("route_code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "network_route_stops" ADD CONSTRAINT "network_route_stops_route_code_network_routes_route_code_fk" FOREIGN KEY ("route_code") REFERENCES "public"."network_routes"("route_code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "network_schedules" ADD CONSTRAINT "network_schedules_route_code_network_routes_route_code_fk" FOREIGN KEY ("route_code") REFERENCES "public"."network_routes"("route_code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "network_changes_date_idx" ON "network_changes" USING btree ("change_date" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "network_route_stops_stop_idx" ON "network_route_stops" USING btree ("stop_code");--> statement-breakpoint
CREATE INDEX "network_schedules_route_idx" ON "network_schedules" USING btree ("route_code");--> statement-breakpoint
CREATE INDEX "network_stops_comuna_idx" ON "network_stops" USING btree ("comuna");