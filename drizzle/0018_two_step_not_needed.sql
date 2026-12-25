-- Admins who may log in without two-step login even while ADMIN_REQUIRE_2FA asks everyone for it.
ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "totp_exempt" boolean DEFAULT false NOT NULL;
