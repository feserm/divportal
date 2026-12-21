CREATE TABLE "brapi_client_budget" (
	"base_url" text PRIMARY KEY NOT NULL,
	"tokens" double precision NOT NULL,
	"allowed" boolean NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"paused_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "brapi_client_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"base_url" text NOT NULL,
	"entity" text NOT NULL,
	"body" "bytea" NOT NULL,
	"bytes" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "brapi_client_cache_expires_idx" ON "brapi_client_cache" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "brapi_client_cache_created_idx" ON "brapi_client_cache" USING btree ("created_at");