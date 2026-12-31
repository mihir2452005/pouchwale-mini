import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, hasDatabase, schema } from "./db";
import { badRequest, log } from "./errors";
import { OTHERS_KEPT, mergeForm, oneAtATime } from "./merge";
import { decryptSecret, encryptSecret, hasSettingsSecret, isPlainStored, lastFour, openStored, sealStored } from "./secrets";
import { inr, fmtDate } from "@/lib/catalog";

/**
 * Customer updates on WhatsApp (Admin → Customer updates), sent with Meta's WhatsApp Cloud API using templates the
 * business has had approved in Meta. Everything is set in the admin: the keys, which moments send a message, and for
 * each one the template name, its language and what fills each {{1}}, {{2}}… (or each named parameter).
 *
 * Messages go out after the admin's or customer's action has finished and never fail it. Each one is logged in
 * `customer_messages` (shown on the order), and Meta's delivery reports (delivered, read, failed) update that log
 * through POST /api/v1/whatsapp/webhook.
 *
 * Stored in `settings` under "whatsapp"; the access token and app secret are encrypted (see secrets.ts).
 */

/** The moments that can send an update. New ones: add a line here and a call to notifyCustomer() where it happens. */
export const UPDATE_EVENTS = {
  orderConfirmed: { label: "Order confirmed", when: "The order is placed (online orders: once the payment is verified)." },
  artworkReceived: { label: "Artwork received", when: "The customer has sent all the artwork for the order." },
  artworkChanges: { label: "Artwork needs changes", when: "The team asks the customer for a new file ({note} is what to change)." },
  artworkToApprove: { label: "Design ready to approve", when: "The designer has sent the print design of every variant for the customer to approve." },
  artworkApproved: { label: "Artwork approved", when: "The customer has approved every variant ({dispatchBy} is the dispatch date promised)." },
  inProduction: { label: "In production", when: "The first stage of production is done." },
  dispatched: { label: "Dispatched", when: "The order is moved to Dispatched ({courier} and {awb} are filled from the order)." },
  delivered: { label: "Delivered", when: "The order is moved to Delivered." },
  cancelled: { label: "Order cancelled", when: "The team cancels the order ({note} is the reason)." },
  paymentRequest: { label: "Payment request", when: "The team asks the customer to pay an extra amount ({amount} and {reason})." },
} as const;
export type UpdateEvent = keyof typeof UPDATE_EVENTS;
export const UPDATE_EVENT_KEYS = Object.keys(UPDATE_EVENTS) as UpdateEvent[];
export const isUpdateEvent = (v: unknown): v is UpdateEvent => typeof v === "string" && v in UPDATE_EVENTS;

/** What can go into a template's parameters. Anything else in curly braces is sent as written. */
export const UPDATE_VARIABLES: Record<string, string> = {
  name: "Customer's name or brand name",
  order: "Order number, e.g. PWM-123456",
  total: "Order total, e.g. ₹6,844",
  items: "What was ordered, e.g. Stand-Up · Medium · Matte · 1,000 pouches",
  status: "This moment's name (as set above)",
  link: "Link to Your orders on the website",
  courier: "Courier name",
  awb: "Tracking (AWB) number",
  dispatchBy: "Dispatch date promised",
  amount: "Amount asked for (payment request)",
  reason: "What the payment is for (payment request)",
  note: "The team's note (artwork changes, cancellation)",
};

type EventSetting = {
  on: boolean;
  /** what {status} says, and how the moment is named in the order's message log */
  label: string;
  /** the template's name exactly as approved in Meta, e.g. order_confirmed */
  template: string;
  /** the template's language code in Meta, e.g. en, en_US, hi */
  language: string;
  /** one parameter per line, in order ({{1}} first); "name=value" lines fill a named parameter instead */
  body: string;
  /** a text parameter in the template's header (empty: the header has none) */
  header: string;
  /** the dynamic part of the template's first link button (empty: no such button) */
  button: string;
};

type Stored = {
  enabled: boolean;
  phoneNumberId: string;
  businessAccountId: string;
  apiVersion: string;
  accessToken: string | null;
  appSecret: string | null;
  verifyToken: string;
  events: Record<UpdateEvent, EventSetting>;
};

const DEFAULT_BODY: Record<UpdateEvent, string> = {
  orderConfirmed: "{name}\n{order}\n{total}",
  artworkReceived: "{name}\n{order}",
  artworkChanges: "{name}\n{order}\n{note}",
  artworkToApprove: "{name}\n{order}",
  artworkApproved: "{name}\n{order}\n{dispatchBy}",
  inProduction: "{name}\n{order}",
  dispatched: "{name}\n{order}\n{courier}\n{awb}",
  delivered: "{name}\n{order}",
  cancelled: "{name}\n{order}\n{note}",
  paymentRequest: "{name}\n{order}\n{amount}\n{reason}",
};

const TEMPLATE_NAME: Record<UpdateEvent, string> = {
  orderConfirmed: "order_confirmed", artworkReceived: "artwork_received", artworkChanges: "artwork_changes",
  artworkToApprove: "design_to_approve", artworkApproved: "artwork_approved", inProduction: "order_in_production", dispatched: "order_dispatched",
  delivered: "order_delivered", cancelled: "order_cancelled", paymentRequest: "payment_request",
};

const EMPTY: Stored = {
  enabled: false, phoneNumberId: "", businessAccountId: "", apiVersion: "v21.0", accessToken: null, appSecret: null, verifyToken: "",
  events: Object.fromEntries(UPDATE_EVENT_KEYS.map(k => [k, {
    on: ["orderConfirmed", "artworkChanges", "artworkApproved", "dispatched", "paymentRequest"].includes(k),
    label: UPDATE_EVENTS[k].label, template: TEMPLATE_NAME[k], language: "en", body: DEFAULT_BODY[k], header: "", button: "",
  }])) as Record<UpdateEvent, EventSetting>,
};

const g = globalThis as unknown as { __pwmWhatsApp?: { at: number; value: Promise<Stored> } };
const TTL_MS = 30_000;

function readStored({ fresh = false } = {}): Promise<Stored> {
  const hit = g.__pwmWhatsApp;
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = (async (): Promise<Stored> => {
    if (!hasDatabase()) return EMPTY;
    const [row] = await getDb().select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, "whatsapp")).limit(1);
    const v = (row?.value ?? {}) as Partial<Stored>;
    const events = Object.fromEntries(UPDATE_EVENT_KEYS.map(k => [k, { ...EMPTY.events[k], ...v.events?.[k] }])) as Stored["events"];
    // the verify token is stored encrypted too; one saved before that is sealed in place now
    if (isPlainStored(v.verifyToken)) {
      await getDb().execute(sql`update settings set value = jsonb_set(value, '{verifyToken}', to_jsonb(${sealStored(v.verifyToken!)}::text)) where key = 'whatsapp'`)
        .catch(err => log("warn", "could not encrypt the saved verify token", { err: String(err) }));
    }
    return { ...EMPTY, ...v, verifyToken: openStored(v.verifyToken), events };
  })();
  g.__pwmWhatsApp = { at: Date.now(), value };
  value.catch(() => { if (g.__pwmWhatsApp?.value === value) g.__pwmWhatsApp = undefined; });
  return value;
}

const hint = (sealed: string | null) => {
  if (!sealed) return null;
  try { return `••••${decryptSecret(sealed).slice(-4)}`; } catch { return "saved, but unreadable: enter it again"; }
};

/** What the admin screen shows; secrets only as "••••abcd". */
export const getWhatsAppView = async () => viewOf(await readStored({ fresh: true }));
function viewOf(s: Stored) {
  return {
    secretReady: hasSettingsSecret(),
    enabled: s.enabled, phoneNumberId: s.phoneNumberId, businessAccountId: s.businessAccountId, apiVersion: s.apiVersion,
    verifyToken: s.verifyToken, events: s.events,
    accessToken: hint(s.accessToken), appSecret: hint(s.appSecret),
  };
}
export type WhatsAppView = Awaited<ReturnType<typeof getWhatsAppView>>;

const EventInput = z.object({
  on: z.boolean(),
  label: z.string().trim().min(1, "Give each moment a name.").max(60),
  template: z.string().trim().max(512).regex(/^[a-z0-9_]*$/, "A template name has only small letters, numbers and _ (as in Meta)."),
  language: z.string().trim().max(15).regex(/^[a-zA-Z]{2,3}(_[a-zA-Z]{2,4})?$/, "A language code looks like en, en_US or hi."),
  body: z.string().max(2000),
  header: z.string().trim().max(200),
  button: z.string().trim().max(200),
});

export const WhatsAppInput = z.object({
  enabled: z.boolean(),
  phoneNumberId: z.string().trim().max(40).regex(/^\d*$/, "The Phone number ID is digits only (Meta → WhatsApp → API setup)."),
  businessAccountId: z.string().trim().max(40).regex(/^\d*$/, "The WhatsApp Business Account ID is digits only."),
  apiVersion: z.string().trim().regex(/^v\d{2,3}\.\d$/, "The API version looks like v21.0."),
  accessToken: z.string().trim().max(1000).optional(),
  appSecret: z.string().trim().max(200).optional(),
  verifyToken: z.string().trim().max(100).regex(/^[\w.-]*$/, "The verify token is letters, numbers, dots and dashes."),
  events: z.object(Object.fromEntries(UPDATE_EVENT_KEYS.map(k => [k, EventInput]))) as unknown as z.ZodType<Record<UpdateEvent, EventSetting>>,
});

/**
 * Applies the admin's changes over what someone else may have saved since the form was opened (`was`), and saves them.
 * A blank secret keeps the saved one. Returns an audit-safe before/after.
 */
export const saveWhatsApp = (typed: z.infer<typeof WhatsAppInput>, was: unknown, adminId: string) => oneAtATime("whatsapp", async tx => {
  const before = await readStored({ fresh: true });
  const { value: input, others } = mergeForm(typed, was, viewOf(before),
    k => (k.startsWith("events.") ? `“${before.events[k.split(".")[1] as UpdateEvent].label}”` : "the WhatsApp connection"), ["accessToken", "appSecret"]);
  const seal = (fresh: string | undefined, old: string | null) => (fresh ? encryptSecret(fresh) : old);
  const next: Stored = {
    ...input,
    accessToken: seal(input.accessToken, before.accessToken),
    appSecret: seal(input.appSecret, before.appSecret),
  };
  if (next.enabled && (!next.phoneNumberId || !next.accessToken)) throw badRequest("Add the Phone number ID and the access token before switching WhatsApp updates on.");
  for (const k of UPDATE_EVENT_KEYS) {
    if (next.events[k].on && !next.events[k].template) throw badRequest(`“${next.events[k].label}” is on: add its template name.`);
  }
  const stored = { ...next, verifyToken: sealStored(next.verifyToken) };
  await tx.insert(schema.settings).values({ key: "whatsapp", value: stored, updatedBy: adminId })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: stored, updatedBy: adminId, updatedAt: new Date() } });
  const summary = (s: Stored, changed?: { token: boolean; secret: boolean }) => ({
    ...s,
    verifyToken: lastFour(s.verifyToken),
    accessToken: s.accessToken ? (changed?.token ? "changed" : "saved") : "none",
    appSecret: s.appSecret ? (changed?.secret ? "changed" : "saved") : "none",
  });
  return { before: summary(before), after: summary(next, { token: !!input.accessToken, secret: !!input.appSecret }), ...(others && { note: OTHERS_KEPT }) };
}).finally(() => { g.__pwmWhatsApp = undefined; });

/* ---------- Sending ---------- */

/** The values a message can use; missing ones become "-" (Meta refuses an empty parameter). */
export type UpdateVars = Partial<Record<keyof typeof UPDATE_VARIABLES, string>>;

const fill = (text: string, vars: UpdateVars) => text.replace(/\{(\w+)\}/g, (m, k: string) => (k in UPDATE_VARIABLES ? (vars[k] || "-") : m));

/** The template's parameters from the admin's lines: positional ({{1}}, {{2}}…) or named ("first_name={name}"). */
function bodyParameters(body: string, vars: UpdateVars) {
  return body.split("\n").map(l => l.trim()).filter(Boolean).map(line => {
    const named = /^([a-z_][a-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    // Meta limits a parameter to plain text without new lines, tabs or more than 4 spaces in a row
    const text = fill(named ? named[2] : line, vars).replace(/[\n\t]+/g, " ").replace(/ {4,}/g, "   ").slice(0, 1000);
    return named ? { type: "text", parameter_name: named[1], text } : { type: "text", text };
  });
}

type SendResult = { ok: true; id: string | null; params: string[] } | { ok: false; error: string; params: string[] };

/** Sends one approved template to a 10-digit Indian mobile with Meta's Cloud API. */
async function sendTemplate(s: Stored, mobile: string, ev: EventSetting, vars: UpdateVars): Promise<SendResult> {
  const body = bodyParameters(ev.body, vars);
  const params = body.map(p => p.text);
  if (!s.accessToken || !s.phoneNumberId) return { ok: false, error: "WhatsApp isn't set up: add the Phone number ID and access token.", params };
  const components: object[] = [];
  if (ev.header) components.push({ type: "header", parameters: [{ type: "text", text: fill(ev.header, vars).slice(0, 60) }] });
  if (body.length) components.push({ type: "body", parameters: body });
  if (ev.button) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: fill(ev.button, vars) }] });
  try {
    // https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-message-templates
    const res = await fetch(`https://graph.facebook.com/${s.apiVersion}/${s.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${decryptSecret(s.accessToken)}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", recipient_type: "individual", to: `91${mobile}`, type: "template",
        template: { name: ev.template, language: { code: ev.language }, ...(components.length && { components }) },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = await res.json().catch(() => null) as { messages?: { id?: string }[]; error?: { message?: string; code?: number; error_data?: { details?: string } } } | null;
    if (res.ok) return { ok: true, id: json?.messages?.[0]?.id ?? null, params };
    const e = json?.error;
    return { ok: false, error: `Meta (${e?.code ?? res.status}): ${e?.error_data?.details || e?.message || `HTTP ${res.status}`}`.slice(0, 500), params };
  } catch (err) {
    return { ok: false, error: `Couldn't reach Meta: ${String(err).slice(0, 200)}`, params };
  }
}

const siteLink = () => `${(process.env.LIVE_SITE_URL || process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000").trim().replace(/\/+$/, "")}/account`;

type Order = typeof schema.orders.$inferSelect;

function orderVars(o: Order, label: string, extra: UpdateVars): UpdateVars {
  return {
    name: o.contactName, order: o.code, total: inr(o.total), status: label, link: siteLink(),
    items: o.items.map(i => i.description).join("; "),
    courier: o.courier ?? "", awb: o.awb ?? "", dispatchBy: o.dispatchDueAt ? fmtDate(o.dispatchDueAt) : "",
    note: o.artworkFeedback ?? "",
    // an empty value given (e.g. no note typed) keeps the order's own
    ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v)),
  };
}

/**
 * Sends the update for `event` about an order, if WhatsApp updates are on, that moment is switched on, and the customer
 * didn't untick the WhatsApp box at checkout. `force` (an admin pressing Send) skips the "moment is on" check. Never throws: the result is logged.
 */
export async function notifyCustomer(event: UpdateEvent, orderId: string, extra: UpdateVars = {}, { force = false, actorId = null as string | null } = {}) {
  try {
    if (!hasDatabase()) return { ok: false as const, error: "No database here." };
    const s = await readStored();
    const ev = s.events[event];
    if (!force && (!s.enabled || !ev.on)) return { ok: false as const, error: "off" };
    if (!s.enabled) return { ok: false as const, error: "WhatsApp updates are switched off in Admin → Customer updates." };
    const db = getDb();
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    if (!o) return { ok: false as const, error: "No such order." };
    const log1 = { orderId: o.id, event, to: o.mobile, template: ev.template, actorId };
    // a demo order: the mobile was never checked, so it may be a stranger's; only an admin's own Send reaches it
    if (o.phoneVerified === false && !force) {
      await db.insert(schema.customerMessages).values({ ...log1, status: "skipped", error: "The mobile on this order was not checked by OTP (demo order)." });
      return { ok: false as const, error: "The mobile on this order was not checked by OTP (demo order)." };
    }
    if (!o.whatsappUpdates) {
      await db.insert(schema.customerMessages).values({ ...log1, status: "skipped", error: "The customer unticked the WhatsApp updates box at checkout." });
      return { ok: false as const, error: "The customer unticked the WhatsApp updates box at checkout." };
    }
    // sent again from the order page: the latest payment request on the order fills {amount} and {reason}
    if (event === "paymentRequest" && !extra.amount) {
      const r = schema.paymentRequests;
      const [req] = await db.select({ amount: r.amount, reason: r.reason }).from(r).where(eq(r.orderId, o.id)).orderBy(desc(r.createdAt)).limit(1);
      if (req) extra = { ...extra, amount: inr(req.amount), reason: req.reason };
    }
    const r = await sendTemplate(s, o.mobile, ev, orderVars(o, ev.label, extra));
    await db.insert(schema.customerMessages).values(r.ok
      ? { ...log1, params: r.params, status: "sent", providerId: r.id }
      : { ...log1, params: r.params, status: "failed", error: r.error });
    if (!r.ok) log("warn", "WhatsApp update not sent", { event, order: o.code, error: r.error });
    return r.ok ? { ok: true as const } : { ok: false as const, error: r.error };
  } catch (err) {
    log("warn", "WhatsApp update failed", { event, err: String(err) });
    return { ok: false as const, error: "Something went wrong while sending." };
  }
}

/** The order-status moments that send an update when an admin moves an order to that status. */
export const STATUS_EVENT: Partial<Record<string, UpdateEvent>> = {
  artwork_approved: "artworkApproved", in_production: "inProduction", dispatched: "dispatched", delivered: "delivered", cancelled: "cancelled",
};

/** A test message to the admin's own mobile, with sample values. */
export async function sendTestUpdate(event: UpdateEvent, mobile: string) {
  const s = await readStored({ fresh: true });
  const ev = s.events[event];
  if (!ev.template) throw badRequest("Add the template name for this moment first.");
  const sample: UpdateVars = {
    name: "Test Customer", order: "PWM-123456", total: inr(684400), status: ev.label, link: siteLink(), items: "Stand-Up · Medium · Matte · 1,000 pouches",
    courier: "Delhivery", awb: "1234567890", dispatchBy: fmtDate(new Date(Date.now() + 9 * 864e5)), amount: inr(116000), reason: "200 extra pouches", note: "Please send the back side in CMYK.",
  };
  const r = await sendTemplate(s, mobile, ev, sample);
  await getDb().insert(schema.customerMessages).values({
    orderId: null, event, to: mobile, template: ev.template, params: r.params, status: r.ok ? "sent" : "failed",
    providerId: r.ok ? r.id : null, error: r.ok ? null : `Test: ${r.error}`,
  });
  if (!r.ok) throw badRequest(r.error);
  return `Sent “${ev.template}” to ${mobile}. Check WhatsApp on that phone.`;
}

/** The messages for one order (newest first), or the latest ones overall. */
export async function listCustomerMessages({ orderId, limit = 50 }: { orderId?: string; limit?: number } = {}) {
  const m = schema.customerMessages;
  const q = getDb().select().from(m);
  return (orderId ? q.where(eq(m.orderId, orderId)) : q).orderBy(desc(m.createdAt)).limit(limit);
}

/* ---------- Meta's webhook: delivery reports ---------- */

/** GET check Meta makes when the webhook is added: answers the challenge only with the right verify token. */
export async function verifyWebhook(mode: string | null, token: string | null) {
  const s = await readStored({ fresh: true });
  if (mode !== "subscribe" || !s.verifyToken || !token) return false;
  const x = createHash("sha256").update(token).digest(), y = createHash("sha256").update(s.verifyToken).digest();
  return timingSafeEqual(x, y);
}

/** X-Hub-Signature-256 = "sha256=" + HMAC-SHA256 of the raw body with the app secret. */
export async function webhookSignatureOk(raw: string, header: string | null) {
  const s = await readStored();
  if (!s.appSecret || !header?.startsWith("sha256=")) return false;
  const want = Buffer.from(createHmac("sha256", decryptSecret(s.appSecret)).update(raw).digest("hex"));
  const got = Buffer.from(header.slice(7));
  return want.length === got.length && timingSafeEqual(want, got);
}

const RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 };

/** Applies Meta's status reports to the log (never moving a message backwards, e.g. read → delivered). */
export async function applyStatusReports(body: unknown) {
  const entries = (body as { entry?: { changes?: { value?: { statuses?: { id?: string; status?: string; errors?: { title?: string; message?: string }[] }[] } }[] }[] })?.entry ?? [];
  let n = 0;
  for (const e of entries) for (const c of e.changes ?? []) for (const st of c.value?.statuses ?? []) {
    if (!st.id || !st.status || !(st.status in RANK)) continue;
    const m = schema.customerMessages;
    const [row] = await getDb().select({ id: m.id, status: m.status }).from(m).where(eq(m.providerId, st.id)).limit(1);
    if (!row || (RANK[row.status] ?? 0) >= RANK[st.status]) continue;
    const err = st.status === "failed" ? (st.errors?.[0]?.message || st.errors?.[0]?.title || "Meta could not deliver it.").slice(0, 500) : null;
    await getDb().update(m).set({ status: st.status as "sent" | "delivered" | "read" | "failed", error: err, updatedAt: new Date() }).where(eq(m.id, row.id));
    n++;
  }
  return n;
}
