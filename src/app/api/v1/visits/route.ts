import { connection } from "next/server";
import { openSealed } from "@/server/bridge";
import { hasDatabase } from "@/server/db";
import { notFound } from "@/server/errors";
import { route } from "@/server/http";
import { saveVisits, VISITS_PATH, VisitsSchema } from "@/server/visits";

/**
 * POST /api/v1/visits — on v1: the visits the live website counted, sealed with BRIDGE_SECRET and good for one use (see
 * src/server/bridge.ts). Anything else gets 404, the same as an address that doesn't exist.
 */
export const POST = route(async req => {
  await connection();
  const msg = hasDatabase() ? await openSealed(req, VISITS_PATH, 200_000) : null;
  if (!msg) throw notFound();
  const parsed = VisitsSchema.safeParse(msg.meta);
  if (parsed.success) await saveVisits(parsed.data.visits);
  return msg.reply(parsed.success ? 200 : 400, { ok: parsed.success });
});
