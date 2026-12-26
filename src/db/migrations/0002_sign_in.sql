CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sign_in_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"method" text NOT NULL,
	"address" text NOT NULL,
	"code_hash" text NOT NULL,
	"ip_hash" text,
	"status" text NOT NULL,
	"wrong_attempts" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "sign_in_codes_method_check" CHECK ("sign_in_codes"."method" in ('telegram', 'email')),
	CONSTRAINT "sign_in_codes_status_check" CHECK ("sign_in_codes"."status" in ('sending', 'sent', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sign_in_method" text NOT NULL,
	"phone" text,
	"email" text,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_phone_unique" UNIQUE("phone"),
	CONSTRAINT "users_sign_in_method_check" CHECK ("users"."sign_in_method" in ('telegram', 'email')),
	CONSTRAINT "users_address_check" CHECK (("users"."sign_in_method" = 'telegram' and "users"."phone" is not null)
        or ("users"."sign_in_method" = 'email' and "users"."phone" is null and "users"."email" is not null))
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sign_in_codes_address_idx" ON "sign_in_codes" USING btree ("method","address","created_at");--> statement-breakpoint
CREATE INDEX "sign_in_codes_ip_idx" ON "sign_in_codes" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree ("email") WHERE "users"."sign_in_method" = 'email';