import "server-only";
import { and, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { getDb, hasDatabase, schema } from "./db";
import { shortRef } from "./crypto";
import { bridgeContext } from "./bridge";
import { journeySettings, linkVisitorTo, unlinkVisitor } from "./journey";
import { countsVisitorsHere, countVisit } from "./visits";
import { log } from "./errors";
import { fullToday } from "./capacity";
import { priceFor, withoutShipping } from "@/lib/pricing";
import { piecesOf, variantsOf, type Config } from "@/lib/catalog";
import type { OrderTimer } from "@/lib/holidays";
import { namesFrom } from "@/content/text";
import { getCalendar, timerOf } from "./order-timer";
import { getContent, pricingForOrder } from "./site";
import { ShopError } from "./messages";
import type { FunnelEvent, OrderItem, PaymentStatus } from "./db/schema";

/** Storefront writes: customers, orders, enquiries (call-backs and sample kits) and anonymous funnel events. */

export type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
/** sign_in: only the mobile is known so far, from an OTP typed in on the shop */
type Source = "order" | "callback" | "sample_kit" | "sign_in";

/**
 * Finds the customer by mobile or creates them, and bumps their last activity. When the mobile was checked by OTP
 * the newest name/email wins; otherwise (a call-back request, a demo order) it only fills ones still empty, so a
 * stranger can't rename someone else's customer record.
 */
export async function upsertCustomer(tx: Tx, mobile: string, name: string | null, source: Source, email?: string | null, verified = source !== "callback") {
  const c = schema.customers;
  const [row] = await tx.insert(c)
    .values({ mobile, name, source, email: email || null })
    .onConflictDoUpdate({
      target: c.mobile,
      set: {
        name: verified ? sql`coalesce(${name}, ${c.name})` : sql`coalesce(${c.name}, ${name})`,
        email: verified ? sql`coalesce(${email || null}, ${c.email})` : sql`coalesce(${c.email}, ${email || null})`,
        source: sql`case when ${c.source} = 'sign_in' then excluded.source else ${c.source} end`,
        lastActivityAt: sql`now()`, updatedAt: sql`now()`,
      },
    })
    .returning({ id: schema.customers.id });
  return row.id;
}

export type OrderInput = {
  items: { product: string; finish: string; size: string; qty: number; variants?: number; artworkName?: string }[];
  mobile: string; name: string; address: string; city: string; pincode: string; gst?: string; email?: string;
  acks: Record<string, boolean>;
  /** one try to order (src/store/cart.ts); a live website still on an older version sends none */
  attempt?: string;
  /** the total the customer saw, in paise */
  shownTotal?: number;
  /** false: the customer unticked "Send me order updates on WhatsApp" */
  whatsapp?: boolean;
};

type Item = { product: string; finish: string; size: string; qty: number; variants?: number };
const itemsKey = (items: Item[]) => JSON.stringify(items.map(i => [i.product, i.finish, i.size, i.qty, variantsOf(i as Config)]));

/**
 * The orders this try already made for the same designs, newest first: one that is paid is the customer's order (the page
 * was reloaded before it heard back), whatever else they changed on the form, and nobody is charged for it again.
 */
export async function ordersOfAttempt(input: OrderInput) {
  if (!input.attempt) return [];
  const o = schema.orders;
  const rows = await getDb().select().from(o)
    .where(and(eq(o.mobile, input.mobile), eq(o.attempt, input.attempt), ne(o.status, "cancelled"), gt(o.placedAt, sql`now() - interval '7 days'`))).orderBy(desc(o.placedAt)).limit(5);
  return rows.filter(r => itemsKey(r.items) === itemsKey(input.items));
}

/**
 * The same unpaid order from the same mobile in the last 10 minutes, if there is one. A retry (the customer pressing
 * Pay again after a slow answer, while the first try was still being saved) gets that order back instead of a second one.
 * An order made by another try is not a retry: the customer really wants a second one.
 */
export async function findRecentSameOrder(input: OrderInput, paymentStatus: PaymentStatus) {
  const o = schema.orders;
  const rows = await getDb().select().from(o)
    .where(and(eq(o.mobile, input.mobile),
      // a payment that failed can be tried again on the same order: that order, not a second one
      paymentStatus === "pending" ? inArray(o.paymentStatus, ["pending", "failed"]) : eq(o.paymentStatus, paymentStatus), ne(o.status, "cancelled"), gt(paymentStatus === "paid" ? o.paidAt : o.placedAt, sql`now() - interval '10 minutes'`)))
    .orderBy(desc(o.placedAt)).limit(5);
  const want = itemsKey(input.items);
  // every detail the customer can change: a corrected city or email is a new order, not the old one with the typo
  return rows.find(r => (!input.attempt || !r.attempt || r.attempt === input.attempt) && r.contactName === input.name && r.address === input.address && r.pincode === input.pincode && r.city === input.city
    && (r.gstin ?? "") === (input.gst ?? "") && (r.email ?? "") === (input.email ?? "") && r.whatsappUpdates === (input.whatsapp !== false)
    && itemsKey(r.items) === want) ?? null;
}

/** Re-prices every line on the server, then stores the customer, the order and its first status event in one transaction. */
export async function createOrder(input: OrderInput, paymentStatus: PaymentStatus = "demo_unpaid", phoneChecked = true) {
  // the item wording the customer saw (Admin → Website content → Pouches, finishes & sizes)
  const [content, { dims, shippingPaise }] = await Promise.all([getContent(), pricingForOrder()]);
  const { describe, pcs } = namesFrom(content);
  const full = await fullToday(), booked = input.items.find(i => full.includes(i.qty));
  if (booked) throw new ShopError("qtyFull", { qty: pcs(booked.qty) }, 409);
  const lines: OrderItem[] = [];
  for (const it of input.items) {
    const q = withoutShipping(await priceFor(it)); // shipping once per order, below
    lines.push({
      product: it.product, finish: it.finish, size: it.size, qty: it.qty, variants: variantsOf(it), artworkName: it.artworkName ?? null,
      description: describe(it as Config), dims: dims[it.size as Config["size"]], perPiece: q.perPiece, subtotal: q.subtotal, gst: q.gst, shipping: q.shipping, total: q.total,
    });
  }
  const sum = (k: "subtotal" | "gst" | "total") => lines.reduce((a, l) => a + l[k], 0);
  const shipping = lines.length ? shippingPaise : 0;
  // never open a payment for another amount than the one on the customer's screen
  if (input.shownTotal !== undefined && input.shownTotal !== sum("total") + shipping) throw new ShopError("priceChanged", {}, 409);

  return getDb().transaction(async tx => {
    const customerId = await upsertCustomer(tx, input.mobile, input.name, "order", input.email, phoneChecked);
    // retry on the rare clash of a random order number
    for (let attempt = 0; ; attempt++) {
      const code = shortRef("PWM");
      const inserted = await tx.insert(schema.orders).values({
        code, customerId, items: lines, itemCount: lines.length, pieces: lines.reduce((a, l) => a + piecesOf(l), 0),
        subtotal: sum("subtotal"), gst: sum("gst"), shipping, total: sum("total") + shipping,
        contactName: input.name, mobile: input.mobile, address: input.address, city: input.city, pincode: input.pincode,
        gstin: input.gst || null, email: input.email || null, acks: input.acks, paymentStatus, whatsappUpdates: input.whatsapp !== false, phoneVerified: phoneChecked, attempt: input.attempt ?? null,
      }).onConflictDoNothing({ target: schema.orders.code }).returning();
      if (inserted[0]) {
        await tx.insert(schema.orderEvents).values({ orderId: inserted[0].id, status: "placed",
          note: paymentStatus === "pending" ? "Placed on the website, waiting for the Razorpay payment" : "Placed on the website (demo, no payment taken)" });
        return inserted[0];
      }
      if (attempt > 5) throw new Error("Could not allocate an order number");
    }
  });
}

export type LeadInput = {
  kind: "callback" | "sampleKit"; name: string; phone: string; topic?: string; message?: string;
  email?: string; address?: string; pincode?: string; product?: string; phoneVerified?: boolean;
  /** the kit's shipping, when it is paid online */
  amount?: number; paymentStatus?: PaymentStatus;
};

export async function createLead(input: LeadInput) {
  const isKit = input.kind === "sampleKit";
  return getDb().transaction(async tx => {
    const customerId = await upsertCustomer(tx, input.phone, input.name, isKit ? "sample_kit" : "callback", input.email, input.phoneVerified === true);
    for (let attempt = 0; ; attempt++) {
      const ref = shortRef(isKit ? "PWM-KIT" : "PWM-CB", 5);
      const [row] = await tx.insert(schema.leads).values({
        ref, kind: input.kind, customerId, name: input.name, phone: input.phone,
        topic: isKit ? "Free sample kit" : input.topic ?? null, message: input.message || null,
        email: input.email || null, address: input.address || null, pincode: input.pincode || null,
        product: input.product || null, phoneVerified: input.phoneVerified ?? false,
        amount: input.amount ?? null, paymentStatus: input.paymentStatus ?? null,
      }).onConflictDoNothing({ target: schema.leads.ref }).returning();
      if (row) return row;
      if (attempt > 5) throw new Error("Could not allocate a reference");
    }
  });
}

/* ---------- Anonymous analytics ---------- */

/** The anonymous visitor cookie set by src/app/api/v1/visit: a random id, never a name, number or IP. */
export const VISITOR_COOKIE = "pwm_vid";
export const isVisitorId = (v: string | undefined): v is string => !!v && /^[\w-]{8,64}$/.test(v);
export const deviceOf = (ua: string) => (/iPad|Tablet/i.test(ua) ? "tablet" : /Mobi|Android|iPhone/i.test(ua) ? "mobile" : "desktop");

/** The visitor making this request, when they are one of the shop's. */
async function visitorHere() {
  const call = bridgeContext();
  if (!call && !countsVisitorsHere()) return null;
  const visitorId = call ? call.visitorId ?? undefined : (await cookies()).get(VISITOR_COOKIE)?.value;
  if (!isVisitorId(visitorId)) return null;
  return { visitorId, device: deviceOf((call ? call.userAgent : (await headers()).get("user-agent")) ?? "") };
}

/**
 * The customer journey gets a name: this browser's steps belong to this mobile (Admin → Customers has to be switched on).
 * `proven`: an OTP showed the number is theirs, so somebody who never ordered is a customer in the list too. Never throws.
 */
export async function linkVisitor(mobile: string, proven = false) {
  try {
    if (!hasDatabase() || !(await journeySettings()).on) return;
    const v = await visitorHere();
    if (!v) return;
    if (proven) await getDb().transaction(tx => upsertCustomer(tx, mobile, null, "sign_in"));
    await linkVisitorTo(v.visitorId, mobile);
  } catch (err) {
    log("warn", "linkVisitor failed", { err: String(err) });
  }
}
/** Logged out: what happens next in this browser belongs to nobody. Never throws. */
export async function forgetVisitor() {
  try {
    const v = hasDatabase() ? await visitorHere() : null;
    if (v) await unlinkVisitor(v.visitorId);
  } catch (err) {
    log("warn", "forgetVisitor failed", { err: String(err) });
  }
}

/**
 * From a Server Function: counts a funnel step for the visitor making this request. Never throws. On the live website the
 * step goes to v1; an action that already runs on v1 for the live website carries the visitor's number with it.
 */
export async function trackStep(type: FunnelEvent) {
  try {
    const v = await visitorHere();
    if (!v) return;
    await countVisit({ type, ...v, path: "/", referrer: null, at: Date.now() });
    if (type === "order_placed") await countVisit({ type: "step", step: "order", ms: 0, ...v, at: Date.now() });
  } catch (err) {
    log("warn", "trackStep failed", { type, err: String(err) });
  }
}

/**
 * What the shop's order tracker shows. Both the order number and the mobile it was placed with must match,
 * so a guessed order number reveals nothing. The dispatch clock starts at the first "artwork approved" event.
 */
export async function getOrderTracking(code: string, mobile: string) {
  if (!hasDatabase()) return null; // the live site keeps no orders: the tracker shows what the browser saved
  const db = getDb();
  const o = schema.orders;
  const [order] = await db.select().from(o).where(sql`${o.code} = ${code.toUpperCase()} and ${o.mobile} = ${mobile}`).limit(1);
  if (!order) return null;
  const e = schema.orderEvents;
  const [approved] = await db.select({ at: e.createdAt }).from(e)
    .where(sql`${e.orderId} = ${order.id} and ${e.status} = 'artwork_approved'`).orderBy(e.createdAt).limit(1);
  return {
    status: order.status, paymentStatus: order.paymentStatus as string, courier: order.courier, awb: order.awb,
    approvedAt: (approved?.at.toISOString() ?? null) as string | null,
    // the dispatch date promised at approval and whether it is guaranteed (none on orders approved before these were saved)
    placedAt: order.placedAt.toISOString() as string | null, dispatchDueAt: (order.dispatchDueAt?.toISOString() ?? null) as string | null, guaranteed: order.dispatchGuaranteed as boolean | null,
    timer: timerOf(order, approved?.at, await getCalendar()) as OrderTimer | null | undefined,
    quality: (!!order.autoQualityAt || order.status === "quality_check") as boolean | undefined,
  };
}

/** Links an order to its Razorpay order; null = Razorpay could not create one, so the order is closed as failed. */
export async function setRazorpayOrder(orderId: string, razorpayOrderId: string | null) {
  const db = getDb();
  if (razorpayOrderId) {
    await db.update(schema.orders).set({ razorpayOrderId, updatedAt: new Date() }).where(sql`${schema.orders.id} = ${orderId}`);
    return;
  }
  await db.update(schema.orders).set({ status: "cancelled", paymentStatus: "failed", updatedAt: new Date() }).where(sql`${schema.orders.id} = ${orderId}`);
  await db.insert(schema.orderEvents).values({ orderId, status: "cancelled", note: "Razorpay could not start the payment; closed automatically" });
}

/** The order a payment belongs to: order number and the mobile it was placed with must both match. */
export async function findOrderForPayment(code: string, mobile: string) {
  const o = schema.orders;
  const [row] = await getDb().select().from(o).where(sql`${o.code} = ${code.toUpperCase()} and ${o.mobile} = ${mobile}`).limit(1);
  return row ?? null;
}
