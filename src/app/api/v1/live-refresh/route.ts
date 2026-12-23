import { revalidateTag } from "next/cache";
import { connection } from "next/server";
import { openSealed } from "@/server/bridge";
import { notFound } from "@/server/errors";
import { isLiveMirror } from "@/server/live";
import { TAGS } from "@/server/site";
import { route } from "@/server/http";

const PATH = "/api/v1/live-refresh";

/**
 * POST /api/v1/live-refresh — on the live site: the replica's "Send to live website" calls this, sealed with
 * BRIDGE_SECRET and good for one use (see src/server/bridge.ts), so the next visit loads the new words, logo and
 * prices. Anything else gets 404, the same as an address that doesn't exist.
 */
export const POST = route(async req => {
  await connection();
  const msg = isLiveMirror() ? await openSealed(req, PATH, 4_096) : null;
  if (!msg) throw notFound();
  // expire: 0 = the next visit waits for the fresh copy instead of seeing the old one once more
  revalidateTag(TAGS.content, { expire: 0 });
  revalidateTag(TAGS.pricing, { expire: 0 });
  return msg.reply(200, { ok: true });
});
