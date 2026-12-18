import { connection } from "next/server";
import { hasDatabase } from "@/server/db";
import { EMPTY_SNAPSHOT, readLiveSnapshot } from "@/server/live";
import { json, route } from "@/server/http";

/**
 * GET /api/v1/live-snapshot — on the replica: the words, logo and prices last sent with "Publish to live site".
 * The live site reads this. Public on purpose: it is exactly what the public live site shows anyway.
 */
export const GET = route(async () => {
  await connection();
  const snap = hasDatabase() ? await readLiveSnapshot() : EMPTY_SNAPSHOT;
  return json(snap, { headers: { "cache-control": "no-store" } });
});
