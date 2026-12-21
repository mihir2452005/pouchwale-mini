import { connection } from "next/server";
import { sql } from "drizzle-orm";
import { getDb, hasDatabase } from "@/server/db";
import { json, route } from "@/server/http";
import { codeVersion, isLiveMirror } from "@/server/live";

/**
 * GET /api/v1/health — for Render's health check and uptime monitors. `code` is the git commit this server was built from;
 * `features` lets the replica check the live website can show what it sends (colours and moved parts need "visual").
 */
const features = ["visual"];
export const GET = route(async () => {
  await connection();
  const code = codeVersion();
  if (isLiveMirror()) return json({ ok: true, mode: "live site", database: "none (content from the replica)", code, features });
  if (!hasDatabase()) return json({ ok: false, database: "not configured" }, { status: 503 });
  try {
    await getDb().execute(sql`select 1`);
    return json({ ok: true, database: "up", version: "v1", code, features });
  } catch {
    return json({ ok: false, database: "down" }, { status: 503 });
  }
});
