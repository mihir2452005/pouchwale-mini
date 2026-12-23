import "server-only";
import { and, eq } from "drizzle-orm";
import { inr } from "@/lib/catalog";
import { fillTokens } from "@/content/text";
import { getDb, hasDatabase, schema } from "./db";
import { getEmailConfig, sendEmail } from "./integrations";
import { getContent, getPricing, rulesOf } from "./site";
import { log } from "./errors";

/**
 * Emails to customers: "your order is confirmed", to the address they gave at checkout, and "we have your request"
 * for a free sample kit. Sent with the team's email settings (switches in Admin → Payments, OTP & email → Email
 * customers) and worded in Admin → Website content. Each one is logged with the customer messages.
 * Sent after the customer's answer, and never fails what the customer did.
 */

const accountLink = () => `${(process.env.LIVE_SITE_URL || process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000").trim().replace(/\/+$/, "")}/account`;

/** The order confirmation, once per order: called when an order is confirmed (paid, or placed with payments off). */
export async function mailOrderConfirmed(orderId: string) {
  try {
    if (!hasDatabase()) return;
    const db = getDb();
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    // no email to it, or an unpaid order whose mobile was never checked by OTP (anyone could type any address)
    if (!o?.email || (o.phoneVerified === false && o.paymentStatus !== "paid")) return;
    const cfg = await getEmailConfig({ event: "customerOrder" });
    if (!cfg) return;
    const m = schema.customerMessages;
    const [already] = await db.select({ id: m.id }).from(m)
      .where(and(eq(m.orderId, o.id), eq(m.channel, "email"), eq(m.event, "orderConfirmed"), eq(m.status, "sent"))).limit(1);
    if (already) return;

    const [content, pricing] = await Promise.all([getContent(), getPricing()]);
    const t = content.orderEmail;
    const vars = {
      name: o.contactName,
      order: o.code,
      items: o.items.map((it, i) => `${i + 1}. ${it.description}: ${inr(it.total)}`).join("\n"),
      total: inr(o.total),
      payment: o.paymentStatus === "paid" ? t.paid : t.unpaid,
      address: `${o.address}, ${o.city} ${o.pincode}`.replace(/\s+,/g, ","),
      link: accountLink(),
    };
    const fill = (s: string) => fillTokens(s, content, vars, rulesOf(pricing));
    const subject = fill(t.subject).replace(/\s+/g, " ").trim();
    // replies go to the team, not to the sending mailbox only
    const r = await sendEmail(cfg, { subject, text: fill(t.body), to: [o.email], replyTo: cfg.to[0] });
    await db.insert(m).values({
      orderId: o.id, channel: "email", event: "orderConfirmed", to: o.email, template: "Order confirmation email", params: [subject],
      status: r.ok ? "sent" : "failed", error: r.ok ? null : r.message.slice(0, 500),
    });
    if (!r.ok) log("warn", "order confirmation email not sent", { order: o.code, httpStatus: r.httpStatus, message: r.message });
  } catch (err) {
    log("warn", "order confirmation email failed", { orderId, err: String(err) });
  }
}

/** "We have your request", to someone who just asked for a free sample kit. */
export async function mailKitRequested(lead: typeof schema.leads.$inferSelect) {
  try {
    if (!lead.email) return;
    const cfg = await getEmailConfig({ event: "customerKit" });
    if (!cfg) return;
    // the mobile was not really checked (demo OTP), so anyone could type any address: only the team's own ones, for testing
    if (!lead.phoneVerified && !cfg.everyone.some(a => a.toLowerCase() === lead.email!.toLowerCase())) return;
    const [content, pricing, team] = await Promise.all([getContent(), getPricing(), getEmailConfig({ event: "sampleKit" })]);
    const t = content.kitEmail;
    const vars = {
      name: lead.name, ref: lead.ref, phone: lead.phone, product: lead.product ?? "",
      address: [lead.address, lead.pincode].filter(Boolean).join(" "),
    };
    const fill = (s: string) => fillTokens(s, content, vars, rulesOf(pricing));
    const subject = fill(t.subject).replace(/\s+/g, " ").trim();
    const r = await sendEmail(cfg, { subject, text: fill(t.body), to: [lead.email], replyTo: (team ?? cfg).to[0] });
    if (!r.ok) log("warn", "sample kit email not sent", { ref: lead.ref, httpStatus: r.httpStatus, message: r.message });
    await getDb().insert(schema.customerMessages).values({
      channel: "email", event: "sampleKit", to: lead.email, template: "Sample kit email", params: [lead.ref, subject],
      status: r.ok ? "sent" : "failed", error: r.ok ? null : r.message.slice(0, 500),
    });
  } catch (err) {
    log("warn", "sample kit email failed", { ref: lead.ref, err: String(err) });
  }
}
