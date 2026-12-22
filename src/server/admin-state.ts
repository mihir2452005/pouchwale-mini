import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";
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

function sameSecret(given: string | undefined, want: string | undefined) {
  want = want?.trim();
  if (!want || want.length < 16 || !given) return false;
  const a = createHash("sha256").update(given.trim()).digest(), b = createHash("sha256").update(want).digest();
  return timingSafeEqual(a, b);
}

export function setupTokenOk(given: string | undefined) {
  if (!setupNeedsToken()) return true;
  return sameSecret(given, process.env.ADMIN_SETUP_TOKEN);
}

/*
 * Lost access: with ADMIN_RECOVERY_TOKEN (16+ characters) in the hosting settings, the setup page opens once more
 * and creates one extra superadmin for whoever types that token. Each token value works a single time (its
 * fingerprint is kept in settings), so a token left behind in the hosting settings is harmless after use.
 */
export const RECOVERY_KEY = "admin_recovery_used";
export const recoveryFingerprint = () => {
  const t = process.env.ADMIN_RECOVERY_TOKEN?.trim();
  return t && t.length >= 16 ? createHash("sha256").update(`recovery:${t}`).digest("hex").slice(0, 32) : null;
};

export async function recoveryOpen() {
  const fp = recoveryFingerprint();
  if (!fp || !hasDatabase()) return false;
  const [row] = await getDb().select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, RECOVERY_KEY));
  return !((row?.value as { used?: string[] } | undefined)?.used ?? []).includes(fp);
}

export const recoveryTokenOk = (given: string | undefined) => sameSecret(given, process.env.ADMIN_RECOVERY_TOKEN);
