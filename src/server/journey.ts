import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { DEFAULT_JOURNEY, VISIT_GAP_MIN, type JourneySettings, type Step } from "@/lib/journey";
import type { Admin } from "./auth";
import { audit } from "./audit";
import { getDb, schema } from "./db";
import type { Tx } from "./store";

/**
 * The customer journey (src/lib/journey.ts): saved here from what the shop reports, and read by Admin → Customers
 * (src/server/journey-admin.ts). Nothing is written while it is switched off in Admin → Customers.
 */
export type StepBeat = { visitorId: string; step: Step; ms: number; device: string | null; at: number };

const j = schema.journeySteps, l = schema.visitorLinks, s = schema.settings;
const KEY = "journey";
/** a report may say a little more than the clock: it travelled a different time than the one before it */
const SLACK_MS = 2_000;

export async function journeySettings(): Promise<JourneySettings> {
  const [row] = await getDb().select({ value: s.value }).from(s).where(eq(s.key, KEY)).limit(1);
  return { ...DEFAULT_JOURNEY, ...(row?.value as Partial<JourneySettings> | undefined) };
}
export const JourneyInput = z.object({ on: z.boolean(), days: z.number("Enter a whole number.").int("Enter a whole number.").min(1, "At least 1 day.").max(365, "At most 365 days.") });
export async function saveJourneySettings(admin: Admin, input: unknown) {
  const value = JourneyInput.parse(input), before = await journeySettings();
  await getDb().transaction(async tx => {
    await tx.insert(s).values({ key: KEY, value, updatedBy: admin.id })
      .onConflictDoUpdate({ target: s.key, set: { value, updatedBy: admin.id, updatedAt: new Date() } });
    await audit(admin, "journey.settings", undefined, before, value);
  });
}

/** One visitor's reports are saved one after the other. */
const inTurn = <T>(visitorId: string, fn: (tx: Tx) => Promise<T>) => getDb().transaction(async tx => {
  await tx.execute(sql`select pg_advisory_xact_lock(727004, hashtext(${visitorId}))`);
  return fn(tx);
});

/**
 * Adds what the shop reported. Seconds never pass the clock: a report sent twice (the answer got lost) adds nothing,
 * and two tabs side by side don't count double.
 */
export async function saveSteps(beats: StepBeat[]) {
  if (!beats.length || !(await journeySettings()).on) return;
  for (const b of beats) {
    const now = Date.now(), at = Math.max(now - 864e5, Math.min(now, b.at));
    await inTurn(b.visitorId, async tx => {
      const [last] = await tx.select({ visitAt: j.visitAt, lastAt: sql<string>`max(${j.lastAt})`, to: sql<string | null>`max(${j.countedTo})`, mobile: sql<string | null>`max(${j.mobile})` })
        .from(j).where(eq(j.visitorId, b.visitorId)).groupBy(j.visitAt).orderBy(desc(j.visitAt)).limit(1);
      const [link] = await tx.select({ mobile: l.mobile }).from(l).where(eq(l.visitorId, b.visitorId)).limit(1);
      // somebody else on the same browser starts a visit of their own
      const same = last && (!last.mobile || last.mobile === link?.mobile) && at - new Date(last.lastAt).getTime() < VISIT_GAP_MIN * 60_000;
      const to = last?.to ? new Date(last.to).getTime() : null;
      const ms = to === null ? b.ms : at <= to ? 0 : Math.min(b.ms, at - to + SLACK_MS);
      const visitAt = same ? last.visitAt : new Date(at - ms), when = new Date(at);
      await tx.insert(j).values({
        visitorId: b.visitorId, visitAt, step: b.step, mobile: link?.mobile ?? null, device: b.device, ms,
        firstAt: new Date(at - ms), lastAt: when, countedTo: b.ms > 0 ? when : null,
      }).onConflictDoUpdate({
        target: [j.visitorId, j.visitAt, j.step],
        set: { ms: sql`${j.ms} + ${ms}`, lastAt: sql`greatest(${j.lastAt}, excluded.last_at)`, countedTo: sql`greatest(${j.countedTo}, excluded.counted_to)`, mobile: sql`coalesce(${j.mobile}, excluded.mobile)` },
      });
    });
  }
}

/** This browser belongs to this mobile now; the steps taken before it was known go to the customer too. */
export const linkVisitorTo = (visitorId: string, mobile: string) => inTurn(visitorId, async tx => {
  await tx.insert(l).values({ visitorId, mobile }).onConflictDoUpdate({ target: l.visitorId, set: { mobile, linkedAt: sql`now()` } });
  await tx.update(j).set({ mobile }).where(and(eq(j.visitorId, visitorId), isNull(j.mobile)));
});
/** After a log out the next person on this browser is a stranger again. */
export const unlinkVisitor = (visitorId: string) => getDb().delete(l).where(eq(l.visitorId, visitorId));
