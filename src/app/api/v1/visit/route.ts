import { connection } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { readBodyLimited, route } from "@/server/http";
import { clientIpFrom } from "@/server/client-ip";
import { deviceOf, isVisitorId, VISITOR_COOKIE } from "@/server/store";
import { countsVisitorsHere, countVisit, isBot, isShopPath } from "@/server/visits";

/**
 * POST /api/v1/visit — a shop page opened in a real browser (see components/layout/CountVisit.tsx). Each browser gets a
 * random number in a first-party cookie: never a name, mobile number or IP address. Always answers 204, counted or not.
 */
const Body = z.object({ path: z.string().max(200), referrer: z.string().max(200).nullish() });
const PER_IP = 120, WINDOW_MS = 10 * 60_000; // an office behind one connection is fine, a script is not

const g = globalThis as unknown as { __pwmVisitIps?: { since: number; seen: Map<string, number> } };
function tooMany(ip: string) {
  let b = g.__pwmVisitIps;
  if (!b || Date.now() - b.since > WINDOW_MS) b = g.__pwmVisitIps = { since: Date.now(), seen: new Map() };
  const n = (b.seen.get(ip) ?? 0) + 1;
  b.seen.set(ip, n);
  return n > PER_IP;
}

export const POST = route(async req => {
  await connection();
  const done = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  const ua = req.headers.get("user-agent");
  // only this shop's own pages report visits
  if (req.headers.get("sec-fetch-site") !== "same-origin" && new URL(req.headers.get("origin") ?? "http://none").host !== req.headers.get("host")) return done();
  if (!countsVisitorsHere() || isBot(ua) || tooMany(clientIpFrom(req.headers))) return done();
  let body: z.infer<typeof Body>;
  try { body = Body.parse(JSON.parse((await readBodyLimited(req, 1_000)).toString("utf8"))); } catch { return done(); }
  if (!isShopPath(body.path)) return done();

  const jar = await cookies();
  const known = jar.get(VISITOR_COOKIE)?.value;
  const visitorId = isVisitorId(known) ? known : crypto.randomUUID();
  // set again on every visit, so a regular visitor stays the same visitor
  jar.set(VISITOR_COOKIE, visitorId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  const referrer = body.referrer && /^[a-z0-9.-]+(:\d+)?$/i.test(body.referrer) && body.referrer !== req.headers.get("host") ? body.referrer.toLowerCase() : null;
  await countVisit({ type: "page_view", visitorId, path: body.path, referrer, device: deviceOf(ua ?? ""), at: Date.now() });
  return done();
});
