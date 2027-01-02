import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, isNull, like, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, hasDatabase, schema } from "./db";
import { badRequest, log } from "./errors";
import { OTHERS_KEPT, mergeForm, oneAtATime } from "./merge";
import { decryptSecret, encryptSecret, hasSettingsSecret } from "./secrets";
import { UNREACHED, askBot, handToBot, pingBot, type BotLogin, type BotMessage, type BotReport } from "./wa-bot";
import { inr, fmtDate } from "@/lib/catalog";
import { forMeta } from "@/lib/whatsapp-templates";

/**
 * Customer updates on WhatsApp (Admin → Customer updates), sent by our WhatsApp bot through its WATI account (wa-bot.ts),
 * with templates approved in WATI. Everything is set in the admin: the bot's address and key, which moments send a
 * message, and for each one the template name, its language and what fills each {{1}}, {{2}}… (or each named parameter).
 *
 * A message is saved in `customer_messages` (shown on the order) before the bot gets it, so none is lost when the bot is
 * away: the 5-minute timer hands it over again under the same id (sendWaiting), and asks the bot what became of the ones
 * it has (readBotReports). Sending never fails the customer's or admin's action.
 *
 * Stored in `settings` under "whatsapp"; the key is encrypted (see secrets.ts).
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
  /** the template's name exactly as in WATI, e.g. mini_order_confirmed */
  template: string;
  /** the template's language code, e.g. en, en_US, hi */
  language: string;
  /** one parameter per line, in order ({{1}} first); "name=value" lines fill a named parameter instead */
  body: string;
};

type Stored = {
  enabled: boolean;
  /** our WhatsApp bot, e.g. https://bot.example.com */
  botUrl: string;
  botKey: string | null;
  events: Record<UpdateEvent, EventSetting>;
};

const EMPTY: Stored = {
  enabled: false, botUrl: "", botKey: null,
  events: Object.fromEntries(UPDATE_EVENT_KEYS.map(k => [k, {
    on: ["orderConfirmed", "artworkChanges", "artworkApproved", "dispatched", "paymentRequest"].includes(k),
    label: UPDATE_EVENTS[k].label, template: forMeta(k).name, language: "en", body: forMeta(k).body,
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
    const events = Object.fromEntries(UPDATE_EVENT_KEYS.map(k => {
      const d = EMPTY.events[k], { on, label, template, language, body } = { ...d, ...v.events?.[k] };
      // the names our templates had before the bot, which takes only the ones that start with mini_
      return [k, { on, label, template: `mini_${template}` === d.template ? d.template : template, language, body }];
    })) as Stored["events"];
    return { enabled: v.enabled ?? false, botUrl: v.botUrl ?? "", botKey: v.botKey ?? null, events };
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
  return { secretReady: hasSettingsSecret(), enabled: s.enabled, botUrl: s.botUrl, botKey: hint(s.botKey), events: s.events };
}
export type WhatsAppView = Awaited<ReturnType<typeof getWhatsAppView>>;

const EventInput = z.object({
  on: z.boolean(),
  label: z.string().trim().min(1, "Give each moment a name.").max(60),
  template: z.string().trim().max(512).regex(/^[a-z0-9_]*$/, "A template name has only small letters, numbers and _ (as in WATI)."),
  language: z.string().trim().max(15).regex(/^[a-zA-Z]{2,3}(_[a-zA-Z]{2,4})?$/, "A language code looks like en, en_US or hi."),
  body: z.string().max(2000),
});

/** The key goes along with every call, so only to https; on this computer itself http is fine (practice and tests). */
function botAddress(v: string) {
  const u = URL.parse(v);
  if (!u || u.username || u.password || u.search || u.hash || u.pathname !== "/") return false;
  return u.protocol === "https:" || (u.protocol === "http:" && !process.env.RENDER && ["localhost", "127.0.0.1"].includes(u.hostname));
}

export const WhatsAppInput = z.object({
  enabled: z.boolean(),
  botUrl: z.string().trim().max(200).transform(v => v.replace(/\/+$/, "")).refine(v => !v || botAddress(v), "The bot address looks like https://bot.example.com"),
  botKey: z.string().trim().max(200).regex(/^[\x21-\x7e]*$/, "The key has letters, numbers and signs only.").nullish(),
  events: z.object(Object.fromEntries(UPDATE_EVENT_KEYS.map(k => [k, EventInput]))) as unknown as z.ZodType<Record<UpdateEvent, EventSetting>>,
});

/**
 * Applies the admin's changes over what someone else may have saved since the form was opened (`was`), and saves them.
 * A blank secret keeps the saved one. Returns an audit-safe before/after.
 */
export const saveWhatsApp = (typed: z.infer<typeof WhatsAppInput>, was: unknown, adminId: string) => oneAtATime("whatsapp", async tx => {
  const before = await readStored({ fresh: true });
  const { value: input, others } = mergeForm(typed, was, viewOf(before),
    k => (k.startsWith("events.") ? `“${before.events[k.split(".")[1] as UpdateEvent].label}”` : "the WhatsApp connection"), ["botKey"]);
  if (before.botKey && !input.botKey && input.botUrl !== before.botUrl) throw badRequest("Enter the key again: the saved one goes only to the address it was saved with.");
  const next: Stored = { ...input, botKey: input.botKey ? encryptSecret(input.botKey) : before.botKey };
  if (next.enabled && (!next.botUrl || !next.botKey)) throw badRequest("Add the bot address and the key before switching WhatsApp updates on.");
  for (const k of UPDATE_EVENT_KEYS) {
    if (next.events[k].on && !next.events[k].template) throw badRequest(`“${next.events[k].label}” is on: add its template name.`);
  }
  await tx.insert(schema.settings).values({ key: "whatsapp", value: next, updatedBy: adminId })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: next, updatedBy: adminId, updatedAt: new Date() } });
  const summary = (s: Stored, changed = false) => ({ ...s, botKey: s.botKey ? (changed ? "changed" : "saved") : "none" });
  return { before: summary(before), after: summary(next, !!input.botKey), ...(others && { note: OTHERS_KEPT }) };
}).finally(() => { g.__pwmWhatsApp = undefined; });

/* ---------- Sending ---------- */

/** The values a message can use; missing ones become "-" (WhatsApp refuses an empty parameter). */
export type UpdateVars = Partial<Record<keyof typeof UPDATE_VARIABLES, string>>;

const fill = (text: string, vars: UpdateVars) => text.replace(/\{(\w+)\}/g, (m, k: string) => (k in UPDATE_VARIABLES ? (vars[k] || "-") : m));

/** The template's parameters from the admin's lines: numbered ({{1}}, {{2}}…) or named ("first_name={name}"). */
export function templateParams(body: string, vars: UpdateVars): Record<string, string> {
  let n = 0;
  return Object.fromEntries(body.split("\n").map(l => l.trim()).filter(Boolean).map(line => {
    const named = /^([a-z_][a-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    // WhatsApp refuses new lines, tabs and long gaps inside a parameter
    return [named ? named[1] : String(++n), fill(named ? named[2] : line, vars).replace(/\s+/g, " ").trim().slice(0, 1000) || "-"];
  }));
}

const m = schema.customerMessages;
type Row = typeof m.$inferSelect;
/** minutes to wait after the 1st, 2nd, … time the bot could not be reached */
const WAIT = [5, 15, 60, 180, 720];
const KEEP_TRYING_MS = 24 * 3600_000;
/** the bot's words when WATI gave it no clear answer; a later report can still correct it */
const UNSURE = "may have been sent";
const RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3 };

/** null: not set up, or the saved key can no longer be read (Admin says so beside it) */
function loginOf(s: Stored): BotLogin | null {
  if (!s.botUrl || !s.botKey) return null;
  try { return { url: s.botUrl, key: decryptSecret(s.botKey) }; } catch { return null; }
}

/** While the bot is away, automatic messages are only saved: each try takes up to 15 seconds, and the timer comes back. */
let awayUntil = 0;

/** Hands one message to the bot and writes down the answer. The caller holds the row: its `nextAt` is a while away. */
async function hand(login: BotLogin, row: Row, keepTrying = true): Promise<Row> {
  const r = await handToBot(login, row.botBody!);
  awayUntil = !r.ok && r.error === UNREACHED ? Date.now() + 60_000 : 0;
  const wait = WAIT[row.tries];
  const done = { botBody: null, nextAt: null };
  const [now] = await getDb().update(m).set({
    updatedAt: new Date(), tries: row.tries + 1,
    ...(r.ok ? { ...done, error: null, providerId: row.id }
      : r.retry && keepTrying && wait ? { error: r.error, nextAt: new Date(Date.now() + wait * 60_000) }
      : { ...done, status: "failed" as const, error: !r.retry ? r.error : keepTrying ? `${r.error} Tried ${row.tries + 1} times.`
        : `${r.error} If it was just waking up, this test may still arrive. Otherwise try again in a minute.` }),
  }).where(eq(m.id, row.id)).returning();
  return r.ok ? apply(now, { id: row.id, state: r.body.state, error: r.body.error ?? null }) : now;
}

/** Writes down what the bot says about a message, never moving it backwards (read → delivered). */
async function apply(row: Row, r: BotReport): Promise<Row> {
  const unsure = row.status === "failed" && row.error?.includes(UNSURE);
  const at = unsure ? 0 : RANK[row.status];
  const end = r.state === "failed" || r.state === "skipped";
  if (at === undefined || (end ? at > 1 || (unsure && r.error === row.error) : !((RANK[r.state] ?? 0) > at))) return row;
  const [now] = await getDb().update(m).set({ status: r.state as Row["status"], error: end ? (r.error ?? "The bot could not send it.").slice(0, 500) : null, updatedAt: new Date() })
    .where(and(eq(m.id, row.id), eq(m.status, row.status))).returning();
  return now ?? row;
}

/** Saves one message and hands it to the bot. `watch`: someone is waiting to hear, so its result is asked for a few seconds. */
async function send(s: Stored, mobile: string, ev: EventSetting, vars: UpdateVars, about: { orderId: string | null; event: UpdateEvent; actorId: string | null }, { keepTrying = true, watch = false } = {}): Promise<Row> {
  const params = templateParams(ev.body, vars), id = randomUUID(), now = Date.now();
  const botBody: BotMessage = { id, phone: `91${mobile}`, template: ev.template, language: ev.language, params, expires_at: new Date(now + KEEP_TRYING_MS).toISOString() };
  const login = loginOf(s), later = !watch && keepTrying && now < awayUntil;
  const [row] = await getDb().insert(m).values({ ...about, id, to: mobile, template: ev.template, params: Object.values(params),
    ...(login ? { status: "queued", botBody, nextAt: new Date(later ? now : now + 10 * 60_000) } : { status: "failed", error: "WhatsApp isn't set up: check the bot address and the key in Admin → Customer updates." }) }).returning();
  if (!login || later) return row;
  let at = await hand(login, row, keepTrying);
  for (const until = now + 12_000; watch && at.status === "queued" && !at.nextAt && Date.now() < until;) {
    await new Promise(r => setTimeout(r, 1000));
    const r = await askBot(login, [id]);
    if (r.ok && r.body.messages[0]) at = await apply(at, r.body.messages[0]);
  }
  return at;
}

/** Hands over the messages whose time has come (the 5-minute timer). */
export async function sendWaiting() {
  const db = getDb();
  await db.update(m).set({ status: "failed", error: "Too late to send.", botBody: null, nextAt: null, updatedAt: new Date() })
    .where(and(isNotNull(m.nextAt), lte(m.createdAt, new Date(Date.now() - KEEP_TRYING_MS))));
  // nobody asks about these any more (readBotReports)
  await db.update(m).set({ status: "failed", error: "No result came from the bot.", updatedAt: new Date() })
    .where(and(eq(m.status, "queued"), isNull(m.nextAt), sql`${m.createdAt} < now() - interval '7 days'`));
  const s = await readStored(), login = s.enabled ? loginOf(s) : null;
  if (!login) return; // switched off: they wait, and get too old
  const due = await db.select({ id: m.id }).from(m).where(lte(m.nextAt, new Date())).orderBy(asc(m.nextAt)).limit(10);
  for (const { id } of due) {
    // one server takes it: it is not due again while it is being handed over
    const [row] = await db.update(m).set({ nextAt: sql`now() + interval '10 minutes'` }).where(and(eq(m.id, id), lte(m.nextAt, new Date()))).returning();
    if (row && (await hand(login, row)).error === UNREACHED) return; // the others would wait for nothing too
  }
}

/** Asks the bot what became of the messages it has (the 5-minute timer). */
export async function readBotReports() {
  const db = getDb(), login = loginOf(await readStored());
  if (!login) return;
  const open = await db.select().from(m).where(and(
    eq(m.channel, "whatsapp"), eq(m.providerId, sql`${m.id}::text`), isNull(m.nextAt), sql`${m.createdAt} > now() - interval '7 days'`,
    or(inArray(m.status, ["queued", "sent", "delivered"]), and(eq(m.status, "failed"), like(m.error, `%${UNSURE}%`))),
  )).orderBy(desc(m.createdAt)).limit(500);
  for (let i = 0; i < open.length; i += 100) {
    const part = open.slice(i, i + 100), r = await askBot(login, part.map(x => x.id));
    if (!r.ok) return log("warn", "the WhatsApp bot gave no message reports", { error: r.error });
    const said = new Map(r.body.messages.map(x => [x.id, x]));
    for (const row of part) {
      const x = said.get(row.id);
      if (x) await apply(row, x);
      if ((!x || x.state === "queued") && row.status === "queued" && Date.now() - row.createdAt.getTime() > KEEP_TRYING_MS + 3600_000) await apply(row, { id: row.id, state: "failed", error: "No result came from the bot." });
    }
  }
}

/** Is the bot there, is the key right, and who gets messages. */
export async function checkBot() {
  const login = loginOf(await readStored({ fresh: true }));
  if (!login) throw badRequest("Add the bot address and the key, press Save, then check.");
  const r = await pingBot(login);
  if (!r.ok) throw badRequest(r.error);
  awayUntil = 0;
  if (!r.body.wati) return "Connected, but the bot is not connected to WATI, so no message really goes out.";
  return r.body.audience === "everyone" ? "Connected. Sending to all customers." : "Connected. Sending to test numbers only.";
}

/** What to tell the admin who pressed Send. */
const outcome = (r: Row) => (r.status === "queued" ? (r.nextAt ? "The bot could not be reached just now. It is tried again by itself." : "The bot has it. The result appears here within 5 minutes.") : null);

/** Your orders on the website customers use. */
export const siteLink = () => `${(process.env.LIVE_SITE_URL || process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000").trim().replace(/\/+$/, "")}/account`;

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
 * ticked the WhatsApp box at checkout. `force` (an admin pressing Send) skips the "moment is on" check. Never throws: the result is logged.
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
      await db.insert(schema.customerMessages).values({ ...log1, status: "skipped", error: "The customer did not tick the WhatsApp updates box at checkout." });
      return { ok: false as const, error: "The customer did not tick the WhatsApp updates box at checkout." };
    }
    // sent again from the order page: the latest payment request on the order fills {amount} and {reason}
    if (event === "paymentRequest" && !extra.amount) {
      const r = schema.paymentRequests;
      const [req] = await db.select({ amount: r.amount, reason: r.reason }).from(r).where(eq(r.orderId, o.id)).orderBy(desc(r.createdAt)).limit(1);
      if (req) extra = { ...extra, amount: inr(req.amount), reason: req.reason };
    }
    const r = await send(s, o.mobile, ev, orderVars(o, ev.label, extra), { orderId: o.id, event, actorId }, { watch: force });
    if (r.status === "failed" || r.status === "skipped") {
      log("warn", "WhatsApp update not sent", { event, order: o.code, error: r.error });
      return { ok: false as const, error: r.error ?? "It was not sent." };
    }
    return { ok: true as const, note: outcome(r) };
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
  const r = await send(s, mobile, ev, sample, { orderId: null, event, actorId: null }, { keepTrying: false, watch: true });
  if (r.status === "failed" || r.status === "skipped") throw badRequest(r.error ?? "It was not sent.");
  return outcome(r) ?? `Sent “${ev.template}” to ${mobile}. Check WhatsApp on that phone.`;
}

/** The messages for one order (newest first), or the latest ones overall. */
export async function listCustomerMessages({ orderId, limit = 50 }: { orderId?: string; limit?: number } = {}) {
  const { botBody: _, ...shown } = getTableColumns(m);
  const q = getDb().select(shown).from(m);
  return (orderId ? q.where(eq(m.orderId, orderId)) : q).orderBy(desc(m.createdAt)).limit(limit);
}
