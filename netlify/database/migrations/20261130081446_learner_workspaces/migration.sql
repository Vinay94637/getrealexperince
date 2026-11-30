CREATE TABLE "learner_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"email" varchar(254) NOT NULL UNIQUE,
	"first_name" varchar(40) NOT NULL,
	"password_salt" varchar(32) NOT NULL,
	"password_hash" varchar(64) NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"progress" jsonb
);
--> statement-breakpoint
CREATE TABLE "learner_auth_limits" (
	"key" varchar(64) PRIMARY KEY,
	"attempts" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "learner_sessions" (
	"token_hash" varchar(64) PRIMARY KEY,
	"account_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "learner_auth_limits_expires_idx" ON "learner_auth_limits" ("expires_at");--> statement-breakpoint
CREATE INDEX "learner_sessions_expires_idx" ON "learner_sessions" ("expires_at");--> statement-breakpoint
CREATE INDEX "learner_sessions_account_idx" ON "learner_sessions" ("account_id");--> statement-breakpoint
ALTER TABLE "learner_sessions" ADD CONSTRAINT "learner_sessions_account_id_learner_accounts_id_fkey" FOREIGN KEY ("account_id") REFERENCES "learner_accounts"("id") ON DELETE CASCADE;