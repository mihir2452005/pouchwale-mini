import "server-only";
import { cleanText } from "@/lib/params";
import { and, desc, eq, gte, ilike, isNull, inArray, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "./db";
import { notFound } from "./errors";
import { codeLike, hasCode } from "./order-code";
import { rankOf } from "@/lib/pipeline";
import { SEEN_LABEL, isMain } from "@/lib/journey";
import { atStep, journeyStats, seenIs } from "./journey-admin";
import { ORDER_STATUSES, type LeadStatus, type OrderStatus } from "./db/schema";

/**
 * Reads shared by the admin panel, the Excel exports and the /api/v1 endpoints, so all three always agree.
 * Every list is paginated (limit ≤ 100 for screens; exports page through everything).
 */

export type ListParams = { q?: string; status?: string; /** customers: the step they stopped at, and whether they are still around */ step?: string; seen?: string; from?: Date; to?: Date; limit?: number; offset?: number; /** the Excel files: these rows, chosen by matchingIds(), and no counting */ ids?: string[] };
const page = (p: ListParams) => ({ limit: Math.min(p.limit ?? 25, 5000), offset: p.offset ?? 0 });
const like = (q: string) => `%${q.replace(/[%_\\]/g, m => "\\" + m)}%`;

/* ---------- Orders ---------- */

/** Late: approved, not dispatched yet, and past the date promised to the customer. Asked for as status "late". */
const isLate = () => and(inArray(schema.orders.status, ORDER_STATUSES.filter(s => rankOf(s) >= 1 && rankOf(s) <= 3)), lt(schema.orders.dispatchDueAt, new Date()), isNull(schema.orders.timerStoppedAt))!;
export async function lateOrdersCount() {
  const [{ n }] = await getDb().select({ n: sql<number>`count(*)::int` }).from(schema.orders).where(isLate());
  return n;
}

function ordersWhere(p: ListParams) {
  const o = schema.orders;
  const where: SQL[] = [];
  if (p.q) where.push(or(codeLike(like(p.q)), ilike(o.contactName, like(p.q)), ilike(o.mobile, like(p.q)), ilike(o.email, like(p.q)), ilike(o.pincode, like(p.q)), ilike(o.poNumber, like(p.q)),
    sql`exists (select 1 from production_jobs j where j.order_id = orders.id and (j.po_year || '/' || j.po_seq) ilike ${like(p.q)})`,
    sql`exists (select 1 from item_codes where item_codes.order_id = ${o.id} and item_codes.code ilike ${like(p.q)})`)!);
  if (p.status) where.push(p.status === "late" ? isLate() : eq(o.status, p.status as OrderStatus));
  if (p.from) where.push(gte(o.placedAt, p.from));
  if (p.to) where.push(lte(o.placedAt, p.to));
  return and(...where);
}

export async function listOrders(p: ListParams = {}) {
  const o = schema.orders, cond = p.ids ? inArray(o.id, p.ids) : ordersWhere(p);
  const db = getDb();
  const [rows, [{ total }]] = await Promise.all([
    db.select().from(o).where(cond).orderBy(desc(o.placedAt), desc(o.id)).limit(page(p).limit).offset(page(p).offset),
    p.ids ? [{ total: 0 }] : db.select({ total: sql<number>`count(*)::int` }).from(o).where(cond),
  ]);
  return { rows, total };
}

export async function getOrder(codeOrId: string) {
  const db = getDb();
  const isUuid = /^[0-9a-f-]{36}$/i.test(codeOrId);
  const [order] = await db.select().from(schema.orders)
    .where(isUuid ? eq(schema.orders.id, codeOrId) : hasCode(codeOrId)).limit(1);
  if (!order) throw notFound("No order with that number.");
  const [events, [customer], requests] = await Promise.all([
    db.select().from(schema.orderEvents).where(eq(schema.orderEvents.orderId, order.id)).orderBy(desc(schema.orderEvents.createdAt)),
    db.select().from(schema.customers).where(eq(schema.customers.id, order.customerId)).limit(1),
    db.select().from(schema.paymentRequests).where(eq(schema.paymentRequests.orderId, order.id)).orderBy(desc(schema.paymentRequests.createdAt)),
  ]);
  return { order, events, customer, requests };
}

/* ---------- Payments through Razorpay (orders, extra payments, sample kit shipping) ---------- */

/** customerNo() from src/lib/customer-no.ts, in SQL, so it can be searched */
const customerNoSql = (number: SQL) => sql`('C-' || lpad(${number}::text, greatest(4, length(${number}::text)), '0'))`;

export const PAID_FOR = { order: "Order", extra: "Extra payment", kit: "Sample kit shipping" } as const;
export type PaymentRow = {
  kind: keyof typeof PAID_FOR; ref: string; orderCode: string | null; name: string; mobile: string; customerId: string | null; customerNumber: number | null; gstin: string | null;
  razorpayOrderId: string | null; razorpayPaymentId: string | null; amount: number; /** sent back to the customer */ refunded: number; paid: boolean; at: Date;
};

/** The word for a payment in Admin → Payments and its Excel file. */
export const paymentState = (r: Pick<PaymentRow, "paid" | "amount" | "refunded">) =>
  !r.paid ? "unpaid" : r.refunded <= 0 ? "paid" : r.refunded < r.amount ? "part_refunded" : "refunded";

/** One row per Razorpay payment. status "paid" = money received, also when some or all of it went back since; "refunded" = only those; "unpaid" = started and not finished. The date is when it was paid. */
export async function listPayments(p: ListParams = {}) {
  const sources = [sql`(
    select 'order' as kind, o.code as ref, o.code as order_code, coalesce(nullif(c.name, ''), o.contact_name) as name, o.mobile, o.customer_id, c.number as customer_number, nullif(o.gstin, '') as gstin,
      o.razorpay_order_id, o.razorpay_payment_id, o.total as amount, o.refunded, o.payment_status = 'paid' as paid, coalesce(o.paid_at, o.placed_at) as at
    from orders o left join customers c on c.id = o.customer_id where o.razorpay_order_id is not null
      and not exists (select 1 from payment_requests f where f.order_id = o.id and f.for_order)
  )`, sql`(
    select 'extra' as kind, r.code as ref, o.code as order_code, coalesce(nullif(c.name, ''), o.contact_name) as name, o.mobile, o.customer_id, c.number as customer_number, nullif(o.gstin, '') as gstin,
      r.razorpay_order_id, r.razorpay_payment_id, r.amount, r.refunded, r.status = 'paid' as paid, coalesce(r.paid_at, r.created_at) as at
    from payment_requests r join orders o on o.id = r.order_id left join customers c on c.id = o.customer_id where r.razorpay_order_id is not null
  )`, sql`(
    select 'kit' as kind, l.ref, null::text as order_code, coalesce(nullif(c.name, ''), l.name) as name, l.phone as mobile, l.customer_id, c.number as customer_number, null::text as gstin,
      l.razorpay_order_id, l.razorpay_payment_id, coalesce(l.amount, 0) as amount, l.refunded, coalesce(l.payment_status = 'paid', false) as paid, coalesce(l.paid_at, l.created_at) as at
    from leads l left join customers c on c.id = l.customer_id where l.razorpay_order_id is not null
  )`];
  const where: SQL[] = [sql`true`];
  if (p.q) {
    const q = like(p.q);
    where.push(sql`(name ilike ${q} or mobile ilike ${q} or ref ilike ${q} or order_code ilike ${q} or order_code in (select code from orders where old_code ilike ${q}) or razorpay_order_id ilike ${q} or razorpay_payment_id ilike ${q} or gstin ilike ${q} or ${customerNoSql(sql`customer_number`)} ilike ${q})`);
  }
  if (p.status === "paid") where.push(sql`paid`);
  if (p.status === "refunded") where.push(sql`paid and refunded > 0`);
  if (p.status === "unpaid") where.push(sql`not paid`);
  if (p.from) where.push(sql`at >= ${p.from.toISOString()}::timestamptz`);
  if (p.to) where.push(sql`at <= ${p.to.toISOString()}::timestamptz`);
  const cond = sql.join(where, sql` and `);
  const db = getDb(), { limit, offset } = page(p);
  // The newest of each source by its index first, so a page never sorts every payment there is. A search has to look at all of them anyway.
  const top = p.q || offset > 10_000 ? sql`` : sql`order by at desc, ref desc limit ${limit + offset}`;
  const newest = sql.join(sources.map(s => sql`(select * from ${s} pay where ${cond} ${top})`), sql` union all `);
  const totals = sql.join(sources.map(s => sql`(select count(*) as total, count(*) filter (where paid) as n, sum(amount - refunded) filter (where paid) as s from ${s} pay where ${cond})`), sql` union all `);
  const [list, sums] = await Promise.all([
    db.execute(sql`select kind, ref, order_code as "orderCode", name, mobile, customer_id as "customerId", customer_number as "customerNumber", gstin, razorpay_order_id as "razorpayOrderId",
      razorpay_payment_id as "razorpayPaymentId", amount, refunded, paid, at from (${newest}) pay order by at desc, ref desc limit ${limit} offset ${offset}`),
    db.execute(sql`select sum(total)::int as total, sum(n)::int as "paidCount", coalesce(sum(s), 0)::float8 as "paidSum" from (${totals}) t`),
  ]);
  const rows = (list.rows as (Omit<PaymentRow, "at"> & { at: Date | string })[]).map(r => ({ ...r, at: new Date(r.at) }) as PaymentRow);
  return { rows, ...(sums.rows[0] as { total: number; paidCount: number; paidSum: number }) };
}

/* ---------- Customers (with their order totals) ---------- */

const customerStats = {
  orders: sql<number>`(select count(*)::int from orders where orders.customer_id = customers.id and orders.status <> 'cancelled' and orders.payment_status not in ('pending', 'failed'))`,
  spent: sql<number>`(select coalesce(sum(total - refunded), 0)::float8 from orders where orders.customer_id = customers.id and orders.status <> 'cancelled' and orders.payment_status not in ('pending', 'failed'))`,
  lastOrderAt: sql<Date | null>`(select max(placed_at) from orders where orders.customer_id = customers.id)`,
  enquiries: sql<number>`(select count(*)::int from leads where leads.customer_id = customers.id)`,
  ...journeyStats,
  signIns: sql<number>`(select count(*)::int from customer_sessions where customer_sessions.mobile = customers.mobile)`,
  otpsSent: sql<number>`(select count(*)::int from customer_otps where customer_otps.mobile = customers.mobile and customer_otps.result = 'sent')`,
};

function customersWhere(p: ListParams) {
  const c = schema.customers;
  const where: SQL[] = [];
  if (p.q) where.push(or(ilike(c.name, like(p.q)), ilike(c.mobile, like(p.q)), ilike(c.email, like(p.q)), sql`${customerNoSql(sql`${c.number}`)} ilike ${like(p.q)}`)!);
  if (p.status === "ordered") where.push(sql`exists (select 1 from orders where orders.customer_id = ${c.id})`);
  if (p.status === "enquiry_only") where.push(sql`${c.source} <> 'sign_in' and not exists (select 1 from orders where orders.customer_id = ${c.id})`);
  if (p.step && isMain(p.step)) where.push(atStep(p.step));
  if (p.seen && p.seen in SEEN_LABEL) where.push(seenIs(p.seen));
  if (p.from) where.push(gte(c.createdAt, p.from));
  if (p.to) where.push(lte(c.createdAt, p.to));
  return and(...where);
}

export async function listCustomers(p: ListParams & { sort?: "recent" | "spent" | "orders" } = {}) {
  const c = schema.customers, cond = p.ids ? inArray(c.id, p.ids) : customersWhere(p);
  const order = p.sort === "spent" ? desc(customerStats.spent) : p.sort === "orders" ? desc(customerStats.orders) : desc(journeyStats.lastSeen);
  const db = getDb();
  const [rows, [{ total }]] = await Promise.all([
    db.select({ customer: c, ...customerStats }).from(c).where(cond).orderBy(order, desc(c.id)).limit(page(p).limit).offset(page(p).offset),
    p.ids ? [{ total: 0 }] : db.select({ total: sql<number>`count(*)::int` }).from(c).where(cond),
  ]);
  return { rows, total };
}

export async function getCustomer(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound("No such customer.");
  const db = getDb();
  const [row] = await db.select({ customer: schema.customers, ...customerStats }).from(schema.customers).where(eq(schema.customers.id, id)).limit(1);
  if (!row) throw notFound("No such customer.");
  const [orders, leads] = await Promise.all([
    db.select().from(schema.orders).where(eq(schema.orders.customerId, id)).orderBy(desc(schema.orders.placedAt)).limit(200),
    db.select().from(schema.leads).where(eq(schema.leads.customerId, id)).orderBy(desc(schema.leads.createdAt)).limit(200),
  ]);
  return { ...row, orderList: orders, leadList: leads };
}

/* ---------- Enquiries ---------- */

function leadsWhere(p: ListParams) {
  const l = schema.leads;
  const where: SQL[] = [];
  if (p.q) where.push(or(ilike(l.name, like(p.q)), ilike(l.phone, like(p.q)), ilike(l.ref, like(p.q)), ilike(l.message, like(p.q)), ilike(l.pincode, like(p.q)), ilike(l.product, like(p.q)), ilike(l.email, like(p.q)), ilike(l.address, like(p.q)), ilike(l.awb, like(p.q)))!);
  if (p.status) where.push(eq(l.status, p.status as LeadStatus));
  if (p.from) where.push(gte(l.createdAt, p.from));
  if (p.to) where.push(lte(l.createdAt, p.to));
  return and(...where);
}

export async function listLeads(p: ListParams = {}) {
  const l = schema.leads, cond = p.ids ? inArray(l.id, p.ids) : leadsWhere(p);
  const db = getDb();
  const [rows, [{ total }]] = await Promise.all([
    db.select().from(l).where(cond).orderBy(desc(l.createdAt), desc(l.id)).limit(page(p).limit).offset(page(p).offset),
    p.ids ? [{ total: 0 }] : db.select({ total: sql<number>`count(*)::int` }).from(l).where(cond),
  ]);
  return { rows, total };
}

/** Which rows an Excel file has, in the order of the list. The rows are then read a few at a time by id, so a long list is walked only once. */
export async function matchingIds(kind: "orders" | "customers" | "leads", p: ListParams, max: number) {
  const db = getDb(), { orders: o, customers: c, leads: l } = schema;
  const rows = kind === "orders" ? await db.select({ id: o.id }).from(o).where(ordersWhere(p)).orderBy(desc(o.placedAt), desc(o.id)).limit(max)
    : kind === "customers" ? await db.select({ id: c.id }).from(c).where(customersWhere(p)).orderBy(desc(journeyStats.lastSeen), desc(c.id)).limit(max)
      : await db.select({ id: l.id }).from(l).where(leadsWhere(p)).orderBy(desc(l.createdAt), desc(l.id)).limit(max);
  return rows.map(r => r.id);
}

/** Requests nobody has answered yet. A kit whose shipping is not paid is not waiting for the team. */
const leadWaiting = () => and(eq(schema.leads.status, "new"), sql`${schema.leads.paymentStatus} is distinct from 'pending'`);
export async function leadsWaitingCount() {
  const [{ n }] = await getDb().select({ n: sql<number>`count(*)::int` }).from(schema.leads).where(leadWaiting());
  return n;
}
/** The same ones, the longest waiting first (Admin → My day). */
export const leadWaits = () => getDb().select({ ref: schema.leads.ref, name: schema.leads.name, at: schema.leads.createdAt }).from(schema.leads).where(leadWaiting()).orderBy(schema.leads.createdAt);

/** Parses ?q, ?status, ?from, ?to (YYYY-MM-DD) from a URL or a page's searchParams. */
export function listParamsFrom(get: (k: string) => string | null | undefined): ListParams {
  const date = (v: string | null | undefined, end = false) => {
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
    const d = new Date(`${v}T${end ? "23:59:59.999" : "00:00:00"}+05:30`);
    return Number.isNaN(d.getTime()) ? undefined : d; // 2026-13-45
  };
  return {
    q: cleanText(get("q"))?.trim().slice(0, 100) || undefined,
    status: cleanText(get("status"))?.trim() || undefined,
    step: cleanText(get("step")) || undefined,
    seen: cleanText(get("seen")) || undefined,
    from: date(get("from")),
    to: date(get("to"), true),
  };
}
