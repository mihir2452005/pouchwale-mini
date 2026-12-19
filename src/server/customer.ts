import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, hasDatabase, schema } from "./db";
import { openToken, signToken } from "./secrets";
import { bridgeContext } from "./bridge";
import { getOtpConfig, getPaymentConfig } from "./integrations";
import { demoLoginAllowed } from "./otp";
import type { OrderItem, OrderStatus, PaymentRequestStatus, PaymentStatus } from "./db/schema";
import { artworkStates, type ArtworkState } from "./artwork";

/**
 * Customer login for "Your orders" (the person button on the shop). The customer proves their mobile with an OTP;
 * the session is a signed, httpOnly cookie holding only that mobile, valid 30 days. Everything shown is looked up
 * by the mobile the orders were placed with, so a customer only ever sees their own orders.
 */

export const CUSTOMER_COOKIE = "pwm_customer";
const PURPOSE = "customer-session";
const DAYS = 30;

export async function startCustomerSession(mobile: string) {
  const token = signToken(PURPOSE, { m: mobile }, DAYS * 86400);
  const bridge = bridgeContext();
  if (bridge) { bridge.setCustomer = token; return; } // the live website stores it as its own cookie
  (await cookies()).set(CUSTOMER_COOKIE, token, CUSTOMER_COOKIE_OPTIONS);
}

export const CUSTOMER_COOKIE_OPTIONS = {
  httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: DAYS * 86400,
} as const;

export async function endCustomerSession() {
  const bridge = bridgeContext();
  if (bridge) { bridge.setCustomer = ""; return; }
  (await cookies()).delete(CUSTOMER_COOKIE);
}

/** The signed-in customer's mobile, or null. */
export const getCustomerMobile = cache(async () => {
  if (!hasDatabase()) return null;
  const bridge = bridgeContext();
  const token = bridge ? bridge.customer : (await cookies()).get(CUSTOMER_COOKIE)?.value;
  const m = openToken<{ m: string }>(PURPOSE, token)?.m;
  return m && /^[6-9]\d{9}$/.test(m) ? m : null;
});

export type CustomerRequest = {
  code: string; amount: number; reason: string; extraPieces: number | null; status: PaymentRequestStatus; paidAt: string | null; createdAt: string;
};
export type CustomerOrder = {
  code: string; placedAt: string; status: OrderStatus; paymentStatus: PaymentStatus; items: OrderItem[];
  subtotal: number; gst: number; shipping: number; total: number; pieces: number;
  contactName: string; address: string; city: string; pincode: string; gstin: string | null;
  courier: string | null; awb: string | null; approvedAt: string | null; paidAt: string | null;
  /** set at artwork approval: dispatch by this moment, and whether it is guaranteed */
  dispatchDueAt: string | null; guaranteed: boolean | null;
  requests: CustomerRequest[];
  artwork: ArtworkState;
};

/** Every order placed with this mobile, newest first, with tracking and any extra payments asked for. */
export async function getCustomerOrders(mobile: string): Promise<{ name: string | null; orders: CustomerOrder[] }> {
  const db = getDb();
  const o = schema.orders;
  const rows = await db.select().from(o).where(eq(o.mobile, mobile)).orderBy(desc(o.placedAt)).limit(200);
  if (!rows.length) {
    const [c] = await db.select({ name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.mobile, mobile)).limit(1);
    return { name: c?.name ?? null, orders: [] };
  }
  const ids = rows.map(r => r.id);
  const e = schema.orderEvents, r = schema.paymentRequests;
  const [approvals, requests, artwork] = await Promise.all([
    db.select({ orderId: e.orderId, at: sql<Date>`min(${e.createdAt})` }).from(e)
      .where(and(inArray(e.orderId, ids), eq(e.status, "artwork_approved"))).groupBy(e.orderId),
    db.select().from(r).where(and(inArray(r.orderId, ids), inArray(r.status, ["open", "paid"]))).orderBy(r.createdAt),
    artworkStates(rows),
  ]);
  const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
  return {
    name: rows[0].contactName,
    orders: rows.map(x => ({
      code: x.code, placedAt: x.placedAt.toISOString(), status: x.status, paymentStatus: x.paymentStatus, items: x.items,
      subtotal: x.subtotal, gst: x.gst, shipping: x.shipping, total: x.total, pieces: x.pieces,
      contactName: x.contactName, address: x.address, city: x.city, pincode: x.pincode, gstin: x.gstin,
      courier: x.courier, awb: x.awb, paidAt: iso(x.paidAt),
      approvedAt: iso(approvals.find(a => a.orderId === x.id)?.at),
      dispatchDueAt: iso(x.dispatchDueAt), guaranteed: x.dispatchGuaranteed,
      requests: requests.filter(q => q.orderId === x.id).map(q => ({
        code: q.code, amount: q.amount, reason: q.reason, extraPieces: q.extraPieces, status: q.status,
        paidAt: iso(q.paidAt), createdAt: q.createdAt.toISOString(),
      })),
      artwork: artwork.get(x.id)!,
    })),
  };
}

/* ---------- payment requests ---------- */

/** A short code customers and admins can read out: "PAY-" + 6 characters. */
export const newRequestCode = () => "PAY-" + randomBytes(4).toString("base64url").replace(/[-_]/g, "").slice(0, 6).toUpperCase().padEnd(6, "X");

/** An open request that belongs to this mobile, with its order. */
export async function findRequestForCustomer(code: string, mobile: string) {
  const r = schema.paymentRequests, o = schema.orders;
  const [row] = await getDb().select({ request: r, order: { id: o.id, code: o.code, mobile: o.mobile, contactName: o.contactName, status: o.status } })
    .from(r).innerJoin(o, eq(r.orderId, o.id))
    .where(and(eq(r.code, code.toUpperCase()), eq(o.mobile, mobile))).limit(1);
  return row ?? null;
}

/** Marks a request paid (once), with a note in the order's history. Returns it if this call changed it. */
export async function markRequestPaid(razorpayOrderId: string, paymentId: string, via: "checkout" | "webhook") {
  return getDb().transaction(async tx => {
    const r = schema.paymentRequests;
    const [req] = await tx.update(r).set({ status: "paid", razorpayPaymentId: paymentId, paidAt: sql`now()`, updatedAt: new Date() })
      .where(and(eq(r.razorpayOrderId, razorpayOrderId), eq(r.status, "open"))).returning();
    if (!req) return null;
    const [order] = await tx.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, req.orderId));
    await tx.insert(schema.orderEvents).values({
      orderId: req.orderId, status: order?.status ?? "placed",
      note: `Extra payment ${req.code} received: Razorpay ${paymentId} (confirmed by ${via})`,
    });
    return req;
  });
}

/** Everything the Your orders page needs: the sign-in box, or the signed-in customer's orders. */
export async function accountView(): Promise<
  | { signedIn: false; open: boolean }
  | { signedIn: true; mobile: string; name: string | null; orders: CustomerOrder[]; payOn: boolean }
> {
  const mobile = await getCustomerMobile();
  if (!mobile) return { signedIn: false, open: Boolean(await getOtpConfig()) || demoLoginAllowed() };
  const [{ name, orders }, pay] = await Promise.all([getCustomerOrders(mobile), getPaymentConfig()]);
  return { signedIn: true, mobile, name, orders, payOn: Boolean(pay) };
}
