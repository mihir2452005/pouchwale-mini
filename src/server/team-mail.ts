import "server-only";
import { headers } from "next/headers";
import { inr } from "@/lib/catalog";
import { getEmailConfig, sendEmail, type MailEvent } from "./integrations";
import { log } from "./errors";
import type { schema } from "./db";

/**
 * Emails to the team about new orders, sample kit and call-back requests, and artwork (Admin → Payments, OTP & email
 * says who gets them and which ones are on). Sent after the customer's answer, and never fails what the customer did.
 */

type Mail = { subject: string; text: string; replyTo?: string; attachments?: { filename: string; content: Buffer }[] };

/** A full link into the admin panel on this server (v1, where the admin lives), or null outside a request. */
export async function adminLink(path: string) {
  // On the internet, never build the link from the request: a visitor can send any Host / X-Forwarded-Host, and the
  // team would get an email pointing at a look-alike site. Use the admin's own address (ADMIN_URL, else Render's).
  const base = process.env.ADMIN_URL || process.env.RENDER_EXTERNAL_URL;
  if (base) return `${base.replace(/\/+$/, "")}${path}`;
  if (process.env.NODE_ENV === "production") return null;
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
    return host ? `${proto}://${host}${path}` : null;
  } catch {
    return null;
  }
}

/**
 * `mail` can be a function, so heavy work (reading artwork files) only happens when this kind of email is on. With
 * `plain`, an email whose attachments were refused is sent again as that one, without them.
 */
export async function tellTeam(event: MailEvent, mail: Mail | (() => Promise<{ mail: Mail; plain?: Mail }>)) {
  try {
    const cfg = await getEmailConfig({ event });
    if (!cfg) return;
    const made = typeof mail === "function" ? await mail() : { mail };
    mail = made.mail;
    let r = await sendEmail(cfg, mail);
    if (!r.ok && made.plain && mail.attachments?.length) {
      log("warn", "team email refused with its attachments, sending it without", { event, httpStatus: r.httpStatus, message: r.message });
      r = await sendEmail(cfg, made.plain);
    }
    if (!r.ok) log("warn", "team email not sent", { event, subject: mail.subject, httpStatus: r.httpStatus, message: r.message });
  } catch (err) {
    log("warn", "team email failed", { event, err: String(err) });
  }
}

type Order = typeof schema.orders.$inferSelect;
type Lead = typeof schema.leads.$inferSelect;

export const PAYMENT: Record<string, string> = {
  paid: "Paid online",
  demo_unpaid: "Not paid online (online payments are switched off)",
  pending: "Waiting for the online payment",
  failed: "Online payment failed",
};

/** A new order: sent when it is placed with payments off, or when its online payment comes in. */
export function orderMail(o: Order, link: string | null): Mail {
  const paid = o.paymentStatus === "paid";
  return {
    subject: `New order ${o.code}: ${inr(o.total)}, ${o.contactName}${paid ? " (paid)" : ""}`,
    text: [
      `New order ${o.code} on the website.`,
      "",
      `Customer: ${o.contactName}`,
      `Mobile:   ${o.mobile}`,
      `Address:  ${o.address}, ${o.city} ${o.pincode}`,
      ...(o.gstin ? [`GSTIN:    ${o.gstin}`] : []),
      "",
      "Designs:",
      ...o.items.map((it, i) => `${i + 1}. ${it.description}${(it.variants ?? 1) > 1 ? `, split into ${it.variants} variants` : ""}${it.artworkName ? ` (artwork: ${it.artworkName})` : ""}: ${inr(it.total)}`),
      "",
      `Subtotal ${inr(o.subtotal)} + GST ${inr(o.gst)} + shipping ${inr(o.shipping)} = ${inr(o.total)}`,
      `Payment:  ${PAYMENT[o.paymentStatus] ?? o.paymentStatus}${paid && o.razorpayPaymentId ? ` (Razorpay ${o.razorpayPaymentId})` : ""}`,
      "",
      link ? `Open the order: ${link}` : "Open it in the admin panel under Orders.",
    ].join("\n"),
  };
}

/** A free sample kit or call-back request. Replying to the email answers the customer when they gave an email. */
export function leadMail(l: Lead, link: string | null): Mail {
  const kit = l.kind === "sampleKit";
  return {
    subject: kit ? `Sample kit request ${l.ref}: ${l.name}` : `Call-back request ${l.ref}: ${l.name}`,
    replyTo: l.email ?? undefined,
    text: [
      kit ? `${l.name} asked for a free sample kit.` : `${l.name} asked for a call back.`,
      "",
      `Mobile:   ${l.phone}${l.phoneVerified ? " (verified by OTP)" : ""}`,
      ...(l.email ? [`Email:    ${l.email}`] : []),
      ...(l.address ? [`Address:  ${l.address}${l.pincode ? ` ${l.pincode}` : ""}`] : []),
      ...(l.product ? [`Interested in: ${l.product}`] : []),
      ...(!kit && l.topic ? [`Topic:    ${l.topic}`] : []),
      ...(l.message ? ["", "Message:", l.message] : []),
      "",
      `Reference: ${l.ref}`,
      link ? `Open the enquiries: ${link}` : "Open it in the admin panel under Enquiries.",
    ].join("\n"),
  };
}
