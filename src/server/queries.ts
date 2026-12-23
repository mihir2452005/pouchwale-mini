import "server-only";
import { and, desc, eq, gte, ilike, lte, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "./db";
import { notFound } from "./errors";
import type { LeadStatus, OrderStatus } from "./db/schema";

/**
 * Reads shared by the admin panel, the Excel exports and the /api/v1 endpoints, so all three always agree.
 * Every list is paginated (limit ≤ 100 for screens; exports page through everything).
 */

export type ListParams = { q?: string; status?: string; from?: Date; to?: Date; limit?: number; offset?: number };
const page = (p: ListParams) => ({ limit: Math.min(p.limit ?? 25, 5000), offset: p.offset ?? 0 });
const like = (q: string) => `%${q.replace(/[%_\\]/g, m => "\\" + m)}%`;

/* ---------- Orders ---------- */

export async function listOrders(p: ListParams = {}) {
  const o = schema.orders;
  const where: SQL[] = [];
  if (p.q) where.push(or(ilike(o.code, like(p.q)), ilike(o.contactName, like(p.q)), ilike(o.mobile, like(p.q)), ilike(o.pincode, like(p.q)))!);
  if (p.status) where.push(eq(o.status, p.status as OrderStatus));
  if (p.from) where.push(gte(o.placedAt, p.from));
  if (p.to) where.push(lte(o.placedAt, p.to));
  const cond = where.length ? and(...where) : undefined;
  const db = getDb();
  const [rows, [{ total }]] = await Promise.all([
    db.select().from(o).where(cond).orderBy(desc(o.placedAt), desc(o.id)).limit(page(p).limit).offset(page(p).offset),
    db.select({ total: sql<number>`count(*)::int` }).from(o).where(cond),
  ]);
  return { rows, total };
}

export async function getOrder(codeOrId: string) {
  const db = getDb();
  const isUuid = /^[0-9a-f-]{36}$/i.test(codeOrId);
  const [order] = await db.select().from(schema.orders)
    .where(isUuid ? eq(schema.orders.id, codeOrId) : eq(schema.orders.code, codeOrId.toUpperCase())).limit(1);
  if (!order) throw notFound("No order with that number.");
  const [events, [customer], requests] = await Promise.all([
    db.select().from(schema.orderEvents).where(eq(schema.orderEvents.orderId, order.id)).orderBy(desc(schema.orderEvents.createdAt)),
    db.select().from(schema.customers).where(eq(schema.customers.id, order.customerId)).limit(1),
    db.select().from(schema.paymentRequests).where(eq(schema.paymentRequests.orderId, order.id)).orderBy(desc(schema.paymentRequests.createdAt)),
  ]);
  return { order, events, customer, requests };
}

/* ---------- Customers (with their order totals) ---------- */

const customerStats = {
  orders: sql<number>`(select count(*)::int from orders where orders.customer_id = customers.id and orders.status <> 'cancelled' and orders.payment_status not in ('pending', 'failed'))`,
  spent: sql<number>`(select coalesce(sum(total), 0)::int from orders where orders.customer_id = customers.id and orders.status <> 'cancelled' and orders.payment_status not in ('pending', 'failed'))`,
  lastOrderAt: sql<Date | null>`(select max(placed_at) from orders where orders.customer_id = customers.id)`,
  enquiries: sql<number>`(select count(*)::int from leads where leads.customer_id = customers.id)`,
  signIns: sql<number>`(select count(*)::int from customer_sessions where customer_sessions.mobile = customers.mobile)`,
  otpsSent: sql<number>`(select count(*)::int from customer_otps where customer_otps.mobile = customers.mobile and customer_otps.result = 'sent')`,
};

export async function listCustomers(p: ListParams & { sort?: "recent" | "spent" | "orders" } = {}) {
  const c = schema.customers;
  const where: SQL[] = [];
  if (p.q) where.push(or(ilike(c.name, like(p.q)), ilike(c.mobile, like(p.q)), ilike(c.email, like(p.q)))!);
  if (p.status === "ordered") where.push(sql`exists (select 1 from orders where orders.customer_id = ${c.id})`);
  if (p.status === "enquiry_only") where.push(sql`not exists (select 1 from orders where orders.customer_id = ${c.id})`);
  if (p.from) where.push(gte(c.createdAt, p.from));
  if (p.to) where.push(lte(c.createdAt, p.to));
  const cond = where.length ? and(...where) : undefined;
  const order = p.sort === "spent" ? desc(customerStats.spent) : p.sort === "orders" ? desc(customerStats.orders) : desc(c.lastActivityAt);
  const db = getDb();
  const [rows, [{ total }]] = await Promise.all([
    db.select({ customer: c, ...customerStats }).from(c).where(cond).orderBy(order, desc(c.id)).limit(page(p).limit).offset(page(p).offset),
    db.select({ total: sql<number>`count(*)::int` }).from(c).where(cond),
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

export async function listLeads(p: ListParams = {}) {
  const l = schema.leads;
  const where: SQL[] = [];
  if (p.q) where.push(or(ilike(l.name, like(p.q)), ilike(l.phone, like(p.q)), ilike(l.ref, like(p.q)), ilike(l.message, like(p.q)), ilike(l.pincode, like(p.q)), ilike(l.product, like(p.q)))!);
  if (p.status) where.push(eq(l.status, p.status as LeadStatus));
  if (p.from) where.push(gte(l.createdAt, p.from));
  if (p.to) where.push(lte(l.createdAt, p.to));
  const cond = where.length ? and(...where) : undefined;
  const db = getDb();
  const [rows, [{ total }]] = await Promise.all([
    db.select().from(l).where(cond).orderBy(desc(l.createdAt), desc(l.id)).limit(page(p).limit).offset(page(p).offset),
    db.select({ total: sql<number>`count(*)::int` }).from(l).where(cond),
  ]);
  return { rows, total };
}

/** Parses ?q, ?status, ?from, ?to (YYYY-MM-DD) from a URL or a page's searchParams. */
export function listParamsFrom(get: (k: string) => string | null | undefined): ListParams {
  const date = (v: string | null | undefined, end = false) => {
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
    return new Date(`${v}T${end ? "23:59:59.999" : "00:00:00"}+05:30`);
  };
  return {
    q: get("q")?.trim().slice(0, 100) || undefined,
    status: get("status")?.trim() || undefined,
    from: date(get("from")),
    to: date(get("to"), true),
  };
}
