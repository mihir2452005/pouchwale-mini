import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { inr } from "@/lib/catalog";
import { DEFAULT_JOURNEY, MAIN_STEPS, NOW_MIN, currentJourney, seenState, stopsOf, track, visitsOf, type Furthest, type MainStep } from "@/lib/journey";
import { designStops, type DesignData } from "@/lib/design-look";
import type { PressRow, SeenRow } from "@/lib/slide-map";
import { artworkStates } from "./artwork";
import { getDb, schema } from "./db";
import { journeySettings } from "./journey";

/** The customer journey as Admin shows it: in the customers list, on a customer's page and on the dashboard. */
const j = schema.journeySteps, looks = schema.designLooks;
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
const HISTORY = 2_000, DESIGNS = 6;

/** One customer: the journey now, every visit, and who is waiting for whom on the latest orders. */
export async function journeyOf(mobile: string, orders: Order[], lastActivityAt: Date) {
  const now = new Date();
  const [settings, rows, designs, after] = await Promise.all([
    journeySettings(), getDb().select().from(j).where(eq(j.mobile, mobile)).orderBy(desc(j.firstAt)).limit(HISTORY),
    getDb().select().from(looks).where(eq(looks.mobile, mobile)).orderBy(desc(looks.lastAt)).limit(DESIGNS), afterOrder(orders.filter(o => o.status !== "cancelled").slice(0, 5)),
  ]);
  const paid = orders.filter(o => o.status !== "cancelled" && o.paymentStatus !== "pending" && o.paymentStatus !== "failed").map(o => o.paidAt ?? o.placedAt);
  const current = currentJourney(rows, paid), site = rows.length ? new Date(Math.max(...rows.map(r => r.lastAt.getTime()))) : null;
  const last = new Date(Math.max(lastActivityAt.getTime(), site?.getTime() ?? 0));
  return { settings, looks: designs.map(d => ({ ...d, now: !d.added && now.getTime() - d.lastAt.getTime() < NOW_MIN * 60_000 })), at: current.at, steps: track(current.rows, current.at), visits: visitsOf(rows), ms: rows.reduce((a, r) => a + r.ms, 0), last, seen: seenState(site, last, now, settings.days), after };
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

/** One kind of device only; a tablet counts as a phone, because it is used the same way. */
export type Device = "phone" | "laptop" | null;
const onDevice = (d: Device) => (d === "phone" ? sql`device in ('mobile', 'tablet')` : d === "laptop" ? sql`device = 'desktop'` : sql`true`);

/** Everybody in this period once, by mobile number or else by browser, with the furthest step they reached. */
const people = (from: Date, to: Date, device: Device) => sql`(
  select coalesce(mobile, visitor_id) as who, max(mobile) as mobile, coalesce(max(array_position(${main}, step)), 1) as n, max(last_at) as last, sum(ms)::float8 as ms
  from journey_steps where first_at >= ${from} and first_at < ${to} and ${onDevice(device)} group by 1)`;
const hereNow = sql`(p.n < ${MAIN_STEPS.length} and p.last > now() - make_interval(mins => ${NOW_MIN}))`;
/** Gave their mobile number, had a pouch in the cart and did not order: worth a call. */
const toCall = sql`(p.mobile is not null and p.n between 3 and ${MAIN_STEPS.length - 1} and not ${hereNow})`;

const MAX_LOOKS = 20_000;

/** Admin → Where customers stop: the figures of one period. */
export async function getStops(from: Date, to: Date, device: Device) {
  const db = getDb();
  const [furthest, designs] = await Promise.all([
    db.execute<Furthest & { ms: number; call: number; named: number }>(sql`
      select p.n, count(*)::int as people, count(*) filter (where ${hereNow})::int as here, count(*) filter (where ${toCall})::int as call, count(*) filter (where p.mobile is not null and p.n < ${MAIN_STEPS.length} and not ${hereNow})::int as named, sum(p.ms)::float8 as ms from ${people(from, to, device)} p group by p.n`),
    db.execute<{ who: string; n: number; here: boolean; data: DesignData }>(sql`
      with d as materialized (select coalesce(mobile, visitor_id) as who, data, last_at from design_looks
        where first_at >= ${from} and first_at < ${to} and ${onDevice(device)} order by last_at desc limit ${MAX_LOOKS}),
      p as materialized (select * from ${people(from, to, device)} x)
      select p.who, p.n, ${hereNow} as here, d.data from d join p on p.who = d.who order by d.last_at desc`),
  ]);
  const atDesign = MAIN_STEPS.indexOf("design") + 1;
  const design = designs.rows.length ? designStops(designs.rows.map(r => ({ ...r.data, who: r.who, left: r.n === atDesign && !r.here, here: r.n === atDesign && r.here }))) : null;
  const stops = stopsOf(furthest.rows), sum = (k: "ms" | "call") => furthest.rows.reduce((a, r) => a + r[k], 0);
  return { ...stops, design, call: sum("call"), averageMs: stops.visitors ? sum("ms") / stops.visitors : 0, named: Object.fromEntries(furthest.rows.map(r => [MAIN_STEPS[r.n - 1], r.named])) as Record<string, number> };
}
export type Stops = Awaited<ReturnType<typeof getStops>>;

/** Saw the sample kit slide, gave a number, and neither asked for a kit nor ordered in this period. */
const kitOpen = (from: Date, to: Date, device: Device) => sql`(p.mobile is not null and p.n < ${MAIN_STEPS.length} and not ${hereNow}
  and exists (select 1 from journey_steps k where k.mobile = p.mobile and k.step = 'kit' and k.first_at >= ${from} and k.first_at < ${to} and ${device ? sql`k.${onDevice(device)}` : sql`true`})
  and not exists (select 1 from leads q where q.phone = p.mobile and q.created_at >= ${from} and q.created_at < ${to} and ${kitSent}))`;
/** A kit request that is paid, or that had nothing to pay. */
const kitSent = sql`q.kind = 'sampleKit' and (q.payment_status is null or q.payment_status not in ('pending', 'failed'))`;

/** The map of slides (src/lib/slide-map.ts): who saw each part of the shop, for how long, and which buttons they pressed. */
export async function getSlideMap(from: Date, to: Date, device: Device) {
  const db = getDb(), only = onDevice(device);
  const figures = sql`count(*)::int as people, count(*) filter (where t.last >= (select min(at) from presses))::int as since, coalesce(avg(t.ms), 0)::float8 as ms,
    array[count(*) filter (where t.ms < 10000), count(*) filter (where t.ms >= 10000 and t.ms < 60000), count(*) filter (where t.ms >= 60000 and t.ms < 180000), count(*) filter (where t.ms >= 180000)]::int[] as stay`;
  const [steps, screens, presses, kits, began] = await Promise.all([
    db.execute<SeenRow>(sql`
      select t.step as key, ${figures}, count(*) filter (where case t.step when 'site' then t.further when 'address' then t.ready when 'pay' then t.ordered end)::int as "on"
      from (select coalesce(mobile, visitor_id) as who, step, sum(ms) as ms, max(last_at) as last,
          bool_or(step not in ('site', 'policy', 'account')) over w as further, bool_or(step in ('confirm', 'pay', 'order')) over w as ready, bool_or(step = 'order') over w as ordered
        from journey_steps where first_at >= ${from} and first_at < ${to} and ${only} group by 1, 2 window w as (partition by coalesce(mobile, visitor_id))) t
      group by t.step`),
    db.execute<SeenRow>(sql`
      select 'design-' || t.n as key, ${figures}, 0 as "on" from (
        select coalesce(mobile, visitor_id) as who, g.n, sum((data->'ms'->>(g.n - 1))::float8) as ms, max(last_at) as last
        from design_looks cross join generate_series(1, 5) as g(n)
        where first_at >= ${from} and first_at < ${to} and ${only} and data->'path' @> to_jsonb(g.n) group by 1, 2) t group by t.n`),
    db.execute<PressRow>(sql`select press, count(distinct coalesce(mobile, visitor_id))::int as people, count(*)::int as times from presses where at >= ${from} and at < ${to} and ${only} group by press`),
    db.execute<{ sent: number; open: number }>(sql`select (select count(*)::int from leads q where q.created_at >= ${from} and q.created_at < ${to} and ${kitSent}) as sent,
      (select count(*)::int from ${people(from, to, device)} p where ${kitOpen(from, to, device)}) as open`),
    db.execute<{ at: string | null }>(sql`select min(at) as at from presses`),
  ]);
  return { seen: [...steps.rows, ...screens.rows], presses: presses.rows, kits: kits.rows[0], pressesSince: began.rows[0]?.at ? new Date(began.rows[0].at) : null };
}

/** The customers behind a figure, latest first: those who stopped at one step or screen of the designer, who left the kit form, or everybody worth a call. */
export async function stoppedCustomers(from: Date, to: Date, device: Device, at: MainStep | "call" | "kit" | number) {
  const { rows } = await getDb().execute<{ id: string | null; name: string | null; mobile: string; n: number; last: string; ms: number; screen: number | null }>(sql`
    select c.id, c.name, p.mobile, p.n, p.last, p.ms,
      (select d.screen from design_looks d where d.mobile = p.mobile order by d.last_at desc limit 1) as screen from ${people(from, to, device)} p left join customers c on c.mobile = p.mobile
    where p.mobile is not null and ${at === "call" ? toCall : at === "kit" ? kitOpen(from, to, device)
      : typeof at === "number" ? sql`p.n = ${MAIN_STEPS.indexOf("design") + 1} and not ${hereNow} and (select d.screen from design_looks d where d.mobile = p.mobile order by d.last_at desc limit 1) = ${at}`
      : sql`p.n = ${MAIN_STEPS.indexOf(at) + 1} and not ${hereNow}`} order by p.last desc limit 200`);
  return rows;
}

/** Since when steps are recorded: a period before that can't be compared with. */
export async function journeySince() {
  const { rows } = await getDb().execute<{ at: string | null }>(sql`select min(first_at) as at from journey_steps`);
  return rows[0]?.at ? new Date(rows[0].at) : null;
}
