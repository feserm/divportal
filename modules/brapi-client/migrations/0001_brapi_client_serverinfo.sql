CREATE TABLE "brapi_client_serverinfo" (
	"base_url" text PRIMARY KEY NOT NULL,
	"calls" jsonb,
	"server_name" text,
	"taken_at" timestamp with time zone,
	"checked_at" timestamp with time zone NOT NULL,
	"last_error" text,
	"last_status" integer
);
