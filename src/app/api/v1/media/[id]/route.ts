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
 * GET /api/v1/media/:id — images uploaded in the admin panel (stored in Postgres).
 * A new upload always gets a new id, so a file can be cached by browsers for a year.
 */
export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound();
  if (isLiveMirror()) {
    // the live site has no database: pass the replica's file through (an id never changes, so browsers keep it a year).
    // Made-up ids mustn't turn into a stream of calls to v1: ids v1 didn't know are remembered for 10 minutes, and
    // each visitor may ask v1 for at most 120 pictures a minute (the shop shows a handful).
    if (missing.has(id) && Date.now() - missing.get(id)! < 10 * 60_000) throw notFound("No such image.");
    if (!allowFetch(clientIpFrom(req.headers))) throw tooMany();
    const r = await fetch(`${liveSource()}/api/v1/media/${id}`, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (r?.status === 404) {
      if (missing.size > 10_000) missing.clear();
      missing.set(id, Date.now());
    }
    if (!r?.ok || !r.body) throw notFound("No such image.");
    const keep = ["content-type", "content-length", "cache-control", "etag", "x-content-type-options", "content-security-policy"];
    return new Response(r.body, { headers: Object.fromEntries(keep.flatMap(h => { const v = r.headers.get(h); return v ? [[h, v]] : []; })) });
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
