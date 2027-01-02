import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { isPolicyPath } from "@/lib/nav";
import { bridged, bridgeUrl, sendSealed } from "./bridge";
import { getDb, hasDatabase } from "./db";
import { MAIN_STEPS, SIDE_STEPS } from "@/lib/journey";
import { FUNNEL_EVENTS, type FunnelEvent } from "./db/schema";
import { log } from "./errors";
import { LookSchema, saveLooks, savePresses, saveSteps, type LookBeat, type PressBeat, type StepBeat } from "./journey";
import { PRESSES } from "@/lib/slide-map";

/**
 * Visits, funnel steps and the customer journey (type "step", see src/server/journey.ts) for the dashboard. The shop's
 * visitors are on the live website, which has no database: it keeps what it counted in memory for a moment and sends it to v1 in small sealed batches. When v1 is asleep or
 * restarting the batch waits and is sent again, with the time each visit really happened.
 */
export type Visit = { type: FunnelEvent; visitorId: string; path: string; referrer: string | null; device: string | null; at: number };

export type Counted = Visit | ({ type: "step" } & StepBeat) | ({ type: "look" } & LookBeat) | ({ type: "press" } & PressBeat);

export const VISITS_PATH = "/api/v1/visits";
const MAX_WAITING = 5_000, BATCH = 200;

const VisitSchema = z.object({
  type: z.enum(FUNNEL_EVENTS), visitorId: z.string().regex(/^[\w-]{8,64}$/), path: z.string().max(200),
  referrer: z.string().max(200).nullable(), device: z.enum(["mobile", "tablet", "desktop"]).nullable(), at: z.number().int().positive(),
});
const StepSchema = z.object({
  type: z.literal("step"), visitorId: z.string().regex(/^[\w-]{8,64}$/), step: z.enum([...MAIN_STEPS, ...SIDE_STEPS]), ms: z.number().int().min(0).max(120_000),
  device: z.enum(["mobile", "tablet", "desktop"]).nullable(), at: z.number().int().positive(),
});
const LookVisit = LookSchema.extend({ type: z.literal("look"), visitorId: StepSchema.shape.visitorId, device: StepSchema.shape.device, at: StepSchema.shape.at });
const PressVisit = z.object({ type: z.literal("press"), press: z.enum(PRESSES), visitorId: StepSchema.shape.visitorId, device: StepSchema.shape.device, at: StepSchema.shape.at });
export const VisitsSchema = z.object({ visits: z.array(z.union([VisitSchema, StepSchema, LookVisit, PressVisit])).max(BATCH) });

/** Pages real visitors open; anything else a script makes up is not listed on the dashboard. */
export const isShopPath = (p: string) => p === "/" || p === "/account" || isPolicyPath(p);

/** Programs, not people: search engines, link previews, uptime checks and test browsers. (Cubot is a phone brand.) */
export const isBot = (ua: string | null) =>
  !ua || /(?<!cu)bot\b|crawl|spider|slurp|headless|lighthouse|pagespeed|prerender|preview|facebookexternalhit|whatsapp\/|monitor|uptime|curl|wget|python|axios|node-fetch|go-http|java\/|okhttp/i.test(ua);

/**
 * Whether people using the shop on this server are the shop's visitors. On v1 behind a live website only the team opens
 * the shop, so its visits would spoil the figures.
 */
export const countsVisitorsHere = () => bridged() || (hasDatabase() && (!process.env.LIVE_SITE_URL?.trim() || process.env.V1_PUBLIC_SHOP === "true"));

/**
 * Saves visits. A page view sent twice (the answer to a batch got lost) is saved once; a step such as "changed the
 * design" counts once per visitor in 30 minutes, so repeated price checks don't flood the table.
 */
export async function saveVisits(all: Counted[]) {
  const db = getDb(), now = Date.now();
  await saveSteps(all.filter(v => v.type === "step"));
  await saveLooks(all.filter(v => v.type === "look").map(({ type: _, ...v }) => v));
  await savePresses(all.filter(v => v.type === "press"));
  for (const v of all) {
    if (v.type === "step" || v.type === "look" || v.type === "press") continue;
    // never in the future, never older than a day
    const at = new Date(Math.max(now - 864e5, Math.min(now, v.at))).toISOString();
    const since = v.type === "page_view" || v.type === "order_placed" ? sql`${at}::timestamptz` : sql`${at}::timestamptz - interval '30 minutes'`;
    await db.execute(sql`
      insert into events (type, visitor_id, path, referrer, device, from_shop, created_at)
      select ${v.type}, ${v.visitorId}, ${v.path}, ${v.referrer}, ${v.device}, true, ${at}::timestamptz
      where not exists (select 1 from events where from_shop and visitor_id = ${v.visitorId} and type = ${v.type} and created_at between ${since} and ${at}::timestamptz)`);
  }
}

const g = globalThis as unknown as { __pwmVisits?: { waiting: Counted[]; sending: boolean; timer?: NodeJS.Timeout } };
const box = () => (g.__pwmVisits ??= { waiting: [], sending: false });

/** Counts one visit or step: saved here where the database is, otherwise on its way to v1 within a few seconds. */
export async function countVisit(v: Counted) {
  if (hasDatabase()) return saveVisits([v]);
  if (!bridged()) return;
  const b = box();
  if (b.waiting.length >= MAX_WAITING) b.waiting.shift();
  b.waiting.push(v);
  later(1_500);
}

function later(ms: number) {
  const b = box();
  if (b.timer || b.sending) return;
  b.timer = setTimeout(() => { b.timer = undefined; void sendWaiting(); }, ms);
}

async function sendWaiting() {
  const b = box();
  if (b.sending || !b.waiting.length) return;
  b.sending = true;
  const batch = b.waiting.slice(0, BATCH);
  let ok = false;
  try {
    const r = await sendSealed(bridgeUrl(), "POST", VISITS_PATH, { visits: batch }, undefined, 75_000);
    if (r.status !== 200) throw new Error(`v1 answered ${r.status}`);
    ok = true;
    const sent = new Set(batch);
    b.waiting = b.waiting.filter(v => !sent.has(v));
  } catch (err) {
    log("warn", "visits not saved yet, trying again", { waiting: b.waiting.length, err: String(err) });
  } finally {
    b.sending = false;
    if (b.waiting.length) later(ok ? 200 : 20_000);
  }
}

/** The live website is being replaced by a new version: hand over what is still waiting. */
export function sendVisitsOnExit() {
  process.once("SIGTERM", () => { const b = box(); clearTimeout(b.timer); b.timer = undefined; void sendWaiting(); });
}
