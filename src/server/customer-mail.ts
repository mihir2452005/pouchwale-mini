import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { inr, linePieces, variantsOf, type ShopRules } from "@/lib/catalog";
import { fillTokens, namesFrom } from "@/content/text";
import type { Content } from "@/content/registry";
import { getDb, hasDatabase, schema } from "./db";
import { getEmailConfig, sendEmail } from "./integrations";
import { getContent, getPricing, rulesOf } from "./site";
import { log } from "./errors";
import { orderPdf } from "./order-pdf";

/**
 * Emails to customers: "your order is confirmed", to the address they gave at checkout, and "we have your request"
 * for a free sample kit. Sent with the team's email settings (switches in Admin → Payments, OTP & email → Email
 * customers) and worded in Admin → Website content. Each one is logged with the customer messages.
 * Sent after the customer's answer, and never fails what the customer did.
 */

const accountLink = () => `${(process.env.LIVE_SITE_URL || process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000").trim().replace(/\/+$/, "")}/account`;

type PdfOrder = Pick<typeof schema.orders.$inferSelect, "code" | "razorpayPaymentId" | "placedAt" | "contactName" | "mobile" | "address" | "city" | "pincode" | "gstin" | "items" | "subtotal" | "gst" | "shipping" | "total">;

/** The confirmation PDF of a paid order, worded and coloured in Admin → Order PDF. */
export async function confirmationPdf(o: PdfOrder, content: Content, rules: ShopRules) {
  const fill = (s: string, vars?: Record<string, string | number>) => fillTokens(s, content, vars, rules);
  const t = content.orderPdf;
  const names = namesFrom(content);
  const designsLine = (it: (typeof o.items)[number]) => {
    const n = variantsOf(it);
    return n === 1 ? t.designOne : fill(t.designMany, { n, each: Math.round(linePieces(it) / n).toLocaleString("en-IN") });
  };
  // an uploaded logo when the PDF can hold it (PNG or JPEG), else the built-in wordmark
  const [custom] = content.brand.logo
    ? await getDb().select({ data: schema.media.data }).from(schema.media)
      .where(and(eq(schema.media.id, content.brand.logo), inArray(schema.media.mime, ["image/png", "image/jpeg"]))).limit(1)
    : [];
  return orderPdf({
    code: o.code, paymentId: o.razorpayPaymentId ?? "", link: accountLink(), company: content.brand.legal, logo: custom?.data ?? null, tag: content.brand.tag,
    colors: { background: t.colorBackground, top: t.colorTop, table: t.colorTable, accent: t.colorAccent },
    date: o.placedAt.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }),
    name: o.contactName, mobile: `+91 ${o.mobile}`, address: `${o.address}, ${o.city} ${o.pincode}`.replace(/\s+,/g, ","), gstin: o.gstin,
    items: o.items.map(it => ({
      name: names.product(it.product).name,
      // orders from before sizes were recorded have no measurements
      detail: it.dims ? fill(t.detail, { size: names.size(it.size), finish: names.finish(it.finish).name, ...it.dims }) : `${names.size(it.size)}, ${names.finish(it.finish).name}`,
      pieces: names.pcs(linePieces(it)), designs: designsLine(it), rate: inr(it.perPiece), amount: inr(it.subtotal),
    })),
    sums: [[t.subtotal, inr(o.subtotal)], [t.gst, inr(o.gst)], [t.shipping, o.shipping ? inr(o.shipping) : t.free]],
    total: inr(o.total),
    text: { ...t, note: fill(t.note), steps: t.steps.map(s => ({ title: fill(s.title), body: fill(s.body) })) },
  });
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The words of an email under the animated header (a picture inside the email, so nothing loads from elsewhere). */
const withHeader = (body: string, alt: string) => `<!doctype html><html><body style="margin:0;padding:16px;background:#ffffff">
<div style="max-width:600px;margin:0 auto;font:500 16px/1.5 Mulish,Arial,sans-serif;color:#111111">
<img src="cid:order-confirmed" width="600" alt="${escapeHtml(alt)}" style="display:block;width:100%;height:auto;border:0">
<p style="margin:24px 0">${escapeHtml(body).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" style="color:#111111;font-weight:800">${u}</a>`).replace(/\n/g, "<br>")}</p>
</div></body></html>`;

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
    const rules = rulesOf(pricing);
    // paid orders get the PDF and the animated header; the others the plain email, as nothing is paid yet
    const paid = o.paymentStatus === "paid";
    const [pdf, header] = paid ? await Promise.all([
      confirmationPdf(o, content, rules).catch(err => {
        log("warn", "order confirmation PDF not made, the email goes without it", { order: o.code, err: String(err) });
        return null;
      }),
      readFile(join(process.cwd(), "assets/pdf/order-confirmed.gif")).catch(() => null),
    ]) : [null, null];
    const fill = (s: string) => fillTokens(s, content, { ...vars, pdf: pdf ? t.pdf : "" }, rules);
    const subject = fill(t.subject).replace(/\s+/g, " ").trim();
    const text = fill(t.body).replace(/\n{3,}/g, "\n\n");
    // replies go to the team, not to the sending mailbox only
    const r = await sendEmail(cfg, {
      subject, text, to: [o.email], replyTo: cfg.to[0], ...(header && { html: withHeader(text, subject) }),
      attachments: [
        ...(header ? [{ filename: "order-confirmed.gif", content: header, cid: "order-confirmed" }] : []),
        ...(pdf ? [{ filename: `Pouchwale-Mini-${o.code}.pdf`, content: pdf }] : []),
      ],
    });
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
    if (!lead.phoneVerified && lead.paymentStatus !== "paid" && !cfg.everyone.some(a => a.toLowerCase() === lead.email!.toLowerCase())) return;
    const [content, pricing, team] = await Promise.all([getContent(), getPricing(), getEmailConfig({ event: "sampleKit" })]);
    const t = content.kitEmail;
    const vars = {
      name: lead.name, ref: lead.ref, phone: lead.phone, product: lead.product ?? "",
      address: [lead.address, lead.pincode].filter(Boolean).join(" "),
      shipping: lead.amount ? `${inr(lead.amount)}, ${lead.paymentStatus === "paid" ? content.orderEmail.paid : content.orderEmail.unpaid}` : content.orderPdf.free,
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
