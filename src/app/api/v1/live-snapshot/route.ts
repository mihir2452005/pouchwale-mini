import { connection } from "next/server";
import { openSealed } from "@/server/bridge";
import { hasDatabase } from "@/server/db";
import { notFound } from "@/server/errors";
import { EMPTY_SNAPSHOT, readLiveSnapshot } from "@/server/live";
import { json, route } from "@/server/http";

const PATH = "/api/v1/live-snapshot";
// who published stays in the admin panel: the live site doesn't need it
const snapshot = async () => ({ ...(await readLiveSnapshot()), publishedBy: null });

/**
 * POST /api/v1/live-snapshot — on the replica: the words, logo and prices last sent with "Send to live website", for
 * the live site only. Asked and answered sealed (see src/server/bridge.ts), so the live site shows nothing that was
 * changed on the way or came from another server. Anything else gets 404.
 */
export const POST = route(async req => {
  await connection();
  const msg = hasDatabase() ? await openSealed(req, PATH, 4_096) : null;
  if (!msg) throw notFound();
  return msg.reply(200, await snapshot());
});

/**
 * GET: the same, unsealed, only for a live site still running code from before the sealed version (while the two
 * sites are updated, or after a rollback). Public content anyway. Remove it once the live site runs the sealed code.
 */
export const GET = route(async () => {
  await connection();
  return json(hasDatabase() ? await snapshot() : EMPTY_SNAPSHOT);
});
