import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { inr } from "@/lib/catalog";
import { DEFAULT_JOURNEY, MAIN_STEPS, NOW_MIN, currentJourney, seenState, track, visitsOf, type MainStep } from "@/lib/journey";
import { artworkStates } from "./artwork";
import { getDb, schema } from "./db";
import { journeySettings } from "./journey";

/** The customer journey as Admin shows it: in the customers list, on a customer's page and on the dashboard. */
const j = schema.journeySteps;
const main = sql.raw(`array['${MAIN_STEPS.join("','")}']`);
const bought = sql`orders.status <> 'cancelled' and orders.payment_status not in ('pending', 'failed')`;
const lastOrder = sql`(select max(coalesce(orders.paid_at, orders.placed_at)) from orders where orders.customer_id = customers.id and ${bought})`;
const reached = sql`(select max(array_position(${main}, g.step)) from journey_steps g where g.mobile = customers.mobile and g.step <> 'order' and g.first_at > coalesce(${lastOrder}, '-infinity'))`;
const onSite = sql`(select max(g.last_at) from journey_steps g where g.mobile = customers.mobile)`;
const lastSeen = sql`greatest(customers.last_activity_at, ${onSite}, (select max(x.last_seen_at) from customer_sessions x where x.mobile = customers.mobile))`;

/** For the customers list; the same rule as currentJourney() in src/lib/journey.ts. */
export const journeyStats = {
  at: sql<MainStep | null>`case when ${reached} >= 3 then (${main})[${reached}] when ${lastOrder} is not null then 'order' else (${main})[${reached}] end`,
  siteMs: sql<number>`(select coalesce(sum(g.ms), 0)::float8 from journey_steps g where g.mobile = customers.mobile)`,
  onSite: sql<string | null>`${onSite}`,
  lastSeen: sql<string>`${lastSeen}`,
};
export const atStep = (step: string) => sql`${journeyStats.at} = ${step}`;
/** The days are read from the settings themselves, so the list and its Excel file always agree. */
export function seenIs(seen: string) {
  const now = sql`coalesce(${onSite} > now() - make_interval(mins => ${NOW_MIN}), false)`, old = sql`${lastSeen} < now() - make_interval(days => coalesce((select (value ->> 'days')::int from settings where key = 'journey'), ${DEFAULT_JOURNEY.days}))`;
  return seen === "now" ? now : seen === "inactive" ? sql`(not ${now} and ${old})` : sql`(not ${now} and not ${old})`;
}

type Order = typeof schema.orders.$inferSelect;
const HISTORY = 2_000;

/** One customer: the journey now, every visit, and who is waiting for whom on the latest orders. */
export async function journeyOf(mobile: string, orders: Order[], lastActivityAt: Date) {
  const now = new Date();
  const [settings, rows, after] = await Promise.all([
    journeySettings(), getDb().select().from(j).where(eq(j.mobile, mobile)).orderBy(desc(j.firstAt)).limit(HISTORY), afterOrder(orders.filter(o => o.status !== "cancelled").slice(0, 5)),
  ]);
  const paid = orders.filter(o => o.status !== "cancelled" && o.paymentStatus !== "pending" && o.paymentStatus !== "failed").map(o => o.paidAt ?? o.placedAt);
  const current = currentJourney(rows, paid), site = rows.length ? new Date(Math.max(...rows.map(r => r.lastAt.getTime()))) : null;
  const last = new Date(Math.max(lastActivityAt.getTime(), site?.getTime() ?? 0));
  return { settings, at: current.at, steps: track(current.rows, current.at), visits: visitsOf(rows), ms: rows.reduce((a, r) => a + r.ms, 0), last, seen: seenState(site, last, now, settings.days), after };
}
export type Journey = Awaited<ReturnType<typeof journeyOf>>;

/** After the order: each status with its date, and what it waits for. */
async function afterOrder(orders: Order[]) {
  if (!orders.length) return [];
  const e = schema.orderEvents, p = schema.paymentRequests, ids = orders.map(o => o.id), db = getDb();
  const [events, asks, art] = await Promise.all([
    db.select({ orderId: e.orderId, status: e.status, at: sql<string>`min(${e.createdAt})` }).from(e).where(inArray(e.orderId, ids)).groupBy(e.orderId, e.status),
    db.select({ orderId: p.orderId, amount: p.amount }).from(p).where(and(inArray(p.orderId, ids), eq(p.status, "open"))),
    artworkStates(orders),
  ]);
  return orders.map(o => {
    const ask = asks.find(a => a.orderId === o.id), designs = art.get(o.id)?.designs ?? [];
    const [who, what] = o.status === "delivered" ? ["nobody", "Delivered"] as const
      : o.paymentStatus === "pending" || o.paymentStatus === "failed" ? ["customer", "The customer has not finished paying"] as const
      : ask ? ["customer", `The customer has to pay ${inr(ask.amount)} extra`] as const
      : o.status === "dispatched" ? ["courier", "On the way with the courier"] as const
      : o.status !== "placed" && o.status !== "artwork_pending" ? ["us", "We are making the order"] as const
      : o.artworkFeedback ? ["customer", "The customer has to send a new artwork file"] as const
      : designs.some(d => d.step === "upload") ? ["customer", "The customer has to send the artwork"] as const
      : designs.some(d => d.step === "approve") ? ["customer", "The customer has to approve the print design"] as const
      : ["us", "We are checking the artwork or making the print design"] as const;
    return { code: o.code, who, what, events: events.filter(x => x.orderId === o.id).map(x => ({ status: x.status, at: new Date(x.at) })).sort((a, b) => a.at.getTime() - b.at.getTime()) };
  });
}

/** Dashboard: the furthest step of each visitor in this period, and the average time on the site. */
export async function getStops(from: Date, to: Date) {
  const { rows } = await getDb().execute<{ n: number; visitors: number; ms: number }>(sql`
    select n, count(*)::int as visitors, sum(ms)::float8 as ms from (
      select visitor_id, coalesce(max(array_position(${main}, step)), 1) as n, sum(ms) as ms from journey_steps where first_at between ${from} and ${to} group by visitor_id) v group by n`);
  const visitors = rows.reduce((a, r) => a + r.visitors, 0);
  return { visitors, averageMs: visitors ? rows.reduce((a, r) => a + r.ms, 0) / visitors : 0, steps: MAIN_STEPS.map((step, i) => ({ step, visitors: rows.find(r => r.n === i + 1)?.visitors ?? 0 })) };
}
