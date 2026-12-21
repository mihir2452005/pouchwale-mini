import { eq } from "drizzle-orm";
import { getDb, schema } from "@/server/db";
import { notFound, tooMany } from "@/server/errors";
import { clientIpFrom } from "@/server/client-ip";
import { route } from "@/server/http";
import { isLiveMirror, liveSource } from "@/server/live";

/** On the live site (one server, no database): ids v1 answered "not found" to, and calls to v1 per visitor. */
const missing = new Map<string, number>();
const calls = new Map<string, { at: number; n: number }>();
function allowFetch(ip: string) {
  const now = Date.now(), c = calls.get(ip);
  if (!c || now - c.at > 60_000) {
    if (calls.size > 20_000) calls.clear();
    calls.set(ip, { at: now, n: 1 });
    return true;
  }
  return ++c.n <= 120;
}

/**
 * On the live site: pictures already fetched from v1, kept in memory (an id never changes, so a copy never goes
 * stale). The logo and shop pictures then keep working while v1 sleeps or wakes. At most 30 MB in all; the
 * picture used longest ago goes first.
 */
type Kept = { body: Buffer; headers: Record<string, string> };
const kept = new Map<string, Kept>();
let keptBytes = 0;
const KEPT_MAX = 30 * 1024 * 1024, ONE_MAX = 5 * 1024 * 1024;
function keep(id: string, item: Kept) {
  if (item.body.length > ONE_MAX || kept.has(id)) return;
  for (const [old, o] of kept) {
    if (keptBytes + item.body.length <= KEPT_MAX) break;
    kept.delete(old);
    keptBytes -= o.body.length;
  }
  kept.set(id, item);
  keptBytes += item.body.length;
}
function recall(id: string) {
  const item = kept.get(id);
  // the Map keeps insertion order: moving a used picture to the end makes the first one the least recently used
  if (item) { kept.delete(id); kept.set(id, item); }
  return item;
}

const PASS_HEADERS = ["content-type", "cache-control", "etag", "x-content-type-options", "content-security-policy"];
/** One fetch per id at a time: visitors asking for the same picture while v1 wakes share it. */
const fetching = new Map<string, Promise<Kept | 404 | 503>>();
async function fetchFromV1(id: string): Promise<Kept | 404 | 503> {
  try {
    // v1 on Render's free plan takes up to about a minute to wake
    const r = await fetch(`${liveSource()}/api/v1/media/${id}`, { signal: AbortSignal.timeout(60_000) });
    if (r.status !== 200) {
      await r.body?.cancel().catch(() => {});
      return r.status === 404 ? 404 : 503;
    }
    const body = Buffer.from(await r.arrayBuffer());
    const headers = Object.fromEntries(PASS_HEADERS.flatMap(h => { const v = r.headers.get(h); return v ? [[h, v]] : []; }));
    return { body, headers };
  } catch {
    // not reached in time, or cut off: v1 is asleep or restarting, not "no such image"
    return 503;
  }
}

function send(item: Kept, req: Request) {
  if (item.headers.etag && req.headers.get("if-none-match") === item.headers.etag) {
    const { etag, "cache-control": cc } = item.headers;
    return new Response(null, { status: 304, headers: cc ? { etag, "cache-control": cc } : { etag } });
  }
  return new Response(new Uint8Array(item.body), { headers: { ...item.headers, "content-length": String(item.body.length) } });
}

/**
 * GET /api/v1/media/:id — images uploaded in the admin panel (stored in Postgres).
 * A new upload always gets a new id, so a file can be cached by browsers for a year.
 */
export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound();
  if (isLiveMirror()) {
    // the live site has no database: pass the replica's file through (an id never changes, so browsers keep it a year).
    // Made-up ids mustn't turn into a stream of calls to v1: ids v1 didn't know are remembered for 10 minutes, and
    // each visitor may ask v1 for at most 120 pictures a minute (the shop shows a handful). Pictures already fetched
    // are served from memory without asking v1.
    const known = recall(id);
    if (known) return send(known, req);
    if (missing.has(id) && Date.now() - missing.get(id)! < 10 * 60_000) throw notFound("No such image.");
    if (!allowFetch(clientIpFrom(req.headers))) throw tooMany();
    let pending = fetching.get(id);
    if (!pending) {
      pending = fetchFromV1(id).finally(() => fetching.delete(id));
      fetching.set(id, pending);
    }
    const got = await pending;
    if (got === 404) {
      if (missing.size > 10_000) missing.clear();
      missing.set(id, Date.now());
      throw notFound("No such image.");
    }
    if (got === 503) {
      // v1 is waking or down: a 503 that nobody caches, so the browser asks again on the next page
      return Response.json(
        { error: { code: "unavailable", message: "The image isn't available right now. Try again in a moment." } },
        { status: 503, headers: { "cache-control": "no-store", "retry-after": "10" } },
      );
    }
    keep(id, got);
    return send(got, req);
  }
  const [file] = await getDb().select().from(schema.media).where(eq(schema.media.id, id)).limit(1);
  if (!file) throw notFound("No such image.");
  if (req.headers.get("if-none-match") === `"${file.sha256}"`) return new Response(null, { status: 304 });
  return new Response(new Uint8Array(file.data), {
    headers: {
      "content-type": file.mime,
      "content-length": String(file.size),
      "cache-control": "public, max-age=31536000, immutable",
      etag: `"${file.sha256}"`,
      "x-content-type-options": "nosniff",
      // an uploaded SVG must never run scripts
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
});
