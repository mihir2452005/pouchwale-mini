import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "./db";

/**
 * Dashboard figures for a date range (India time). Cancelled orders never count towards sales.
 * Funnel: unique visitors who reached each step at least once (counted on the server, see src/server/visits.ts and src/app/actions.ts).
 */
export type Range = { from: Date; to: Date; days: number };

export function rangeFromDays(days: number): Range {
  const d = [7, 30, 90, 365].includes(days) ? days : 30;
  const to = new Date();
  const from = new Date(to.getTime() - d * 864e5);
  return { from, to, days: d };
}

const num = (v: unknown) => Number(v ?? 0);

export async function getSummary(range: Range) {
  const db = getDb();
  const { from, to } = range;
  const prevFrom = new Date(from.getTime() - (to.getTime() - from.getTime()));

  const [kpi, prev, daily, byStatus, byConfig, funnel, topPincodes, newCustomers, leads, devices, pages, counting] = await Promise.all([
    db.execute(sql`
      select count(*)::int as orders, coalesce(sum(total - refunded),0)::bigint as revenue, coalesce(sum(pieces),0)::bigint as pieces,
             count(distinct customer_id)::int as buyers
      from orders where status <> 'cancelled' and payment_status not in ('pending', 'failed') and placed_at between ${from} and ${to}`),
    db.execute(sql`
      select count(*)::int as orders, coalesce(sum(total - refunded),0)::bigint as revenue,
             (select count(distinct visitor_id) from events where from_shop and type = 'page_view' and created_at between ${prevFrom} and ${from})::int as visitors,
             (select count(*) from customers where source <> 'sign_in' and created_at between ${prevFrom} and ${from})::int as customers,
             (select count(*) from leads where created_at between ${prevFrom} and ${from})::int as leads
      from orders where status <> 'cancelled' and payment_status not in ('pending', 'failed') and placed_at between ${prevFrom} and ${from}`),
    db.execute(sql`
      with days as (
        select generate_series(date_trunc('day', ${from}::timestamptz at time zone 'Asia/Kolkata'),
                               date_trunc('day', ${to}::timestamptz at time zone 'Asia/Kolkata'), interval '1 day') as day)
      select to_char(d.day, 'YYYY-MM-DD') as day,
             coalesce(o.orders,0)::int as orders, coalesce(o.revenue,0)::bigint as revenue, coalesce(v.visitors,0)::int as visitors
      from days d
      left join (select date_trunc('day', placed_at at time zone 'Asia/Kolkata') as day, count(*) as orders, sum(total - refunded) as revenue
                 from orders where status <> 'cancelled' and payment_status not in ('pending', 'failed') and placed_at between ${from} and ${to} group by 1) o on o.day = d.day
      left join (select date_trunc('day', created_at at time zone 'Asia/Kolkata') as day, count(distinct visitor_id) as visitors
                 from events where from_shop and type = 'page_view' and created_at between ${from} and ${to} group by 1) v on v.day = d.day
      order by d.day`),
    db.execute(sql`select status, count(*)::int as n, count(*) filter (where payment_status in ('pending', 'failed'))::int as unpaid from orders where placed_at between ${from} and ${to} group by status order by n desc`),
    db.execute(sql`
      select i->>'product' as product, i->>'finish' as finish, i->>'size' as size,
             count(*)::int as lines, sum(case when coalesce((i->>'perPiece')::numeric, 0) > 0 then round((i->>'subtotal')::numeric / (i->>'perPiece')::numeric)
                      else (i->>'qty')::bigint * greatest(coalesce((i->>'variants')::int, 1), 1) end)::bigint as pieces, sum((i->>'total')::bigint)::bigint as revenue
      from orders, jsonb_array_elements(items) i
      where status <> 'cancelled' and payment_status not in ('pending', 'failed') and placed_at between ${from} and ${to}
      group by 1,2,3 order by revenue desc limit 12`),
    db.execute(sql`
      select type, count(distinct visitor_id)::int as visitors
      from events where from_shop and created_at between ${from} and ${to} group by type`),
    db.execute(sql`
      select pincode, count(*)::int as orders, sum(total - refunded)::bigint as revenue
      from orders where status <> 'cancelled' and payment_status not in ('pending', 'failed') and placed_at between ${from} and ${to}
      group by pincode order by orders desc, revenue desc limit 8`),
    db.execute(sql`select count(*)::int as n from customers where source <> 'sign_in' and created_at between ${from} and ${to}`),
    db.execute(sql`
      select count(*)::int as total, count(*) filter (where status = 'new')::int as open,
             case when grouping(topic) = 1 then null else coalesce(topic, 'Other') end as topic
      from leads where created_at between ${from} and ${to} group by rollup(topic)`),
    db.execute(sql`
      select coalesce(device, 'unknown') as device, count(distinct visitor_id)::int as visitors
      from events where from_shop and type = 'page_view' and created_at between ${from} and ${to} group by 1 order by 2 desc`),
    db.execute(sql`
      select path, count(*)::int as views, count(distinct visitor_id)::int as visitors
      from events where from_shop and type = 'page_view' and created_at between ${from} and ${to} group by path order by views desc limit 8`),
    db.execute(sql`select min(created_at) as since from events where from_shop`),
  ]);

  const k = kpi.rows[0] as Record<string, unknown>;
  const p = prev.rows[0] as Record<string, unknown>;
  const f = Object.fromEntries(funnel.rows.map(r => [String(r.type), num(r.visitors)]));
  const leadRows = leads.rows as { total: number; open: number; topic: string | null }[];
  const leadTotal = leadRows.find(r => r.topic === null || r.topic === undefined);
  const orders = num(k.orders), revenue = num(k.revenue), visitors = num(f.page_view);

  const firstVisit = (counting.rows[0] as Record<string, unknown>).since;
  const since = firstVisit ? new Date(String(firstVisit)) : null;

  return {
    range: { from: range.from.toISOString(), to: range.to.toISOString(), days: range.days },
    kpis: {
      orders, revenue, pieces: num(k.pieces), buyers: num(k.buyers),
      averageOrder: orders ? Math.round(revenue / orders) : 0,
      visitors,
      conversion: visitors ? orders / visitors : null,
      newCustomers: num((newCustomers.rows[0] as Record<string, unknown>).n),
      enquiries: num(leadTotal?.total), openEnquiries: num(leadTotal?.open),
      previous: { orders: num(p.orders), revenue: num(p.revenue), // only a period counted from start to end can be compared
        visitors: since && since <= prevFrom ? num(p.visitors) : 0, newCustomers: num(p.customers), enquiries: num(p.leads) },
    },
    daily: daily.rows.map(r => ({ day: String(r.day), orders: num(r.orders), revenue: num(r.revenue), visitors: num(r.visitors) })),
    byStatus: byStatus.rows.map(r => ({ status: String(r.status), orders: num(r.n), unpaid: num(r.unpaid) })),
    topConfigs: byConfig.rows.map(r => ({ product: String(r.product), finish: String(r.finish), size: String(r.size), lines: num(r.lines), pieces: num(r.pieces), revenue: num(r.revenue) })),
    /** when the shop's visitors began to be counted; null before the first one */
    countingSince: since ? since.toISOString() : null,
    funnel: [
      { step: "Visited the site", visitors: num(f.page_view) },
      { step: "Changed the design", visitors: num(f.configure) },
      { step: "Had items in the cart", visitors: num(f.add_to_cart) },
      { step: "Placed an order", visitors: num(f.order_placed) },
    ],
    topPincodes: topPincodes.rows.map(r => ({ pincode: String(r.pincode), orders: num(r.orders), revenue: num(r.revenue) })),
    enquiryTopics: leadRows.filter(r => r.topic !== null && r.topic !== undefined).map(r => ({ topic: String(r.topic), enquiries: num(r.total) })),
    devices: devices.rows.map(r => ({ device: String(r.device), visitors: num(r.visitors) })),
    topPages: pages.rows.map(r => ({ path: String(r.path), views: num(r.views), visitors: num(r.visitors) })),
  };
}
export type Summary = Awaited<ReturnType<typeof getSummary>>;
