import { connection } from "next/server";
import { log } from "@/server/errors";
import { json, readUpTo, route } from "@/server/http";

const PER_HOUR = 60;
const g = globalThis as unknown as { __pwmCrashes?: { hour: number; n: number } };

/**
 * POST /api/v1/crash - a page that broke in a visitor's browser says so (src/lib/report-crash.ts), so it shows in the server's
 * log. Only what broke and on which page; nothing about the visitor. At most 60 an hour are written down.
 */
export const POST = route(async req => {
  await connection();
  const raw = (await readUpTo(req, 8000, "Too large.")).toString("utf8");
  const hour = Math.floor(Date.now() / 3600000);
  if (g.__pwmCrashes?.hour !== hour) g.__pwmCrashes = { hour, n: 0 };
  if (g.__pwmCrashes.n++ < PER_HOUR) {
    let r: Record<string, unknown> = {};
    try { r = JSON.parse(raw) ?? {}; } catch { /* logged without details */ }
    const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);
    log("error", "a page broke in a browser", { page: s(r.page, 200), message: s(r.message, 300), stack: s(r.stack, 2000), digest: s(r.digest, 50), browser: req.headers.get("user-agent")?.slice(0, 200) });
  }
  return json({ ok: true });
});
