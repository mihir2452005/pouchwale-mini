import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { and, desc, eq, exists, inArray, isNull, ne, not, notInArray, or, sql } from "drizzle-orm";
import { getDb, hasDatabase, schema } from "./db";
import { openToken, signToken } from "./secrets";
import { bridgeContext } from "./bridge";
import { clientInfo } from "./auth";
import { getPaymentConfig } from "./integrations";
import { alertPayment } from "./payment-alerts";
import { demoLoginAllowed, shopOtpConfig } from "./otp";
import type { OrderItem, OrderStatus, PaymentRequestStatus, PaymentStatus } from "./db/schema";
import { ADDRESS_CHANGED, addressOpen } from "@/lib/address";
import { artworkStates, type ArtworkState } from "./artwork";
import type { InvoiceKind } from "@/lib/invoice";
import { waitsForIrn } from "./invoices";
import { customerChats } from "./chat";
import { hasCode } from "./order-code";
import { inr } from "@/lib/catalog";
import type { OrderTimer } from "@/lib/holidays";
import { getCalendar, timerOf } from "./order-timer";
import type { Tx } from "./store";

/**
 * Customer login for "Your orders" (the person button on the shop). The customer proves their mobile with an OTP;
 * the login is a row in customer_sessions, and the httpOnly cookie is a signed token naming that row and the mobile,
 * valid 30 days. A login counts only while its row is there, unexpired and not ended, so the customer's own Log out
 * and the team's "Sign out everywhere" (Admin → Customers) end it at once, on the live website too. Everything shown
 * is looked up by the mobile the orders were placed with, so a customer only ever sees their own orders.
 */

export const CUSTOMER_COOKIE = "pwm_customer";
const PURPOSE = "customer-session";
const DAYS = 30;
type SessionToken = { m: string; s: string };

export async function startCustomerSession(mobile: string) {
  const { ip, userAgent } = await clientInfo();
  const [row] = await getDb().insert(schema.customerSessions)
    .values({ mobile, ip, userAgent, expiresAt: new Date(Date.now() + DAYS * 864e5) })
    .returning({ id: schema.customerSessions.id });
  const token = signToken(PURPOSE, { m: mobile, s: row.id } satisfies SessionToken, DAYS * 86400);
  const bridge = bridgeContext();
  if (bridge) { bridge.setCustomer = token; return; } // the live website stores it as its own cookie
  (await cookies()).set(CUSTOMER_COOKIE, token, CUSTOMER_COOKIE_OPTIONS);
}

export const CUSTOMER_COOKIE_OPTIONS = {
  httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: DAYS * 86400,
} as const;

async function currentToken() {
  const bridge = bridgeContext();
  const token = bridge ? bridge.customer : (await cookies()).get(CUSTOMER_COOKIE)?.value;
  const t = openToken<SessionToken>(PURPOSE, token);
  // tokens from before sessions were stored carry no session id: they no longer count
  return t && /^[6-9]\d{9}$/.test(t.m) && /^[0-9a-f-]{36}$/.test(t.s ?? "") ? t : null;
}

/** Log out: ends this login's session row and clears the cookie. */
export async function endCustomerSession() {
  const t = hasDatabase() ? await currentToken() : null;
  if (t) {
    const cs = schema.customerSessions;
    await getDb().update(cs).set({ revokedAt: sql`now()` }).where(and(eq(cs.id, t.s), isNull(cs.revokedAt)));
  }
  const bridge = bridgeContext();
  if (bridge) { bridge.setCustomer = ""; return; }
  (await cookies()).delete(CUSTOMER_COOKIE);
}

/** The signed-in customer's mobile, or null: the token must be intact and its session still open. */
export const getCustomerMobile = cache(async () => {
  if (!hasDatabase()) return null;
  const t = await currentToken();
  if (!t) return null;
  const cs = schema.customerSessions;
  const [row] = await getDb().select({ lastSeenAt: cs.lastSeenAt }).from(cs)
    .where(and(eq(cs.id, t.s), eq(cs.mobile, t.m), isNull(cs.revokedAt), sql`${cs.expiresAt} > now()`)).limit(1);
  if (!row) return null;
  if (Date.now() - row.lastSeenAt.getTime() > 10 * 60_000) {
    await getDb().update(cs).set({ lastSeenAt: sql`now()` }).where(eq(cs.id, t.s));
  }
  return t.m;
});

/** The open logins of one mobile, newest first (Admin → Customers). */
export async function customerSessionsOf(mobile: string) {
  const cs = schema.customerSessions;
  return getDb().select({ id: cs.id, createdAt: cs.createdAt, lastSeenAt: cs.lastSeenAt, ip: cs.ip, userAgent: cs.userAgent })
    .from(cs).where(and(eq(cs.mobile, mobile), isNull(cs.revokedAt), sql`${cs.expiresAt} > now()`))
    .orderBy(desc(cs.lastSeenAt)).limit(50);
}

/** Ends every open login of one mobile. Returns how many were ended. */
export async function endAllCustomerSessions(mobile: string, adminId: string) {
  const cs = schema.customerSessions;
  const rows = await getDb().update(cs).set({ revokedAt: sql`now()`, revokedBy: adminId })
    .where(and(eq(cs.mobile, mobile), isNull(cs.revokedAt))).returning({ id: cs.id });
  return rows.length;
}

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
  /** while the order is being made: stopped or changed by the team, and the holidays not counted */
  timer: OrderTimer | null;
  /** approved the old way: the tracker has a quality check step */
  quality: boolean;
  requests: CustomerRequest[];
  artwork: ArtworkState;
  /** approved invoices and credit notes, to download */
  invoices: { id: string; kind: InvoiceKind; number: string; total: number }[];
  /** the chat with the team and, once one is chosen, the designer; null until the order is paid */
  chat: { designer: string | null; unread: number } | null;
};

/**
 * The orders a customer sees in Your orders. Left out: cancelled orders, and checkouts that were started but never paid
 * (the same ones housekeeping closes after 48 hours). An unpaid order stays when the team sent a payment request on it,
 * so the customer can pay it. Everything stays in Admin → Orders.
 */
const shownToCustomer = () => {
  const o = schema.orders, r = schema.paymentRequests;
  return and(ne(o.status, "cancelled"), or(
    ne(o.status, "placed"),
    notInArray(o.paymentStatus, ["pending", "failed"]),
    exists(getDb().select({ id: r.id }).from(r).where(and(eq(r.orderId, o.id), inArray(r.status, ["open", "paid"])))),
  ));
};

/** The customer's real orders with this mobile (see shownToCustomer), newest first, with tracking and any extra payments asked for. */
export async function getCustomerOrders(mobile: string): Promise<{ name: string | null; orders: CustomerOrder[] }> {
  const db = getDb();
  const o = schema.orders;
  const rows = await db.select().from(o).where(and(eq(o.mobile, mobile), shownToCustomer())).orderBy(desc(o.placedAt)).limit(200);
  if (!rows.length) {
    const [c] = await db.select({ name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.mobile, mobile)).limit(1);
    return { name: c?.name ?? null, orders: [] };
  }
  const ids = rows.map(r => r.id);
  const e = schema.orderEvents, r = schema.paymentRequests, v = schema.invoices;
  const [approvals, requests, artwork, invoices, chats, calendar] = await Promise.all([
    db.select({ orderId: e.orderId, at: sql<Date>`min(${e.createdAt})` }).from(e)
      .where(and(inArray(e.orderId, ids), eq(e.status, "artwork_approved"))).groupBy(e.orderId),
    db.select().from(r).where(and(inArray(r.orderId, ids), inArray(r.status, ["open", "paid"]))).orderBy(r.createdAt),
    artworkStates(rows),
    db.select({ orderId: v.orderId, id: v.id, kind: v.kind, number: v.number, total: v.total }).from(v).where(and(inArray(v.orderId, ids), eq(v.status, "approved"), not(waitsForIrn))).orderBy(v.issuedAt),
    customerChats(rows),
    getCalendar(),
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
      dispatchDueAt: iso(x.dispatchDueAt), guaranteed: x.dispatchGuaranteed, timer: timerOf(x, approvals.find(a => a.orderId === x.id)?.at, calendar), quality: !!x.autoQualityAt || x.status === "quality_check",
      requests: requests.filter(q => q.orderId === x.id).map(q => ({
        code: q.code, amount: q.amount, reason: q.reason, extraPieces: q.extraPieces, status: q.status,
        paidAt: iso(q.paidAt), createdAt: q.createdAt.toISOString(),
      })),
      artwork: artwork.get(x.id)!,
      invoices: invoices.filter(i => i.orderId === x.id).map(({ id, kind, number, total }) => ({ id, kind, number: number!, total })),
      chat: chats.get(x.id) ?? null,
    })),
  };
}

export type SavedDetails = { name: string; email: string; address: string; city: string; pincode: string; gst: string };

/**
 * The delivery details this mobile ordered with before, latest first and each once, for checkout to fill in. Orders
 * whose mobile was never checked and never paid are left out: someone else may have typed the number.
 * Only call it for a mobile the visitor has just proved is theirs (mobileFromLoginProof).
 */
export async function savedDetailsOf(mobile: string): Promise<SavedDetails[]> {
  const o = schema.orders;
  const rows = await getDb().select({ name: o.contactName, email: o.email, address: o.address, city: o.city, pincode: o.pincode, gst: o.gstin })
    .from(o).where(and(eq(o.mobile, mobile), or(eq(o.phoneVerified, true), shownToCustomer()))).orderBy(desc(o.placedAt)).limit(50);
  const seen = new Map<string, SavedDetails>();
  for (const r of rows) {
    const key = [r.name, r.address, r.city, r.pincode, r.gst ?? ""].join("|").toLowerCase().replace(/[\s,.]+/g, " ");
    if (!seen.has(key)) seen.set(key, { ...r, email: r.email ?? "", gst: r.gst ?? "" });
  }
  return [...seen.values()].slice(0, 6);
}
/**
 * Changes where an order goes, for the customer it belongs to, until it is dispatched. The order is locked while it is
 * checked, so a change can't slip in while the team marks it dispatched. Null: not theirs, or no longer open for it.
 */
export async function setDeliveryAddress(code: string, mobile: string, to: { address: string; city: string; pincode: string }) {
  const o = schema.orders;
  return getDb().transaction(async tx => {
    const [before] = await tx.select().from(o).where(and(hasCode(code), eq(o.mobile, mobile))).limit(1).for("update");
    if (!before || !addressOpen(before.status)) return null;
    if (before.address === to.address && before.city === to.city && before.pincode === to.pincode) return { order: before, before, from: null };
    const [order] = await tx.update(o).set({ ...to, updatedAt: new Date() }).where(eq(o.id, before.id)).returning();
    const from = addressLine(before);
    await tx.insert(schema.orderEvents).values({ orderId: order.id, status: order.status, note: `${ADDRESS_CHANGED}. Before: ${from}. Now: ${addressLine(order)}` });
    return { order, before, from };
  });
}
export const addressLine = (a: { address: string; city: string; pincode: string }) => `${a.address.replace(/\s+/g, " ")}, ${a.city} ${a.pincode}`;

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
  let withdrawn = false;
  let orderPaid: typeof schema.orders.$inferSelect | null = null;
  const paid = await getDb().transaction(async tx => {
    const r = schema.paymentRequests;
    const [req] = await tx.update(r).set({ status: "paid", razorpayPaymentId: paymentId, paidAt: sql`now()`, updatedAt: new Date() })
      .where(and(eq(r.razorpayOrderId, razorpayOrderId), eq(r.status, "open"))).returning();
    if (!req) {
      // paid after the team withdrew it (or cancelled its order): the money still came in, so record it loudly
      const [late] = await tx.update(r).set({ status: "paid", razorpayPaymentId: paymentId, paidAt: sql`now()`, updatedAt: new Date() })
        .where(and(eq(r.razorpayOrderId, razorpayOrderId), sql`${r.status} not in ('open', 'paid')`)).returning();
      if (!late) return null;
      withdrawn = true;
      const [o] = await tx.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, late.orderId));
      await tx.insert(schema.orderEvents).values({
        orderId: late.orderId, status: o?.status ?? "placed",
        note: `Extra payment ${late.code} received: Razorpay ${paymentId} (confirmed by ${via}), but it had been withdrawn: check it, then refund or keep`,
      });
      return late;
    }
    const [order] = await tx.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, req.orderId)).for("update");
    await tx.insert(schema.orderEvents).values({
      orderId: req.orderId, status: order?.status ?? "placed",
      note: `Extra payment ${req.code} received: Razorpay ${paymentId} (confirmed by ${via})`,
    });
    orderPaid = await paysForOrder(tx, req.orderId, paymentId);
    return req;
  });
  if (withdrawn) alertPayment("late", { razorpayOrderId, paymentId, reason: "The extra payment had been withdrawn" });
  return paid && { ...paid, withdrawn, orderPaid };
}

/** An order whose checkout was never paid is paid once its payment requests make up its total. Returns it when that just happened. */
async function paysForOrder(tx: Tx, orderId: string, paymentId: string) {
  const o = schema.orders, r = schema.paymentRequests;
  const [order] = await tx.select().from(o).where(eq(o.id, orderId));
  if (!order || order.status === "cancelled" || !["pending", "failed"].includes(order.paymentStatus)) return null;
  const mine = and(eq(r.orderId, orderId), eq(r.status, "paid"));
  const [{ sum }] = await tx.select({ sum: sql<number>`coalesce(sum(${r.amount}), 0)::float8` }).from(r).where(mine);
  if (sum !== order.total) {
    await tx.insert(schema.orderEvents).values({ orderId, status: order.status, note: `The order itself is still not paid: ${inr(sum)} of ${inr(order.total)} has come in through payment requests` });
    return null;
  }
  await tx.update(r).set({ forOrder: true }).where(mine);
  const [paid] = await tx.update(o).set({ paymentStatus: "paid", razorpayPaymentId: paymentId, paidAt: sql`now()`, updatedAt: new Date() }).where(eq(o.id, orderId)).returning();
  await tx.insert(schema.orderEvents).values({ orderId, status: order.status, note: "The order is now paid in full, through its payment request" });
  return paid;
}

/** Everything the Your orders page needs: the sign-in box, or the signed-in customer's orders. */
export async function accountView(): Promise<
  | { signedIn: false; open: boolean }
  | { signedIn: true; mobile: string; name: string | null; orders: CustomerOrder[]; payOn: boolean }
> {
  const mobile = await getCustomerMobile();
  if (!mobile) return { signedIn: false, open: Boolean(await shopOtpConfig()) || demoLoginAllowed() };
  const [{ name, orders }, pay] = await Promise.all([getCustomerOrders(mobile), getPaymentConfig()]);
  return { signedIn: true, mobile, name, orders, payOn: Boolean(pay) };
}
