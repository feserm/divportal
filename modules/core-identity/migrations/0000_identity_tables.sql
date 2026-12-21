CREATE TABLE "identity_auth_method" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"subject" text NOT NULL,
	"password_hash" text,
	"review_claims" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login_at" timestamp with time zone,
	CONSTRAINT "identity_auth_method_provider_format" CHECK ("identity_auth_method"."provider" ~ '^[a-z][a-z0-9-]{0,62}$'),
	CONSTRAINT "identity_auth_method_password_only_local" CHECK (("identity_auth_method"."provider" = 'local') = ("identity_auth_method"."password_hash" is not null)),
	CONSTRAINT "identity_auth_method_review_claims_size" CHECK ("identity_auth_method"."review_claims" is null or octet_length("identity_auth_method"."review_claims"::text) <= 4096)
);
--> statement-breakpoint
CREATE TABLE "identity_first_run_token" (
	"id" uuid PRIMARY KEY NOT NULL,
	"secret_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"redeemed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "identity_login_failure" (
	"key_hash" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"window_seconds" integer NOT NULL,
	"context" text DEFAULT 'sign-in' NOT NULL,
	"failures" integer NOT NULL,
	"user_id" uuid,
	CONSTRAINT "identity_login_failure_key_hash_window_start_context_pk" PRIMARY KEY("key_hash","window_start","context"),
	CONSTRAINT "identity_login_failure_count_positive" CHECK ("identity_login_failure"."failures" >= 1),
	CONSTRAINT "identity_login_failure_window_positive" CHECK ("identity_login_failure"."window_seconds" >= 1)
);
--> statement-breakpoint
CREATE TABLE "identity_login_state" (
	"id" uuid PRIMARY KEY NOT NULL,
	"provider_id" text NOT NULL,
	"state_hash" text NOT NULL,
	"nonce_hash" text NOT NULL,
	"binding_hash" text NOT NULL,
	"purpose" text DEFAULT 'login' NOT NULL,
	"link_user_id" uuid,
	"reauth_session_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "identity_login_state_purpose_known" CHECK ("identity_login_state"."purpose" in ('login', 'link', 'reauth')),
	CONSTRAINT "identity_login_state_purpose_fields" CHECK (("identity_login_state"."purpose" = 'login' and "identity_login_state"."link_user_id" is null and "identity_login_state"."reauth_session_id" is null)
        or ("identity_login_state"."purpose" = 'link' and "identity_login_state"."link_user_id" is not null and "identity_login_state"."reauth_session_id" is null)
        or ("identity_login_state"."purpose" = 'reauth' and "identity_login_state"."link_user_id" is not null and "identity_login_state"."reauth_session_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "identity_login_throttle" (
	"key_hash" text PRIMARY KEY NOT NULL,
	"failures" integer NOT NULL,
	"last_failure_at" timestamp with time zone NOT NULL,
	"blocked_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "identity_mail_token" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"secret_hash" text NOT NULL,
	"email" text,
	"provider" text,
	"subject" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "identity_mail_token_purpose_known" CHECK ("identity_mail_token"."purpose" in ('password-reset', 'email-verification', 'oidc-link')),
	CONSTRAINT "identity_mail_token_link_has_identity" CHECK (("identity_mail_token"."purpose" = 'oidc-link') = ("identity_mail_token"."provider" is not null and "identity_mail_token"."subject" is not null)),
	CONSTRAINT "identity_mail_token_verification_has_email" CHECK (("identity_mail_token"."purpose" = 'email-verification') = ("identity_mail_token"."email" is not null))
);
--> statement-breakpoint
CREATE TABLE "identity_session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"secret_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"authenticated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "identity_token" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"secret_hash" text NOT NULL,
	"scopes" text[] DEFAULT '{}'::text[] NOT NULL,
	"expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identity_token_prefix_format" CHECK ("identity_token"."prefix" ~ '^[A-Za-z0-9]{8}$')
);
--> statement-breakpoint
CREATE TABLE "identity_user" (
	"id" uuid PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"email" text,
	"email_verified_at" timestamp with time zone,
	"status" text DEFAULT 'pending' NOT NULL,
	"deleted_at" timestamp with time zone,
	"display_name" text,
	"bio" text,
	"avatar_blob_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identity_user_username_format" CHECK ("identity_user"."username" ~ '^[a-z0-9_-]{3,31}$'),
	CONSTRAINT "identity_user_status_known" CHECK ("identity_user"."status" in ('pending', 'active', 'rejected', 'deactivated')),
	CONSTRAINT "identity_user_display_name_length" CHECK (char_length("identity_user"."display_name") <= 100),
	CONSTRAINT "identity_user_bio_length" CHECK (char_length("identity_user"."bio") <= 2000),
	CONSTRAINT "identity_user_verified_has_email" CHECK ("identity_user"."email_verified_at" is null or "identity_user"."email" is not null)
);
--> statement-breakpoint
ALTER TABLE "identity_auth_method" ADD CONSTRAINT "identity_auth_method_user_id_identity_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."identity_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_login_state" ADD CONSTRAINT "identity_login_state_link_user_id_identity_user_id_fk" FOREIGN KEY ("link_user_id") REFERENCES "public"."identity_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_login_state" ADD CONSTRAINT "identity_login_state_reauth_session_id_identity_session_id_fk" FOREIGN KEY ("reauth_session_id") REFERENCES "public"."identity_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_mail_token" ADD CONSTRAINT "identity_mail_token_user_id_identity_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."identity_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_session" ADD CONSTRAINT "identity_session_user_id_identity_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."identity_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_token" ADD CONSTRAINT "identity_token_user_id_identity_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."identity_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "identity_auth_method_provider_subject_uidx" ON "identity_auth_method" USING btree ("provider","subject");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_auth_method_local_user_uidx" ON "identity_auth_method" USING btree ("user_id") WHERE "identity_auth_method"."provider" = 'local';--> statement-breakpoint
CREATE INDEX "identity_auth_method_user_idx" ON "identity_auth_method" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_first_run_token_hash_uidx" ON "identity_first_run_token" USING btree ("secret_hash");--> statement-breakpoint
CREATE INDEX "identity_login_failure_window_start_idx" ON "identity_login_failure" USING btree ("window_start");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_login_state_hash_uidx" ON "identity_login_state" USING btree ("state_hash");--> statement-breakpoint
CREATE INDEX "identity_login_state_expires_idx" ON "identity_login_state" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "identity_login_throttle_last_failure_idx" ON "identity_login_throttle" USING btree ("last_failure_at");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_mail_token_hash_uidx" ON "identity_mail_token" USING btree ("secret_hash");--> statement-breakpoint
CREATE INDEX "identity_mail_token_user_idx" ON "identity_mail_token" USING btree ("user_id","purpose");--> statement-breakpoint
CREATE INDEX "identity_mail_token_expires_idx" ON "identity_mail_token" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_session_secret_hash_uidx" ON "identity_session" USING btree ("secret_hash");--> statement-breakpoint
CREATE INDEX "identity_session_user_idx" ON "identity_session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "identity_session_expires_idx" ON "identity_session" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_token_prefix_uidx" ON "identity_token" USING btree ("prefix");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_token_user_name_uidx" ON "identity_token" USING btree ("user_id","name") WHERE "identity_token"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "identity_token_expires_idx" ON "identity_token" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_user_username_uidx" ON "identity_user" USING btree ("username");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_user_email_verified_uidx" ON "identity_user" USING btree (lower("email")) WHERE "identity_user"."email" is not null and "identity_user"."email_verified_at" is not null;--> statement-breakpoint
CREATE INDEX "identity_user_email_idx" ON "identity_user" USING btree (lower("email"));