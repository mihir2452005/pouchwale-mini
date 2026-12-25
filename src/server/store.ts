import "server-only";
import { and, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { getDb, hasDatabase, schema } from "./db";
import { shortRef } from "./crypto";
import { log } from "./errors";
import { tryAssignItemCodes } from "./item-codes";
import { priceFor, withoutShipping } from "@/lib/pricing";
import { piecesOf, variantsOf, type Config } from "@/lib/catalog";
import { namesFrom } from "@/content/text";
import { getContent, pricingForOrder } from "./site";
import type { FunnelEvent, OrderItem, PaymentStatus } from "./db/schema";

/** Storefront writes: customers, orders, enquiries (call-backs and sample kits) and anonymous funnel events. */

export type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type Source = "order" | "callback" | "sample_kit";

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
  /** false: the customer unticked "Send me order updates on WhatsApp" */
  whatsapp?: boolean;
};

/**
 * The same unpaid order from the same mobile in the last 10 minutes, if there is one. A retry (the customer pressing
 * Pay again after a slow answer, while the first try was still being saved) gets that order back instead of a second one.
 */
export async function findRecentSameOrder(input: OrderInput, paymentStatus: PaymentStatus) {
  const o = schema.orders;
  const rows = await getDb().select().from(o)
    .where(and(eq(o.mobile, input.mobile),
      // a payment that failed can be tried again on the same order: that order, not a second one
      paymentStatus === "pending" ? inArray(o.paymentStatus, ["pending", "failed"]) : eq(o.paymentStatus, paymentStatus), ne(o.status, "cancelled"), gt(o.placedAt, sql`now() - interval '10 minutes'`)))
    .orderBy(desc(o.placedAt)).limit(5);
  const key = (items: { product: string; finish: string; size: string; qty: number; variants?: number }[]) =>
    JSON.stringify(items.map(i => [i.product, i.finish, i.size, i.qty, variantsOf(i as Config)]));
  const want = key(input.items);
  // every detail the customer can change: a corrected city or email is a new order, not the old one with the typo
  return rows.find(r => r.contactName === input.name && r.address === input.address && r.pincode === input.pincode && r.city === input.city
    && (r.gstin ?? "") === (input.gst ?? "") && (r.email ?? "") === (input.email ?? "") && r.whatsappUpdates === (input.whatsapp !== false)
    && key(r.items) === want) ?? null;
}

/** Re-prices every line on the server, then stores the customer, the order and its first status event in one transaction. */
export async function createOrder(input: OrderInput, paymentStatus: PaymentStatus = "demo_unpaid", phoneChecked = true) {
  // the item wording the customer saw (Admin → Website content → Pouches, finishes & sizes)
  const [content, { dims, shippingPaise }] = await Promise.all([getContent(), pricingForOrder()]);
  const { describe } = namesFrom(content);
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

  return getDb().transaction(async tx => {
    const customerId = await upsertCustomer(tx, input.mobile, input.name, "order", input.email, phoneChecked);
    // retry on the rare clash of a random order number
    for (let attempt = 0; ; attempt++) {
      const code = shortRef("PWM");
      const inserted = await tx.insert(schema.orders).values({
        code, customerId, items: lines, itemCount: lines.length, pieces: lines.reduce((a, l) => a + piecesOf(l), 0),
        subtotal: sum("subtotal"), gst: sum("gst"), shipping, total: sum("total") + shipping,
        contactName: input.name, mobile: input.mobile, address: input.address, city: input.city, pincode: input.pincode,
        gstin: input.gst || null, email: input.email || null, acks: input.acks, paymentStatus, whatsappUpdates: input.whatsapp !== false, phoneVerified: phoneChecked,
      }).onConflictDoNothing({ target: schema.orders.code }).returning();
      if (inserted[0]) {
        await tx.insert(schema.orderEvents).values({ orderId: inserted[0].id, status: "placed",
          note: paymentStatus === "pending" ? "Placed on the website, waiting for the Razorpay payment" : "Placed on the website (demo, no payment taken)" });
        // an order to be paid online gets its item codes once it is paid (markOrderPaid)
        if (paymentStatus !== "pending") await tryAssignItemCodes(tx, inserted[0]);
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

/** The anonymous visitor cookie set by src/proxy.ts: a random id, never a name, number or IP. */
export const VISITOR_COOKIE = "pwm_vid";
export const isVisitorId = (v: string | undefined): v is string => !!v && /^[\w-]{8,64}$/.test(v);
export const deviceOf = (ua: string) => (/iPad|Tablet/i.test(ua) ? "tablet" : /Mobi|Android|iPhone/i.test(ua) ? "mobile" : "desktop");

/**
 * Records one funnel step. With `once`, a visitor is counted for that step at most once every 30 minutes,
 * so repeated price checks in the designer don't flood the table.
 */
export async function recordEvent(e: { type: FunnelEvent; visitorId: string; path: string; referrer?: string | null; device?: string | null }, once = false) {
  const db = getDb();
  if (!once) {
    await db.insert(schema.events).values({ ...e, referrer: e.referrer ?? null, device: e.device ?? null });
    return;
  }
  await db.execute(sql`
    insert into events (type, visitor_id, path, referrer, device)
    select ${e.type}, ${e.visitorId}, ${e.path}, ${e.referrer ?? null}, ${e.device ?? null}
    where not exists (select 1 from events where visitor_id = ${e.visitorId} and type = ${e.type} and created_at > now() - interval '30 minutes')`);
}

/** From a Server Function: counts a funnel step for the visitor making this request. Never throws. */
export async function trackStep(type: FunnelEvent, once = true) {
  if (!hasDatabase()) return;
  try {
    const visitorId = (await cookies()).get(VISITOR_COOKIE)?.value;
    if (!isVisitorId(visitorId)) return;
    const device = deviceOf((await headers()).get("user-agent") ?? "");
    await recordEvent({ type, visitorId, path: "/", device }, once);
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
  const [order] = await db.select({ id: o.id, status: o.status, paymentStatus: o.paymentStatus, courier: o.courier, awb: o.awb, placedAt: o.placedAt, dueAt: o.dispatchDueAt, guaranteed: o.dispatchGuaranteed })
    .from(o).where(sql`${o.code} = ${code.toUpperCase()} and ${o.mobile} = ${mobile}`).limit(1);
  if (!order) return null;
  const e = schema.orderEvents;
  const [approved] = await db.select({ at: e.createdAt }).from(e)
    .where(sql`${e.orderId} = ${order.id} and ${e.status} = 'artwork_approved'`).orderBy(e.createdAt).limit(1);
  return {
    status: order.status, paymentStatus: order.paymentStatus as string, courier: order.courier, awb: order.awb,
    approvedAt: (approved?.at.toISOString() ?? null) as string | null,
    // the dispatch date promised at approval and whether it is guaranteed (none on orders approved before these were saved)
    placedAt: order.placedAt.toISOString() as string | null, dispatchDueAt: (order.dueAt?.toISOString() ?? null) as string | null, guaranteed: order.guaranteed as boolean | null,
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
