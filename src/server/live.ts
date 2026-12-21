import "server-only";
import { timingSafeEqual } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { getDb, hasDatabase, schema } from "./db";
import { log } from "./errors";

/**
 * "Publish to live site": the replica (with the database and admin panel) decides what the live site shows.
 *
 *  Replica  (DATABASE_URL, LIVE_SITE_URL, LIVE_REFRESH_SECRET)
 *    Admin → Live site → "Publish to live site" copies the replica's PUBLISHED words, logo and prices into a
 *    snapshot (settings "live_snapshot"), served at GET /api/v1/live-snapshot, then asks the live site to refresh.
 *  Live site  (no DATABASE_URL; LIVE_SOURCE_URL = the replica, LIVE_REFRESH_SECRET)
 *    Reads that snapshot instead of a database, keeps the last good copy, and refreshes it in the background.
 *    A sleeping or broken replica never slows visitors down or empties the shop: they keep the last copy.
 */

export type LiveSnapshot = {
  /** published overrides per content section, exactly as stored (the live site merges them over its built-in wording) */
  content: Record<string, unknown>;
  /** the published price list, or null for the built-in sample list */
  pricing: unknown;
  publishedAt: string | null;
  publishedBy: string | null;
};

const KEY = "live_snapshot";
export const EMPTY_SNAPSHOT: LiveSnapshot = { content: {}, pricing: null, publishedAt: null, publishedBy: null };

const trimUrl = (u: string | undefined) => u?.trim().replace(/\/+$/, "") || null;
/** On the live site: where the replica is. */
export const liveSource = () => trimUrl(process.env.LIVE_SOURCE_URL);
/** On the replica: where the live site is. */
export const liveSiteUrl = () => trimUrl(process.env.LIVE_SITE_URL);
/** This server is the live site: no database of its own, content comes from the replica. */
export const isLiveMirror = () => !hasDatabase() && Boolean(liveSource());

// ── replica side ────────────────────────────────────────────────────────────────────────────

/** What the live site shows now (as last pushed from here). */
export async function readLiveSnapshot(): Promise<LiveSnapshot> {
  const [row] = await getDb().select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, KEY)).limit(1);
  return { ...EMPTY_SNAPSHOT, ...(row?.value as Partial<LiveSnapshot> | undefined) };
}

/** What the replica has published (visitors of the replica see this), in snapshot form. */
export async function currentPublished(): Promise<Pick<LiveSnapshot, "content" | "pricing">> {
  const db = getDb();
  const [sections, [pricing]] = await Promise.all([
    db.select({ section: schema.contentSections.section, data: schema.contentSections.data }).from(schema.contentSections),
    db.select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, "pricing")).limit(1),
  ]);
  return { content: Object.fromEntries(sections.map(s => [s.section, s.data])), pricing: pricing?.value ?? null };
}

/** Sections (and the price list) whose published version differs from what the live site shows. */
export function liveDifferences(live: LiveSnapshot, now: Pick<LiveSnapshot, "content" | "pricing">) {
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
  const keys = [...new Set([...Object.keys(live.content), ...Object.keys(now.content)])];
  return {
    sections: keys.filter(k => !same(live.content[k], now.content[k])),
    pricing: !same(live.pricing, now.pricing),
  };
}

/** Saves the replica's published words, logo and prices as what the live site shows. */
export async function saveLiveSnapshot(by: string): Promise<LiveSnapshot> {
  const snap: LiveSnapshot = { ...(await currentPublished()), publishedAt: new Date().toISOString(), publishedBy: by };
  await getDb().insert(schema.settings).values({ key: KEY, value: snap })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: snap, updatedAt: new Date() } });
  return snap;
}

/**
 * Tells the live site to fetch the new snapshot now (otherwise it picks it up within 15 minutes by itself).
 * The live site may be asleep on Render's free plan, so this waits up to a minute for it to wake.
 */
export async function pingLiveSite(): Promise<{ ok: boolean; reason?: string }> {
  const url = liveSiteUrl(), secret = process.env.LIVE_REFRESH_SECRET;
  if (!url || !secret) return { ok: false, reason: "LIVE_SITE_URL or LIVE_REFRESH_SECRET is not set on this site." };
  try {
    const r = await fetch(`${url}/api/v1/live-refresh`, { method: "POST", headers: { "x-live-refresh": secret }, signal: AbortSignal.timeout(60_000) });
    return r.ok ? { ok: true } : { ok: false, reason: `the live site answered ${r.status}` };
  } catch (err) {
    log("warn", "live site refresh failed", { err: String(err) });
    return { ok: false, reason: "the live site did not answer" };
  }
}

/** The git commit this server was built from (Render sets RENDER_GIT_COMMIT), or null when unknown. */
export const codeVersion = () => process.env.RENDER_GIT_COMMIT?.trim().slice(0, 7) || null;

/**
 * Which code the live website runs, from its health check. The button sends words, logo and prices only, so when
 * the two sites are built from different commits their design differs whatever is sent.
 */
export async function liveCodeVersion(): Promise<{ reached: boolean; code: string | null; visual: boolean }> {
  const url = liveSiteUrl();
  if (!url) return { reached: false, code: null, visual: false };
  try {
    const r = await fetch(`${url}/api/v1/health`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    const body = (await r.json()) as { code?: unknown; features?: unknown };
    return { reached: true, code: typeof body.code === "string" ? body.code : null, visual: Array.isArray(body.features) && body.features.includes("visual") };
  } catch {
    return { reached: false, code: null, visual: false };
  }
}

// ── live site side ──────────────────────────────────────────────────────────────────────────

const g = globalThis as unknown as { __pwmLastSnapshot?: LiveSnapshot };

/**
 * A copy of the snapshot saved with the build, so a live site that restarts while the replica is asleep still shows
 * the real prices and words (not the built-in samples) until the replica answers again.
 */
const SAVED_COPY = path.join(process.cwd(), ".next", "live-snapshot.json");

async function savedCopy(): Promise<LiveSnapshot | null> {
  try {
    const body: unknown = JSON.parse(await readFile(SAVED_COPY, "utf8"));
    return looksLikeSnapshot(body) ? body : null;
  } catch {
    return null;
  }
}

function looksLikeSnapshot(v: unknown): v is LiveSnapshot {
  return typeof v === "object" && v !== null && typeof (v as LiveSnapshot).content === "object" && (v as LiveSnapshot).content !== null;
}

/**
 * The replica's snapshot, or the last good copy when the replica can't be reached.
 * null only when there has never been a good copy (the built-in wording and prices are used then).
 */
export async function fetchLiveSnapshot(): Promise<LiveSnapshot | null> {
  const src = liveSource();
  if (!src) return null;
  // while building, give a sleeping replica time to wake; at run time this happens in the background anyway
  const building = process.env.NEXT_PHASE === "phase-production-build";
  try {
    const r = await fetch(`${src}/api/v1/live-snapshot`, { cache: "no-store", signal: AbortSignal.timeout(building ? 90_000 : 20_000) });
    if (!r.ok) throw new Error(`status ${r.status}`);
    const body: unknown = await r.json();
    if (!looksLikeSnapshot(body)) throw new Error("unexpected answer");
    const first = !g.__pwmLastSnapshot;
    g.__pwmLastSnapshot = body;
    // keep a copy on disk: written while building, and refreshed by the first good answer after each start
    if (building || first) await writeFile(SAVED_COPY, JSON.stringify(body)).catch(() => {});
    return body;
  } catch (err) {
    g.__pwmLastSnapshot ??= (await savedCopy()) ?? undefined;
    log("warn", "live snapshot: replica unreachable, keeping the last copy", { err: String(err), hasCopy: Boolean(g.__pwmLastSnapshot) });
    return g.__pwmLastSnapshot ?? null;
  }
}

/** Constant-time check of the refresh secret. */
export function refreshSecretOk(given: string | null) {
  const secret = process.env.LIVE_REFRESH_SECRET;
  if (!secret || secret.length < 32 || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
