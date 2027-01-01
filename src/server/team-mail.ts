import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { headers } from "next/headers";
import { inr } from "@/lib/catalog";
import { TEAM_CHANNEL, getEmailConfig, keepMail, sendEmail, teamWording, type MailEvent } from "./integrations";
import { fillWording, type Worded } from "@/lib/team-emails";
import { teamEmailHtml, teamEmailKind } from "@/lib/team-email-html";
import { log } from "./errors";
import { codedItemsOf } from "./item-codes";
import { shortCodes } from "@/lib/item-code";
import { getDb, schema } from "./db";

/**
 * Emails to the team about new orders, sample kit and call-back requests, and artwork (Admin → Team emails
 * says who gets which, and what the order and artwork ones say). Sent after the customer's answer, and never fails what the customer did.
 */

type Mail = { subject: string; text: string; replyTo?: string; attachments?: { filename: string; content: Buffer; cid?: string }[] };

type People = string | undefined | (string | undefined)[];
const listOf = (p: People) => [p].flat().filter((a): a is string => !!a);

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

/** The email with the team's look around its words. When that can't be made, the words go out without it. `base`: where the links in it go. */
export async function teamLook<M extends Mail>(mail: M, event: MailEvent | "login", base?: string): Promise<M & { html?: string }> {
  try {
    const [logo, admin] = await Promise.all([readFile(join(process.cwd(), "public/brand/logo-email.png")), base ?? adminLink("/admin")]);
    return { ...mail, html: teamEmailHtml(mail, teamEmailKind(event), "cid:logo", admin), attachments: [{ filename: "logo.png", content: logo, cid: "logo" }, ...(mail.attachments ?? [])] };
  } catch (err) {
    log("warn", "team email sent as plain text", { subject: mail.subject, err: String(err) });
    return mail;
  }
}

/**
 * `mail` can be a function, so heavy work (reading artwork files) only happens when this kind of email is on. With
 * `plain`, an email whose attachments were refused is sent again as that one, without them.
 * `people`: others besides those chosen for this kind of email, or only them. They get it even when nobody is chosen.
 * `not`: who is left out, e.g. because another email told them.
 */
export async function tellTeam(event: MailEvent, mail: Mail | (() => Promise<{ mail: Mail; plain?: Mail }>), orderId: string | null = null, people: { only?: People; also?: People; not?: People } = {}): Promise<{ ok: boolean; message: string }> {
  try {
    const chosen = people.only ? null : await getEmailConfig({ event });
    const extra = listOf(people.only ?? people.also);
    const found = chosen ?? (extra.length ? await getEmailConfig() : null);
    const seen = new Set(listOf(people.not).map(a => a.toLowerCase()));
    const to = [...(chosen?.to ?? []), ...extra].filter(a => !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase()));
    const cfg = found && { ...found, to };
    if (!cfg || !to.length) return { ok: false, message: "Nobody gets this email yet, or emails are switched off (Admin → Team emails)." };
    const made = typeof mail === "function" ? await mail() : { mail };
    mail = await teamLook(made.mail, event);
    const plain = made.plain && await teamLook(made.plain, event);
    let r = await sendEmail(cfg, mail);
    if (!r.ok && plain && made.mail.attachments?.length) {
      log("warn", "team email refused with its attachments, sending it without", { event, httpStatus: r.httpStatus, message: r.message });
      r = await sendEmail(cfg, plain);
    }
    // listed on the order and in Admin → Team emails, so an email that doesn't go out is seen
    const [line] = await getDb().insert(schema.customerMessages).values({
      orderId, channel: TEAM_CHANNEL, event, to: cfg.to.join(", "), template: mail.subject.slice(0, 300), status: r.ok ? "sent" : "failed", error: r.ok ? null : r.message.slice(0, 500),
    }).returning({ id: schema.customerMessages.id });
    if (!r.ok) await keepMail(line.id, cfg.to, plain ?? mail);
    if (!r.ok) log("warn", "team email not sent", { event, subject: mail.subject, httpStatus: r.httpStatus, message: r.message });
    return r.ok ? { ok: true, message: `Sent to ${cfg.to.join(", ")}.` } : { ok: false, message: `Not sent yet, it is tried again in a few minutes. ${r.message}` };
  } catch (err) {
    log("warn", "team email failed", { event, err: String(err) });
    return { ok: false, message: "Not sent. Something went wrong while sending." };
  }
}

type Order = typeof schema.orders.$inferSelect;
type Lead = typeof schema.leads.$inferSelect;

const PAYMENT: Record<string, string> = {
  paid: "Paid online",
  demo_unpaid: "Not paid online (online payments are switched off)",
  pending: "Waiting for the online payment",
  failed: "Online payment failed",
};

/** The details an order email can use (Admin → Team emails). */
function orderDetails(o: Order, link: string | null): Record<string, string> {
  return {
    order: o.code, name: o.contactName, mobile: o.mobile, address: `${o.address}, ${o.city} ${o.pincode}`, gstin: o.gstin ?? "",
    designs: o.items.map((it, i) => `${i + 1}. ${it.description}${(it.variants ?? 1) > 1 ? `, split into ${it.variants} variants` : ""}${it.artworkName ? ` (artwork: ${it.artworkName})` : ""}: ${inr(it.total)}`).join("\n"),
    total: inr(o.total), amounts: `Subtotal ${inr(o.subtotal)} + GST ${inr(o.gst)} + shipping ${inr(o.shipping)} = ${inr(o.total)}`,
    payment: `${PAYMENT[o.paymentStatus] ?? o.paymentStatus}${o.paymentStatus === "paid" && o.razorpayPaymentId ? ` (Razorpay ${o.razorpayPaymentId})` : ""}`,
    paid: o.paymentStatus === "paid" ? "paid" : "not paid", link: link ?? "",
  };
}

/** The order or artwork email in the admin's wording. */
export async function wordedMail(kind: Worded, o: Order, link: string | null, extra: Record<string, string> = {}) {
  const codes = (await codedItemsOf(o)).filter(d => d.code);
  return fillWording(await teamWording(kind), {
    ...orderDetails(o, link), itemcodes: codes.map(d => `${d.code}: ${d.label}`).join("\n"),
    codes: shortCodes(codes.map(d => d.code!)), pouches: o.pieces.toLocaleString("en-IN"), ...extra,
  });
}

/** A new order: sent when it is placed with payments off, or when its online payment comes in. */
export async function tellTeamOrder(o: Order, link: string | null) {
  await tellTeam("orders", async () => ({ mail: await wordedMail("orders", o, link) }), o.id);
}

/** The customer changed the delivery address in Your orders: goes to whoever gets the new order emails. */
export function addressMail(o: Order, from: string, link: string | null): Mail {
  return {
    subject: `New delivery address: order ${o.code}, ${o.contactName}`,
    text: [
      `${o.contactName} changed the delivery address of order ${o.code}. Send it to the new address.`,
      "",
      `New address: ${o.address}, ${o.city} ${o.pincode}`,
      `Old address: ${from}`,
      `Mobile: ${o.mobile}`,
      "",
      link ? `Open the order: ${link}` : "Open it in the admin panel under Orders.",
    ].join("\n"),
  };
}

/** The customer paid an extra amount the team asked for: goes to whoever gets the new order emails. */
export function extraPaidMail(o: Order, p: { code: string; amount: number; reason: string; razorpayPaymentId: string | null }, link: string | null): Mail {
  return {
    subject: `Extra payment received: ${inr(p.amount)}, order ${o.code}, ${o.contactName}`,
    text: [
      `${o.contactName} paid the extra amount for order ${o.code}.`,
      "",
      `Amount: ${inr(p.amount)}`,
      `For: ${p.reason}`,
      `Payment: ${p.code}${p.razorpayPaymentId ? ` (Razorpay ${p.razorpayPaymentId})` : ""}`,
      `Mobile: ${o.mobile}`,
      "",
      link ? `Open the order: ${link}` : "Open it in the admin panel under Orders.",
    ].join("\n"),
  };
}

/** The team cancelled an order: goes to whoever gets the new order emails. */
export function cancelledMail(o: Order, reason: string, by: string, link: string | null): Mail {
  return {
    subject: `Order cancelled: ${o.code}, ${o.contactName}`,
    text: [
      `Order ${o.code} from ${o.contactName} is cancelled. Stop any work on it.`,
      "",
      `Reason: ${reason}`,
      `Cancelled by: ${by}`,
      `Total: ${inr(o.total)}`,
      o.paymentStatus === "paid" ? "The customer has paid. The refund is not automatic: send it from the Razorpay dashboard." : `Payment: ${PAYMENT[o.paymentStatus] ?? o.paymentStatus}`,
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
      ...(l.amount ? [`Shipping: ${inr(l.amount)}, ${(PAYMENT[l.paymentStatus ?? ""] ?? "not paid").toLowerCase()}${l.razorpayPaymentId ? ` (Razorpay ${l.razorpayPaymentId})` : ""}`] : []),
      ...(!kit && l.topic ? [`Topic:    ${l.topic}`] : []),
      ...(l.message ? ["", "Message:", l.message.replace(/\n\s*\n/g, "\n")] : []),
      "",
      `Reference: ${l.ref}`,
      link ? `Open the enquiries: ${link}` : "Open it in the admin panel under Enquiries.",
    ].join("\n"),
  };
}
