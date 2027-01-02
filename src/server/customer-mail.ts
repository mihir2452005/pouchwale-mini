import "server-only";
import { and, desc, eq, inArray, like, sql } from "drizzle-orm";
import { fmtDate, inr, linePieces, variantsOf, type ShopRules } from "@/lib/catalog";
import { fillTokens, namesFrom } from "@/content/text";
import type { Content } from "@/content/registry";
import { CUSTOMER_EMAILS, customerSamples, isCustomerEmail, renderCustomerEmail, type CustomerEmailKey, type CustomerWording, type EmailFrame, type EmailKey } from "@/lib/customer-emails";
import { artworkForAdmin, currentBySlot, designsOf } from "./artwork";
import { getDb, hasDatabase, schema } from "./db";
import { getCustomerEmails, getEmailConfig, keepMail, sendEmail } from "./integrations";
import { notifyCustomer, type UpdateEvent } from "./whatsapp";
import { emailPicture, readyPictures } from "./email-picture";
import { addressOpen } from "@/lib/address";
import { getContent, getPricing, rulesOf } from "./site";
import { log } from "./errors";
import { kitPdf } from "./kit-pdf";
import { orderPdf } from "./order-pdf";

/**
 * Emails to customers: "your order is confirmed", to the address they gave at checkout, "we have your request" for a
 * free sample kit, and the updates as an order moves along. All are worded, drawn and switched on or off in Admin →
 * Customer emails. Sent with the team's email settings; each one is logged with the customer messages.
 * Sent after the customer's answer, and never fails what the customer did.
 */

const shopLink = () => (process.env.LIVE_SITE_URL || process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000").trim().replace(/\/+$/, "");
const accountLink = () => `${shopLink()}/account`;
/** Where an email's button goes. An order that was never paid is not in Your orders: its cart is in the shop. */
const linkFor = (k: CustomerEmailKey) => (k === "paymentFailed" ? shopLink() : accountLink());

type PdfOrder = Pick<typeof schema.orders.$inferSelect, "code" | "razorpayPaymentId" | "placedAt" | "contactName" | "mobile" | "address" | "city" | "pincode" | "gstin" | "items" | "subtotal" | "gst" | "shipping" | "total">;

/** The logo uploaded in the admin, when an email or PDF can hold it (PNG or JPEG); null: use the built-in one. */
async function uploadedLogo(content: Content) {
  if (!content.brand.logo) return null;
  const [custom] = await getDb().select({ data: schema.media.data }).from(schema.media)
    .where(and(eq(schema.media.id, content.brand.logo), inArray(schema.media.mime, ["image/png", "image/jpeg"]))).limit(1);
  return custom?.data ?? null;
}

const longDate = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/** What both order PDFs share: whose order it is, the logo and the colours (Admin → Order PDF). */
async function pdfFrame(o: Pick<PdfOrder, "code" | "contactName" | "mobile" | "address" | "city" | "pincode">, content: Content) {
  const c = content.orderPdf;
  return {
    code: o.code, link: accountLink(), company: content.brand.legal, logo: await uploadedLogo(content), tag: content.brand.tag,
    colors: { background: c.colorBackground, top: c.colorTop, table: c.colorTable, accent: c.colorAccent },
    name: o.contactName, mobile: `+91 ${o.mobile}`, address: `${o.address}, ${o.city} ${o.pincode}`.replace(/\s+,/g, ","),
  };
}

/** The line under a pouch's name: size, measurements and finish. */
function measures(it: PdfOrder["items"][number], content: Content, rules: ShopRules) {
  const names = namesFrom(content);
  // orders from before sizes were recorded have no measurements
  return it.dims ? fillTokens(content.orderPdf.detail, content, { size: names.size(it.size), finish: names.finish(it.finish).name, ...it.dims }, rules) : `${names.size(it.size)}, ${names.finish(it.finish).name}`;
}

type Approval = { approvedAt: Date; dispatchDueAt: Date | null; /** the approved files of each design */ files: { slot: number; name: string }[] };

/** The artwork approved PDF (Admin → Order PDF → Artwork approved PDF): one line per design with its files. It shows no prices. */
export async function approvalPdf(o: PdfOrder, a: Approval, content: Content, rules: ShopRules) {
  const fill = (s: string, vars?: Record<string, string | number>) => fillTokens(s, content, vars, rules);
  const t = content.artworkPdf, names = namesFrom(content);
  const designs = designsOf(o.items);
  return orderPdf({
    ...await pdfFrame(o, content), gstin: null,
    date: longDate(a.approvedAt), paymentId: a.dispatchDueAt ? longDate(a.dispatchDueAt) : "",
    items: designs.map(d => {
      const files = a.files.filter(f => f.slot === d.slot).map(f => f.name).join(", ");
      return {
        name: names.product(d.product).name,
        detail: [measures(o.items[d.line], content, rules), files && fill(t.files, { files })].filter(Boolean).join("\n"),
        pieces: names.pcs(d.qty), designs: d.of > 1 ? fill(t.variant, { n: d.variant, total: d.of }) : "", rate: "", amount: "",
      };
    }),
    sums: [[t.orderedOn, longDate(o.placedAt)], [t.designs, String(designs.length)]],
    total: designs.reduce((n, d) => n + d.qty, 0).toLocaleString("en-IN"),
    text: {
      ...t, date: t.approvedOn, payment: t.dispatchBy, rate: "", amount: "", gstin: "", page: content.orderPdf.page,
      note: fill(t.note), steps: t.steps.map(s => ({ title: fill(s.title), body: fill(s.body) })),
    },
  });
}

/** The approval PDF of a real order, or null when its artwork is not approved (now) or the PDF can't be made: the email goes without it. */
async function approvalOf(o: typeof schema.orders.$inferSelect) {
  if (["placed", "artwork_pending", "cancelled"].includes(o.status)) return null;
  try {
    const e = schema.orderEvents;
    const [[approved], sent, proofs, content, pricing] = await Promise.all([
      getDb().select({ at: e.createdAt }).from(e).where(and(eq(e.orderId, o.id), eq(e.status, "artwork_approved"), like(e.note, "Artwork approved%"))).orderBy(desc(e.id)).limit(1),
      artworkForAdmin(o.id), artworkForAdmin(o.id, "proof"), getContent(), getPricing(),
    ]);
    if (!approved) return null;
    // what the customer approved: our print version (orders from before those existed: their own files)
    const current = currentBySlot(proofs.length ? proofs : sent);
    return await approvalPdf(o, { approvedAt: approved.at, dispatchDueAt: o.dispatchDueAt, files: designsOf(o.items).flatMap(d => current(d.slot)) }, content, rulesOf(pricing));
  } catch (err) {
    log("warn", "artwork approved PDF not made, the email goes without it", { order: o.code, err: String(err) });
    return null;
  }
}

/** A made-up paid order with this many pouches: previews and samples never show a real customer. */
export function sampleOrder(count: number) {
  const items = Array.from({ length: count }, (_, i) => {
    const [product, finish, size, qty, variants, perPiece, dims] = ([
      ["standup-zipper", "matte", "m", 1000, 1, 840, { w: 160, h: 240, g: 90 }],
      ["standup", "gloss", "s", 500, 2, 1120, { w: 120, h: 180, g: 70 }],
    ] as const)[i % 2];
    const subtotal = perPiece * qty * variants, gst = Math.round(subtotal * 0.18 / 100) * 100;
    return { product, finish, size, qty, variants, perPiece, dims, description: "", subtotal, gst, shipping: 0, total: subtotal + gst };
  });
  const sum = (k: "subtotal" | "gst" | "total") => items.reduce((a, i) => a + i[k], 0);
  return {
    code: "ORD-0000", razorpayPaymentId: "pay_SAMPLE00000000", placedAt: new Date(), contactName: "Sample Customer", mobile: "9800000000",
    address: "12 Sample Street, Navrangpura", city: "Ahmedabad", pincode: "380009", gstin: "24ABCDE1234F1Z5",
    items, subtotal: sum("subtotal"), gst: sum("gst"), shipping: 0, total: sum("total"),
  };
}

export function sampleApprovalPdf(count: number, content: Content, rules: ShopRules) {
  const o = sampleOrder(count);
  const files = designsOf(o.items).flatMap(d => [{ slot: d.slot, name: `design-${d.slot}-front.pdf` }, { slot: d.slot, name: `design-${d.slot}-back.pdf` }]);
  return approvalPdf(o, { approvedAt: new Date(), dispatchDueAt: new Date(Date.now() + 12 * 86_400_000), files }, content, rules);
}

/** The confirmation PDF of a paid order, worded and coloured in Admin → Order PDF. */
export async function confirmationPdf(o: PdfOrder, content: Content, rules: ShopRules) {
  const fill = (s: string, vars?: Record<string, string | number>) => fillTokens(s, content, vars, rules);
  const t = content.orderPdf;
  const names = namesFrom(content);
  const designsLine = (it: (typeof o.items)[number]) => {
    const n = variantsOf(it);
    return n === 1 ? t.designOne : fill(t.designMany, { n, each: Math.round(linePieces(it) / n).toLocaleString("en-IN") });
  };
  return orderPdf({
    ...await pdfFrame(o, content), paymentId: o.razorpayPaymentId ?? "", date: longDate(o.placedAt), gstin: o.gstin,
    items: o.items.map(it => ({
      name: names.product(it.product).name, detail: measures(it, content, rules),
      pieces: names.pcs(linePieces(it)), designs: designsLine(it), rate: inr(it.perPiece), amount: inr(it.subtotal),
    })),
    sums: [[t.subtotal, inr(o.subtotal)], [t.gst, inr(o.gst)], [t.shipping, o.shipping ? inr(o.shipping) : t.free]],
    total: inr(o.total),
    text: { ...t, note: fill(t.note), steps: t.steps.map(s => ({ title: fill(s.title), body: fill(s.body) })) },
  });
}

export type PdfKit = Pick<typeof schema.leads.$inferSelect, "ref" | "createdAt" | "name" | "phone" | "address" | "pincode" | "product" | "amount" | "paymentStatus">;

/** A made-up sample kit request: with free shipping (1), or with its shipping paid (2). */
export const sampleKit = (kind: number, shipping: number) => ({
  ref: "DG-KIT-0000", createdAt: new Date(), name: "Sample Customer", phone: "9800000000", address: "12 Sample Street, Navrangpura, Ahmedabad", pincode: "380009",
  product: "Coffee beans", ...(kind === 1 ? { amount: null, paymentStatus: null } : { amount: shipping || 9900, paymentStatus: "paid" as const }),
});

/** The PDF of a sample kit request, worded and coloured in Admin → Sample kit PDF. */
export async function sampleKitPdf(l: PdfKit, content: Content, rules: ShopRules) {
  const t = content.kitPdf;
  const fill = (s: string) => fillTokens(s, content, {}, rules);
  const parts = (list: { title: string; body: string }[]) => list.map(s => ({ title: fill(s.title), body: fill(s.body) }));
  const shipping = l.amount ? inr(l.amount) : t.free;
  return kitPdf({
    facts: [[t.ref, l.ref], [t.date, longDate(l.createdAt)], [t.product, l.product ?? ""]],
    name: l.name, address: [l.address, l.pincode].filter(Boolean).join(" "), mobile: `+91 ${l.phone}`,
    kit: parts(content.sampleKit.kit),
    sums: [[t.kitLine, t.free], [t.shipping, shipping]],
    totalLabel: l.amount && l.paymentStatus === "paid" ? t.totalPaid : t.total, total: shipping,
    link: accountLink().replace(/account$/, "#order"), company: content.brand.legal, logo: await uploadedLogo(content), tag: content.brand.tag,
    colors: { background: t.colorBackground, top: t.colorTop, cards: t.colorCards, accent: t.colorAccent },
    text: { ...t, headline: fill(t.headline), note: fill(t.note), steps: parts(t.steps) },
  });
}

type Sent = { ok: true } | { ok: false; error: string };
const no = (error: string): Sent => ({ ok: false, error });
const NO_EMAIL = "This order has no email address: the customer did not give one at checkout.";
const EMAILS_OFF = "Emails are switched off in Admin → Payments, OTP & email.";
const UNCHECKED = "The mobile on this order was not checked by OTP and it is not paid, so the email address may not be the customer's.";
const FAILED = "Something went wrong while sending.";

/** An unpaid order whose mobile was never checked by OTP: anyone could have typed any address. */
const unchecked = (o: typeof schema.orders.$inferSelect) => o.phoneVerified === false && o.paymentStatus !== "paid";

/**
 * The order confirmation, once per order: called when an order is confirmed (paid, or placed with payments off).
 * `force` (an admin pressing Send) sends it again, even when it is not ticked.
 */
export async function mailOrderConfirmed(orderId: string, { force = false, actorId = null as string | null } = {}): Promise<Sent> {
  try {
    if (!hasDatabase()) return no("No database here.");
    const db = getDb();
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    if (!o?.email) return no(NO_EMAIL);
    if (unchecked(o)) return no(UNCHECKED);
    const cfg = await getEmailConfig(force ? {} : { event: "customerOrder" });
    if (!cfg) return no(EMAILS_OFF);
    const m = schema.customerMessages;
    const [already] = await db.select({ id: m.id }).from(m)
      .where(and(eq(m.orderId, o.id), eq(m.channel, "email"), eq(m.event, "orderConfirmed"), eq(m.status, "sent"))).limit(1);
    if (already && !force) return no("Already sent.");

    const [content, pricing, { emails }] = await Promise.all([getContent(), getPricing(), getCustomerEmails({ fresh: false })]);
    const rules = rulesOf(pricing), paid = o.paymentStatus === "paid", saved = emails.orderConfirmed;
    // the PDF and "Paid" are for paid orders only
    const pdf = paid ? await confirmationPdf(o, content, rules).catch(err => {
      log("warn", "order confirmation PDF not made, the email goes without it", { order: o.code, err: String(err) });
      return null;
    }) : null;
    const w = paid ? saved : { ...saved, picture: { ...saved.picture, line1: "Your order", line2: "is confirmed", badge: "" } };
    // with the sum below it, each pouch is shown without GST and shipping
    const priceOf = (it: typeof o.items[number]) => (w.text.includes("{sums}") ? it.subtotal : it.total);
    const { r, subject, mail } = await deliver(cfg, "orderConfirmed", w, {
      name: o.contactName, order: o.code, total: inr(o.total), link: accountLink(),
      items: o.items.map((it, i) => `${i + 1}. ${it.description}: ${inr(priceOf(it))}`).join("\n"),
      sums: `Subtotal ${inr(o.subtotal)} + GST ${inr(o.gst)} + shipping ${inr(o.shipping)} = ${inr(o.total)}`,
      payment: capital(paid ? content.orderEmail.paid : content.orderEmail.unpaid), address: `${o.address}, ${o.city} ${o.pincode}`.replace(/\s+,/g, ","),
      days: fillTokens("{days}", content, {}, rules), pdf: pdf ? content.orderEmail.pdf : "",
    }, o.email, { paid, pdf: pdf && { filename: `Pouchwale-Mini-${o.code}.pdf`, content: pdf } });
    const [line] = await db.insert(m).values({
      orderId: o.id, channel: "email", event: "orderConfirmed", to: o.email, template: "Order confirmation email", params: [subject], actorId,
      status: r.ok ? "sent" : "failed", error: r.ok ? null : r.message.slice(0, 500),
    }).returning({ id: m.id });
    // an admin who pressed Send sees that it failed; nobody sees the others, so those are tried again
    if (!r.ok && !force) await keepMail(line.id, [o.email], mail);
    if (!r.ok) log("warn", "order confirmation email not sent", { order: o.code, httpStatus: r.httpStatus, message: r.message });
    return r.ok ? r : no(r.message);
  } catch (err) {
    log("warn", "order confirmation email failed", { orderId, err: String(err) });
    return no(FAILED);
  }
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const approvalFile = (order: string, content: Buffer): MailFile => ({ filename: `Artwork-approved-${order}.pdf`, content });

/** The parts of the email that are the same whatever happened: link and order steps. */
export function emailFrame(content: Content, rules: ShopRules): Omit<EmailFrame, "picture"> {
  const s = content.tracking.stages;
  // paid, artwork approved, in production, dispatched (the quality check in between is not a status)
  return { link: accountLink(), steps: [s[0], s[1], s[2], s[4]].map(x => fillTokens(x.title, content, {}, rules)) };
}

type MailFile = { filename: string; content: Buffer };

/** The logo on the moving pictures: the one uploaded in the admin, or null for ours. */
async function pictureLogo(content: Content) {
  const data = await uploadedLogo(content);
  return data && { id: content.brand.logo!, data };
}

/** Draws the moving pictures of all emails ahead, so the first email does not wait for its own. Never throws. */
export async function drawEmailPictures() {
  try {
    const [{ emails }, content] = await Promise.all([getCustomerEmails(), getContent()]);
    await readyPictures(Object.values(emails).map(e => e.picture), await pictureLogo(content));
  } catch (err) { log("warn", "email pictures not drawn ahead", { err: String(err) }); }
}

/** Sends one finished email to `to` with the wording given. */
async function deliver(cfg: NonNullable<Awaited<ReturnType<typeof getEmailConfig>>>, k: EmailKey, w: CustomerWording, values: Record<string, string>, to: string, { prefix = "", paid = true, pdf = null as MailFile | null, replyTo = cfg.to[0] } = {}) {
  const [content, pricing] = await Promise.all([getContent(), getPricing()]);
  const picture = await emailPicture(w.picture, await pictureLogo(content));
  // the first step is "Payment received": an unpaid order shows no steps
  const frame = emailFrame(content, rulesOf(pricing));
  const made = renderCustomerEmail(k, w, values, { ...frame, link: values.link, picture: picture && "cid:picture", steps: paid ? frame.steps : [] });
  const subject = `${prefix}${made.subject}`;
  const mail = {
    // replies go to the team, not to the sending mailbox only
    subject, text: made.text, html: made.html, replyTo,
    attachments: [...(picture ? [{ filename: "pouchwale-mini.gif", content: picture, cid: "picture" }] : []), ...(pdf ? [pdf] : [])],
  };
  return { r: await sendEmail(cfg, { ...mail, to: [to] }), subject, mail };
}

/** An order update by email (Admin → Customer emails says which are on and what they say). Never throws: the result is logged on the order. */
async function mailUpdate(k: CustomerEmailKey, orderId: string, extra: Record<string, string>, { force = false, actorId = null as string | null, file = null as MailFile | null }): Promise<Sent> {
  try {
    if (!hasDatabase()) return no("No database here.");
    const [cfg, { emails }] = await Promise.all([getEmailConfig(), getCustomerEmails({ fresh: false })]);
    if (!cfg) return no(EMAILS_OFF);
    if (!force && !emails[k].on) return no("off");
    const db = getDb();
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    if (!o?.email) return no(NO_EMAIL);
    if (unchecked(o)) return no(UNCHECKED);
    // sent again from the order page: what the first one said is read back from the order
    if (k === "artworkChanges" && !extra.note) {
      if (!o.artworkFeedback) return no("No changes are being asked for on this order.");
      extra = { note: o.artworkFeedback };
    }
    if (k === "artworkReminder") extra = { note: o.artworkFeedback ?? "" };
    if (k === "cancelled" && !extra.note) {
      const e = schema.orderEvents;
      const [last] = await db.select({ note: e.note }).from(e).where(and(eq(e.orderId, o.id), eq(e.status, "cancelled")))
        // money that comes in or goes back later is noted under the same status: the reason is in the team's own line
        .orderBy(sql`${e.note} like 'Cancelled by the team: %' desc`, desc(e.id)).limit(1);
      if (o.status !== "cancelled") return no("This order is not cancelled.");
      extra = { note: (last?.note ?? "").replace(/^Cancelled by the team: /, "") };
    }
    if (k === "paymentRequest" && !extra.amount) {
      const p = schema.paymentRequests;
      const [req] = await db.select({ amount: p.amount, reason: p.reason }).from(p).where(and(eq(p.orderId, o.id), eq(p.status, "open"))).orderBy(desc(p.createdAt)).limit(1);
      if (!req) return no("There is no unpaid payment request on this order.");
      extra = { amount: inr(req.amount), reason: req.reason };
    }
    const values = {
      name: o.contactName, order: o.code, total: inr(o.total), link: linkFor(k),
      items: o.items.map((it, i) => `${i + 1}. ${it.description}: ${inr(it.total)}`).join("\n"),
      address: `${o.address}, ${o.city} ${o.pincode}`.replace(/\s+,/g, ","),
      courier: o.courier ?? "", awb: o.awb ?? "", dispatchBy: o.dispatchDueAt ? fmtDate(o.dispatchDueAt) : "", ...extra,
    };
    const approval = k === "artworkApproved" && emails[k].pdf ? await approvalOf(o) : null;
    const pdf = file ?? (approval && approvalFile(o.code, approval));
    const { r, subject, mail } = await deliver(cfg, k, emails[k], values, o.email, { paid: o.paymentStatus === "paid", pdf });
    const [line] = await db.insert(schema.customerMessages).values({
      orderId: o.id, channel: "email", event: k, to: o.email, template: `${CUSTOMER_EMAILS[k].label} email`, params: [subject], actorId,
      status: r.ok ? "sent" : "failed", error: r.ok ? null : r.message.slice(0, 500),
    }).returning({ id: schema.customerMessages.id });
    if (!r.ok && !force) await keepMail(line.id, [o.email], mail);
    if (!r.ok) log("warn", "customer update email not sent", { event: k, order: o.code, httpStatus: r.httpStatus, message: r.message });
    return r.ok ? r : no(r.message);
  } catch (err) {
    log("warn", "customer update email failed", { event: k, orderId, err: String(err) });
    return no(FAILED);
  }
}

/** Tells the customer what happened to their order: on WhatsApp and by email, each only if it is switched on for that moment. */
export async function tellCustomer(event: CustomerEmailKey & UpdateEvent, orderId: string, extra: Record<string, string> = {}, { actorId = null as string | null } = {}) {
  await Promise.all([notifyCustomer(event, orderId, extra, { actorId }), mailUpdate(event, orderId, extra, { actorId })]);
}

/** The updates that go by email only (WhatsApp has no message for them). */
export const mailCustomer = (event: Exclude<CustomerEmailKey, UpdateEvent>, orderId: string, extra: Record<string, string> = {}) => mailUpdate(event, orderId, extra, {});

/** An approved invoice or credit note, with its PDF. The answer says why when it did not go out. */
export async function mailInvoice(kind: "invoice" | "creditNote", orderId: string, extra: Record<string, string>, file: MailFile, { force = false, actorId = null as string | null } = {}): Promise<Sent> {
  const r = await mailUpdate(kind, orderId, extra, { force, actorId, file });
  return r.ok || r.error !== "off" ? r : no(`The ${kind === "invoice" ? "invoice" : "credit note"} email is not ticked in Admin → Customer emails.`);
}

/**
 * Confirms a new delivery address by email (there is no WhatsApp message for it). Only for an order the customer knows
 * is placed and that is still on its way to them: not a checkout waiting for its payment, nor one delivered or cancelled.
 */
export async function mailAddressChanged(o: Pick<typeof schema.orders.$inferSelect, "id" | "status" | "paymentStatus">, oldAddress: string, { actorId = null as string | null } = {}) {
  if (o.paymentStatus !== "paid" && o.paymentStatus !== "demo_unpaid") return;
  if (!addressOpen(o.status) && o.status !== "dispatched") return;
  await mailUpdate("addressChanged", o.id, { oldAddress }, { actorId });
}

/** An admin pressing "Send by email" on an order: goes out even when that email is not ticked. */
export const mailCustomerNow = (event: UpdateEvent, orderId: string, actorId: string) =>
  (isCustomerEmail(event) ? mailUpdate(event, orderId, {}, { force: true, actorId }) : mailOrderConfirmed(orderId, { force: true, actorId }));

/** One saved email with sample details, to the admin who asked for it. */
export async function mailSample(k: EmailKey, to: string): Promise<Sent> {
  const [cfg, { emails }] = await Promise.all([getEmailConfig({ requireEnabled: false }), getCustomerEmails()]);
  if (!cfg) return no("Set up the sending mailbox in Payments, OTP & email first.");
  const [content, rules] = [await getContent(), rulesOf(await getPricing())];
  const file = async (filename: string, made: Promise<Buffer>) => ({ filename, content: await made });
  const pdf = k === "artworkApproved" && emails[k].pdf ? approvalFile("ORD-0001", await sampleApprovalPdf(1, content, rules))
    : k === "orderConfirmed" ? await file("Pouchwale-Mini-ORD-0001.pdf", confirmationPdf(sampleOrder(1), content, rules))
    : k === "kitRequested" ? await file("Pouchwale-Mini-Sample-Kit-DG-KIT-0001.pdf", sampleKitPdf(sampleKit(1, 0), content, rules)) : null;
  const link = k === "orderConfirmed" || k === "kitRequested" ? accountLink() : linkFor(k);
  const { r } = await deliver(cfg, k, emails[k], { ...customerSamples(k), link }, to, { prefix: "Sample: ", pdf });
  return r.ok ? r : no(`Not sent. ${r.message}`);
}

type Lead = typeof schema.leads.$inferSelect;

/** The mobile was not really checked (demo OTP), so anyone could type any address: only the team's own ones, for testing. */
const uncheckedKit = (lead: Lead, cfg: NonNullable<Awaited<ReturnType<typeof getEmailConfig>>>) =>
  !lead.phoneVerified && lead.paymentStatus !== "paid" && !cfg.everyone.some(a => a.toLowerCase() === lead.email?.toLowerCase());

/** "Your sample kit is on its way", with the courier and tracking number (worded in Admin → Customer emails). Never throws. */
export async function mailKitSent(leadId: string, actorId: string) {
  try {
    const [cfg, { emails }] = await Promise.all([getEmailConfig(), getCustomerEmails({ fresh: false })]);
    if (!cfg || !emails.kitSent.on) return;
    const [lead] = await getDb().select().from(schema.leads).where(eq(schema.leads.id, leadId)).limit(1);
    if (!lead?.email || uncheckedKit(lead, cfg)) return;
    const values = {
      name: lead.name, ref: lead.ref, items: lead.topic ?? "Free sample kit", courier: lead.courier ?? "", awb: lead.awb ?? "",
      address: [lead.address, lead.pincode].filter(Boolean).join(" "), link: linkFor("kitSent"),
    };
    const { r, subject, mail } = await deliver(cfg, "kitSent", emails.kitSent, values, lead.email, { paid: false });
    const [line] = await getDb().insert(schema.customerMessages).values({
      channel: "email", event: "kitSent", to: lead.email, template: `${CUSTOMER_EMAILS.kitSent.label} email`, params: [lead.ref, subject], actorId,
      status: r.ok ? "sent" : "failed", error: r.ok ? null : r.message.slice(0, 500),
    }).returning({ id: schema.customerMessages.id });
    if (!r.ok) {
      await keepMail(line.id, [lead.email], mail);
      log("warn", "sample kit sent email not sent", { ref: lead.ref, httpStatus: r.httpStatus, message: r.message });
    }
  } catch (err) {
    log("warn", "sample kit sent email failed", { leadId, err: String(err) });
  }
}

/** "We have your request", to someone who just asked for a free sample kit. */
export async function mailKitRequested(lead: typeof schema.leads.$inferSelect) {
  try {
    if (!lead.email) return;
    const cfg = await getEmailConfig({ event: "customerKit" });
    if (!cfg) return;
    if (uncheckedKit(lead, cfg)) return;
    const [content, pricing, team, { emails }] = await Promise.all([getContent(), getPricing(), getEmailConfig({ event: "sampleKit" }), getCustomerEmails({ fresh: false })]);
    const pdf = await sampleKitPdf(lead, content, rulesOf(pricing)).catch(err => {
      log("warn", "sample kit PDF not made, the email goes without it", { ref: lead.ref, err: String(err) });
      return null;
    });
    const { r, subject, mail } = await deliver(cfg, "kitRequested", emails.kitRequested, {
      name: lead.name, ref: lead.ref, phone: lead.phone, product: lead.product ?? "", items: "Free sample kit", link: accountLink(),
      address: [lead.address, lead.pincode].filter(Boolean).join(" "), pdf: pdf ? content.kitEmail.pdf : "",
      shipping: lead.amount ? `${inr(lead.amount)}, ${lead.paymentStatus === "paid" ? content.orderEmail.paid : content.orderEmail.unpaid}` : content.orderPdf.free,
    }, lead.email, { paid: false, replyTo: team?.to[0], pdf: pdf && { filename: `Pouchwale-Mini-Sample-Kit-${lead.ref}.pdf`, content: pdf } });
    if (!r.ok) log("warn", "sample kit email not sent", { ref: lead.ref, httpStatus: r.httpStatus, message: r.message });
    const [line] = await getDb().insert(schema.customerMessages).values({
      channel: "email", event: "sampleKit", to: lead.email, template: "Sample kit email", params: [lead.ref, subject],
      status: r.ok ? "sent" : "failed", error: r.ok ? null : r.message.slice(0, 500),
    }).returning({ id: schema.customerMessages.id });
    if (!r.ok) await keepMail(line.id, [lead.email], mail);
  } catch (err) {
    log("warn", "sample kit email failed", { ref: lead.ref, err: String(err) });
  }
}
