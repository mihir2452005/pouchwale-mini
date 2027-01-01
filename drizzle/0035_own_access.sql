-- One person's own access (1 Jan 2027): what this login may do, ticked by a superadmin. Empty (null) = the same as
-- their role, so nobody's access changes with this update.
ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "permissions" text[];
