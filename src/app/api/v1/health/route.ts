import { connection } from "next/server";
import { sql } from "drizzle-orm";
import { getDb, hasDatabase } from "@/server/db";
import { json, route } from "@/server/http";
import { isLiveMirror } from "@/server/live";

/** GET /api/v1/health — for Render's health check and uptime monitors. */
export const GET = route(async () => {
  await connection();
  if (isLiveMirror()) return json({ ok: true, mode: "live site", database: "none (content from the replica)" });
  if (!hasDatabase()) return json({ ok: false, database: "not configured" }, { status: 503 });
  try {
    await getDb().execute(sql`select 1`);
    return json({ ok: true, database: "up", version: "v1" });
  } catch {
    return json({ ok: false, database: "down" }, { status: 503 });
  }
});
