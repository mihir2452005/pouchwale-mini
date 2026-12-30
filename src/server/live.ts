import "server-only";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { can, type Admin } from "./auth";
import { getDb, hasDatabase, schema } from "./db";
import { bridgeSecretProblem, sendSealed } from "./bridge";
import { log } from "./errors";

/**
 * "Publish to live site": the replica (with the database and admin panel) decides what the live site shows.
 *
 *  Replica  (DATABASE_URL, LIVE_SITE_URL, BRIDGE_SECRET)
 *    "Publish" (or "Send to live website") in Admin copies the replica's PUBLISHED words, logo and prices into a
 *    snapshot (settings "live_snapshot"), served at POST /api/v1/live-snapshot, then asks the live site to refresh.
 *  Live site  (no DATABASE_URL; LIVE_SOURCE_URL = the replica, BRIDGE_SECRET)
 *    Reads that snapshot instead of a database, keeps the last good copy, and refreshes it in the background.
 *    A sleeping or broken replica never slows visitors down or empties the shop: they keep the last copy.
 *
 * Both messages are sealed like the shop's own (see bridge.ts): the secret never travels, the live site accepts a
 * "refresh" only from the replica and only once, and it shows only words and prices the replica sealed.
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
/** What this admin publishes shows on the shop straight away; otherwise it waits here until a superadmin sends it. */
export const goesLive = (admin: Admin) => !liveSiteUrl() || can(admin, "live.publish");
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

/** How many sections (the price list counts as one) are published here but not on the live site yet. */
export async function liveWaitingCount() {
  if (!liveSiteUrl()) return 0;
  const d = liveDifferences(await readLiveSnapshot(), await currentPublished());
  return d.sections.length + (d.pricing ? 1 : 0);
}

/** What to send: only these sections and/or the price list. Left out = everything published. */
export type LivePart = { sections?: string[]; pricing?: boolean };

/**
 * Saves the replica's published words, logo and prices as what the live site shows. With `only`, the rest of the
 * live site stays as it is, so publishing one section never puts prices live that nobody has sent yet.
 */
export async function saveLiveSnapshot(by: string, only?: LivePart): Promise<LiveSnapshot> {
  return getDb().transaction(async tx => {
    const s = schema.settings;
    await tx.insert(s).values({ key: KEY, value: EMPTY_SNAPSHOT }).onConflictDoNothing();
    // locked, so two people publishing at the same moment both end up on the live site
    const [row] = await tx.select({ value: s.value }).from(s).where(eq(s.key, KEY)).for("update");
    const live = { ...EMPTY_SNAPSHOT, ...(row?.value as Partial<LiveSnapshot> | undefined) };
    const now = await currentPublished();
    const snap: LiveSnapshot = {
      content: only ? { ...live.content, ...Object.fromEntries((only.sections ?? []).filter(k => k in now.content).map(k => [k, now.content[k]])) } : now.content,
      pricing: !only || only.pricing ? now.pricing : live.pricing,
      publishedAt: new Date().toISOString(), publishedBy: by,
    };
    await tx.update(s).set({ value: snap, updatedAt: new Date() }).where(eq(s.key, KEY));
    return snap;
  });
}

/**
 * Tells the live site to fetch the new snapshot now (otherwise it picks it up within 15 minutes by itself).
 * The live site may be asleep on Render's free plan, so this waits a little over a minute for it to wake.
 */
export async function pingLiveSite(): Promise<{ ok: boolean; reason?: string }> {
  const url = liveSiteUrl();
  if (!url || bridgeSecretProblem()) return { ok: false, reason: "LIVE_SITE_URL or BRIDGE_SECRET is not set on this site" };
  try {
    const r = await sendSealed(url, "POST", "/api/v1/live-refresh", {}, undefined, 75_000);
    return r.status === 200 ? { ok: true } : { ok: false, reason: `the live site answered ${r.status}` };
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

const g = globalThis as unknown as {
  __pwmLastSnapshot?: LiveSnapshot;
  /** the replica could not be read: this site may be showing older words and prices (see keepUpWithReplica) */
  __pwmBehind?: boolean;
};

/** How long a build waits for a sleeping replica. Next.js must allow it: see staticPageGenerationTimeout in next.config.ts. */
const BUILD_WAIT_MS = 150_000;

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
 * null only when there has never been a good copy (the built-in wording and prices are used then). A build without any
 * copy stops instead: the live shop keeps its old version rather than going up with the sample prices.
 */
export async function fetchLiveSnapshot(): Promise<LiveSnapshot | null> {
  const src = liveSource();
  if (!src) return null;
  // while building, give a sleeping replica time to wake; at run time this happens in the background anyway
  const building = process.env.NEXT_PHASE === "phase-production-build";
  try {
    const { status, body } = await sendSealed(src, "POST", "/api/v1/live-snapshot", {}, undefined, building ? BUILD_WAIT_MS : 20_000);
    if (status !== 200) throw new Error(`status ${status}`);
    if (!looksLikeSnapshot(body)) throw new Error("unexpected answer");
    const first = !g.__pwmLastSnapshot;
    g.__pwmLastSnapshot = body;
    // keep a copy on disk: written while building, and refreshed by the first good answer after each start
    if (building || first) await writeFile(SAVED_COPY, JSON.stringify(body)).catch(() => {});
    return body;
  } catch (err) {
    g.__pwmLastSnapshot ??= (await savedCopy()) ?? undefined;
    g.__pwmBehind = true;
    log("warn", "live snapshot: replica unreachable, keeping the last copy", { err: String(err), hasCopy: Boolean(g.__pwmLastSnapshot) });
    if (building && !g.__pwmLastSnapshot) throw new Error("live snapshot: the replica did not answer, so this build has no prices or words to show. Open the replica, then deploy again", { cause: err });
    return g.__pwmLastSnapshot ?? null;
  }
}

/**
 * Runs from the moment the live site starts, for as long as it is up. A server that slept or restarted (Render's free plan) begins with the pages
 * saved at its last deploy, so words and prices published since then would be missing. This fetches the replica's
 * snapshot (waiting for the replica to wake too), then sends this server the same sealed "refresh" the replica sends
 * after a publish. Visitors get the saved pages meanwhile; nobody waits.
 * It keeps trying until the replica answers, however long that takes, and starts again whenever a later refresh fails:
 * orders are charged at the replica's prices, so this site must not stay on old ones.
 */
export async function keepUpWithReplica() {
  const src = liveSource();
  const self = `http://127.0.0.1:${process.env.PORT || 3000}`;
  if (!src) return;
  g.__pwmBehind = true;
  for (let attempt = 1; ; await new Promise(done => setTimeout(done, attempt === 2 ? 2_000 : attempt > 7 ? 60_000 : 20_000).unref())) {
    if (!g.__pwmBehind) continue;
    g.__pwmBehind = false;
    try {
      const { status, body } = await sendSealed(src, "POST", "/api/v1/live-snapshot", {}, undefined, 90_000);
      if (status !== 200 || !looksLikeSnapshot(body)) throw new Error(`unexpected answer (status ${status})`);
      g.__pwmLastSnapshot = body;
      await writeFile(SAVED_COPY, JSON.stringify(body)).catch(() => {});
      const r = await sendSealed(self, "POST", "/api/v1/live-refresh", {}, undefined, 20_000);
      if (r.status !== 200) throw new Error(`refresh answered ${r.status}`);
      log("info", "live site: showing the latest published version", { publishedAt: body.publishedAt });
      attempt = 1;
    } catch (err) {
      g.__pwmBehind = true;
      log("warn", "live site: could not fetch the latest published version yet", { attempt, err: String(err) });
      attempt++;
    }
  }
}
