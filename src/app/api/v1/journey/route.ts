import { connection } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { SHOWN_STEPS } from "@/lib/journey";
import { readBodyLimited, route } from "@/server/http";
import { clientIpFrom } from "@/server/client-ip";
import { deviceOf, isVisitorId, VISITOR_COOKIE } from "@/server/store";
import { LookSchema } from "@/server/journey";
import { PRESSES } from "@/lib/slide-map";
import { countsVisitorsHere, countVisit, isBot } from "@/server/visits";

/**
 * POST /api/v1/journey — the steps of the shop just used in a real browser, with the time each was used, the
 * buttons pressed, and what happened on the screens of the pouch designer (see components/layout/JourneyTime.tsx). The visitor is the random number /api/v1/visit gave this browser; 409 while it has
 * none yet, so the browser tells it again. Kept only when Admin → Customers has it switched on.
 */
const Body = z.object({ steps: z.array(z.object({ step: z.enum(SHOWN_STEPS), ms: z.number().int().min(0).max(120_000) })).max(20), design: z.array(LookSchema).max(4).default([]),
  // which buttons were pressed, each that many milliseconds ago
  presses: z.array(z.object({ press: z.enum(PRESSES), ago: z.number().int().min(0).max(864e5) })).max(30).default([]) });
const PER_IP = 900, WINDOW_MS = 10 * 60_000; // a report at least every 20 seconds, for an office behind one connection

const g = globalThis as unknown as { __pwmJourneyIps?: { since: number; seen: Map<string, number> } };
function tooMany(ip: string) {
  let b = g.__pwmJourneyIps;
  if (!b || Date.now() - b.since > WINDOW_MS) b = g.__pwmJourneyIps = { since: Date.now(), seen: new Map() };
  const n = (b.seen.get(ip) ?? 0) + 1;
  b.seen.set(ip, n);
  return n > PER_IP;
}

export const POST = route(async req => {
  await connection();
  const done = (status = 204) => new Response(null, { status, headers: { "cache-control": "no-store" } });
  const ua = req.headers.get("user-agent");
  // only this shop's own pages report
  if (req.headers.get("sec-fetch-site") !== "same-origin" && new URL(req.headers.get("origin") ?? "http://none").host !== req.headers.get("host")) return done();
  if (!countsVisitorsHere() || isBot(ua) || tooMany(clientIpFrom(req.headers))) return done();
  let body: z.infer<typeof Body>;
  try { body = Body.parse(JSON.parse((await readBodyLimited(req, 8_000)).toString("utf8"))); } catch { return done(); }
  const visitorId = (await cookies()).get(VISITOR_COOKIE)?.value;
  if (!isVisitorId(visitorId)) return done(409);
  // the steps follow each other: each ended when the next began
  let at = Date.now() - body.steps.reduce((a, s) => a + s.ms, 0);
  for (const { step, ms } of body.steps) {
    at += ms;
    await countVisit({ type: "step", visitorId, step, ms, device: deviceOf(ua ?? ""), at });
  }
  const heard = Date.now();
  for (const { press, ago } of body.presses) await countVisit({ type: "press", visitorId, press, device: deviceOf(ua ?? ""), at: heard - ago });
  for (const look of body.design) await countVisit({ type: "look", visitorId, device: deviceOf(ua ?? ""), at: Date.now(), ...look });
  return done();
});
