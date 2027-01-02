import "server-only";
import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { getDb, schema } from "./db";
import { log } from "./errors";
import { getEmailConfig, TEAM_CHANNEL } from "./integrations";
import { leadMail, tellTeam } from "./team-mail";
import { mailKitRequested } from "./customer-mail";

/**
 * The sample kit is free; its shipping (Admin → Prices, GST included) is paid with Razorpay. The request is saved as
 * "pending" with its Razorpay order, and becomes "paid" the same way an order does (see payments.ts): by the checkout's
 * signed reply or by the webhook, whichever comes first. The team and the customer are emailed only then.
 */

const l = schema.leads;
export type Kit = typeof l.$inferSelect;
type Asked = { phone: string; name: string; email?: string; address?: string; pincode?: string; product?: string };

/**
 * The same request again: one still to be paid (the customer closed the payment window and came back), or one paid in the
 * last 10 minutes (the page was reloaded). That one is used, so nobody is charged twice.
 */
export async function findSameKit(d: Asked, amount: number) {
  const rows = await getDb().select().from(l)
    .where(and(eq(l.kind, "sampleKit"), eq(l.phone, d.phone), eq(l.amount, amount), inArray(l.paymentStatus, ["pending", "paid"]), ne(l.status, "cancelled"), gt(l.createdAt, sql`now() - interval '48 hours'`)))
    .orderBy(desc(l.createdAt)).limit(10);
  const same = rows.filter(r => r.name === d.name && (r.email ?? "") === (d.email ?? "") && r.address === d.address && r.pincode === d.pincode && (r.product ?? "") === (d.product ?? ""));
  return same.find(r => r.paymentStatus === "paid" && Date.now() - (r.paidAt?.getTime() ?? 0) < 10 * 60_000)
    ?? same.find(r => r.paymentStatus === "pending") ?? null;
}

/** Links a kit to its Razorpay order. Answers with the one to use: opened on two devices at the same moment, both use the first. */
export async function setKitRazorpayOrder(id: string, razorpayOrderId: string) {
  const [mine] = await getDb().update(l).set({ razorpayOrderId, updatedAt: new Date() }).where(and(eq(l.id, id), isNull(l.razorpayOrderId))).returning({ id: l.id });
  if (mine) return razorpayOrderId;
  return (await getDb().select({ id: l.razorpayOrderId }).from(l).where(eq(l.id, id)))[0]?.id ?? razorpayOrderId;
}

export async function findKitForPayment(ref: string, phone: string) {
  const [row] = await getDb().select().from(l).where(and(eq(l.ref, ref.toUpperCase()), eq(l.phone, phone), eq(l.kind, "sampleKit"))).limit(1);
  return row ?? null;
}

/** Marks the kit's shipping paid (once). Returns the request if this call changed it. A request cancelled for not being paid is new again. */
export async function markKitPaid(razorpayOrderId: string, paymentId: string) {
  const [row] = await getDb().update(l).set({ paymentStatus: "paid", razorpayPaymentId: paymentId, paidAt: sql`now()`, status: "new", updatedAt: new Date() })
    .where(and(eq(l.razorpayOrderId, razorpayOrderId), ne(l.paymentStatus, "paid"))).returning();
  return row ?? null;
}

/** The kit request a Razorpay order id belongs to, paid or not. */
export async function kitByRazorpayOrder(razorpayOrderId: string) {
  const [row] = await getDb().select({ ref: l.ref, amount: l.amount, paymentStatus: l.paymentStatus }).from(l).where(eq(l.razorpayOrderId, razorpayOrderId)).limit(1);
  return row ?? null;
}

/** The emails about a kit request that is ready to send: to the team, and to the customer. Run it in after(). */
export async function announceKit(kit: Kit, link: string | null) {
  const on = await kitEmailsOn().catch(() => null);
  if (on && (!on.team || !on.customer)) log("warn", "sample kit: an email is switched off (Admin → Payments, OTP & email, Team emails)", { ref: kit.ref, ...on });
  await Promise.all([tellTeam("sampleKit", leadMail(kit, link)), mailKitRequested(kit)]);
}

/** Whether the two kit emails are switched on: to the team, and to the customer. */
export async function kitEmailsOn() {
  const [team, customer] = await Promise.all([getEmailConfig({ event: "sampleKit" }), getEmailConfig({ event: "customerKit" })]);
  return { team: Boolean(team), customer: Boolean(customer) };
}

/** What became of the emails about these kit requests (Admin → Sample kits): "sent" or "failed", by reference. `posted`: the one that says the kit is on its way. */
export async function kitEmails(kits: Pick<Kit, "ref" | "kind" | "createdAt">[]) {
  const found = new Map<string, { team?: string; customer?: string; posted?: string }>();
  const refs = kits.filter(k => k.kind === "sampleKit");
  if (!refs.length) return found;
  const m = schema.customerMessages;
  const rows = await getDb().select({ event: m.event, channel: m.channel, status: m.status, template: m.template, params: m.params }).from(m)
    .where(and(inArray(m.event, ["sampleKit", "kitSent"]), inArray(m.channel, [TEAM_CHANNEL, "email"]), or(...refs.map(k => sql`${m.params}->>0 = ${k.ref} or position(${`${k.ref}:`} in ${m.template}) > 0`))))
    .orderBy(m.createdAt);
  for (const { ref } of refs) {
    const mine = rows.filter(r => (r.channel === TEAM_CHANNEL ? r.template?.includes(`${ref}:`) : r.params?.[0] === ref));
    found.set(ref, { team: mine.findLast(r => r.channel === TEAM_CHANNEL)?.status, customer: mine.findLast(r => r.channel === "email" && r.event === "sampleKit")?.status,
      posted: mine.findLast(r => r.event === "kitSent")?.status });
  }
  return found;
}
