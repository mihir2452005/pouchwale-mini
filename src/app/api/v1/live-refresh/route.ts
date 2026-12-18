import { revalidateTag } from "next/cache";
import { connection } from "next/server";
import { isLiveMirror, refreshSecretOk } from "@/server/live";
import { TAGS } from "@/server/site";
import { json, route } from "@/server/http";

/**
 * POST /api/v1/live-refresh — on the live site: the replica's "Publish to live site" calls this (header
 * x-live-refresh = LIVE_REFRESH_SECRET) so the next visit loads the new words, logo and prices.
 */
export const POST = route(async req => {
  await connection();
  if (!isLiveMirror()) return json({ error: { code: "not_live_site", message: "This server is not set up as the live site." } }, { status: 404 });
  if (!refreshSecretOk(req.headers.get("x-live-refresh"))) return json({ error: { code: "forbidden", message: "Wrong refresh secret." } }, { status: 403 });
  // expire: 0 = the next visit waits for the fresh copy instead of seeing the old one once more
  revalidateTag(TAGS.content, { expire: 0 });
  revalidateTag(TAGS.pricing, { expire: 0 });
  return json({ ok: true });
});
