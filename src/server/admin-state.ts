import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb, hasDatabase, schema } from "./db";

/** Whether the first admin still has to be created (the setup page works only then). */
export async function needsSetup() {
  if (!hasDatabase()) return false;
  const [{ n }] = await getDb().select({ n: sql<number>`count(*)::int` }).from(schema.adminUsers);
  return n === 0;
}

/**
 * First-admin setup on the internet needs ADMIN_SETUP_TOKEN (any long random value in the hosting settings), typed
 * into the setup form. Without it set, setup stays closed in production. On a developer's computer it isn't needed.
 */
export const setupNeedsToken = () => process.env.NODE_ENV === "production";

export function setupTokenOk(given: string | undefined) {
  if (!setupNeedsToken()) return true;
  const want = process.env.ADMIN_SETUP_TOKEN?.trim();
  if (!want || want.length < 16 || !given) return false;
  const a = createHash("sha256").update(given.trim()).digest(), b = createHash("sha256").update(want).digest();
  return timingSafeEqual(a, b);
}
