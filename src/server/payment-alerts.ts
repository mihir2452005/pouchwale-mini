import "server-only";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import { inr } from "@/lib/catalog";
import { fillWording } from "@/lib/team-emails";
import { getDb, hasDatabase, schema } from "./db";
import { AppError, log } from "./errors";
import { checkRazorpayKeys, getEmailConfig, getPaymentConfig, teamWording } from "./integrations";
import { hasCode } from "./order-code";
import { rateLimit } from "./rate-limit";
import { adminLink, tellTeam } from "./team-mail";

/**
 * Emails to the team when something goes wrong with Razorpay. Admin → Team emails says who gets them ("Razorpay
 * problem") and what they say. Each problem is emailed once, and nothing here can fail what the customer is doing.
 */

type Kind = {
  title: string; todo: string;
  /** a problem of the whole shop, not of one payment: at most one email in this many seconds */
  every?: number;
  /** only for payments of this shop (the Razorpay account may take others too) */
  ours?: true;
  /** visitors can cause many of these: counted towards the hourly limit */
  capped?: true;
};

const HOUR = 3600, DAY = 86_400;
const PROBLEMS = {
  failed: { title: "Payment failed", todo: "The customer can try again from the same page. If they don't, call them and offer help.", ours: true, capped: true },
  window: { title: "Payment window did not open", todo: "Razorpay's window could not load on the customer's device (their internet or an ad blocker). If this keeps happening, check status.razorpay.com.", ours: true, capped: true },
  unconfirmed: { title: "Payment not confirmed", todo: "The customer may have paid, but our site could not confirm it. Find the payment in the Razorpay dashboard. If it is captured and the order still shows unpaid, contact the developer before asking the customer to pay again.", ours: true },
  mismatch: { title: "Payment does not match the order", todo: "Do not send anything yet. Compare the payment in the Razorpay dashboard with the order's amount.", ours: true },
  rejected: { title: "Payment check failed", todo: "The payment's signature was not right, so it was not accepted. Look for it in the Razorpay dashboard, and check the Key Secret in Admin → Payments, OTP & email.", ours: true, capped: true },
  late: { title: "Money received for something cancelled", todo: "The order was cancelled or the extra payment withdrawn, but the customer paid. Refund it in Razorpay, or reopen the order.", ours: true },
  twice: { title: "Customer paid twice", todo: "This order was already paid, and a second payment came in for it. Find both in the Razorpay dashboard and refund the one that is not on the order.", ours: true },
  refund: { title: "Refund failed", todo: "The customer did not get the money back. Open the refund in the Razorpay dashboard and try again, or contact Razorpay support.", ours: true },
  dispute: { title: "Customer disputed a payment", todo: "Answer it in the Razorpay dashboard → Disputes before the last date, or the money goes back to the customer.", ours: true },
  create: { title: "Payment could not start", todo: "Razorpay refused to start this payment. Read the reason above, and check your account in the Razorpay dashboard.", capped: true },
  connection: { title: "Razorpay can't be reached", todo: "Customers may not be able to pay now. Check status.razorpay.com. Usually it comes back by itself.", every: HOUR },
  keys: { title: "Razorpay refused our keys", todo: "Nobody can pay until this is fixed. Enter the Key Id and Key Secret again in Admin → Payments, OTP & email, then press the Razorpay test there.", every: HOUR },
  webhook: { title: "Razorpay's messages are refused", todo: "Razorpay's messages to our site don't pass the check. Type the same Webhook Secret in the Razorpay dashboard → Webhooks and in Admin → Payments, OTP & email.", every: 6 * HOUR },
  off: { title: "Payments are switched off", todo: "A customer tried to pay and could not. Switch on “Take payments at checkout” in Admin → Payments, OTP & email.", every: HOUR },
  many: { title: "Many payments are failing", todo: "More than 40 problems in an hour, so the rest of this hour is not emailed one by one. Check the Razorpay dashboard and status.razorpay.com.", every: HOUR },
  back: { title: "Razorpay is working again", todo: "Nothing. Customers can pay again.", every: 60 },
} satisfies Record<string, Kind>;
export type PaymentProblem = keyof typeof PROBLEMS;

type About = {
  /** which payment: Razorpay's order id, or our own code (order, extra payment or sample kit) */
  razorpayOrderId?: string; code?: string;
  paymentId?: string; reason?: string;
  /** in paise, when it is not the order's own amount (a refund, a dispute) */
  amount?: number;
};

/** Emails the people ticked for "Razorpay problem", after the customer has their answer. */
export function alertPayment(kind: PaymentProblem, about: About = {}) {
  try { after(() => send(kind, about)); } catch { void send(kind, about); } // outside a request there is nothing to wait for
}

/** What Razorpay answered (null: no answer) → the problem it is. */
export const problemOf = (httpStatus: number | null): "keys" | "connection" | "create" =>
  httpStatus === 401 ? "keys" : httpStatus === null || httpStatus === 429 || httpStatus >= 500 ? "connection" : "create";

/** True once per `seconds` for this key, across servers. */
async function first(key: string, seconds: number, max = 1) {
  try { await rateLimit(`rzp-alert:${key}`, max, seconds); return true; } catch (err) {
    if (err instanceof AppError) return false;
    throw err;
  }
}

/** Our order, extra payment or sample kit behind a payment, or null. */
async function whose({ razorpayOrderId, code }: About) {
  if (!razorpayOrderId && !code) return null;
  const db = getDb(), o = schema.orders, r = schema.paymentRequests, l = schema.leads;
  const [order] = await db.select().from(o).where(razorpayOrderId ? eq(o.razorpayOrderId, razorpayOrderId) : hasCode(code!)).limit(1);
  if (order) return { orderId: order.id, code: order.code, what: `Order ${order.code}`, name: order.contactName, mobile: order.mobile, amount: order.total, paid: order.paymentStatus === "paid", path: `/admin/orders/${order.code}` };
  const [extra] = await db.select({ r, order: { code: o.code, name: o.contactName, mobile: o.mobile } }).from(r).innerJoin(o, eq(r.orderId, o.id))
    .where(razorpayOrderId ? eq(r.razorpayOrderId, razorpayOrderId) : eq(r.code, code!)).limit(1);
  if (extra) return { orderId: extra.r.orderId, code: extra.order.code, what: `Extra payment ${extra.r.code} for order ${extra.order.code} (${extra.r.reason})`, name: extra.order.name, mobile: extra.order.mobile, amount: extra.r.amount, paid: extra.r.status === "paid", path: `/admin/orders/${extra.order.code}` };
  const [kit] = await db.select().from(l).where(razorpayOrderId ? eq(l.razorpayOrderId, razorpayOrderId) : eq(l.ref, code!)).limit(1);
  if (kit) return { orderId: null, code: kit.ref, what: `Shipping of sample kit ${kit.ref}`, name: kit.name, mobile: kit.phone, amount: kit.amount ?? 0, paid: kit.paymentStatus === "paid", path: "/admin/enquiries" };
  return null;
}

/** Never throws. */
async function send(kind: PaymentProblem, about: About): Promise<void> {
  try {
    if (!hasDatabase() || !(await getEmailConfig({ event: "payments" }))) return; // nobody is ticked for it
    const p: Kind = PROBLEMS[kind];
    // the webhook often confirms the payment a few seconds later: then there is nothing to tell
    if (kind === "unconfirmed") await new Promise(r => setTimeout(r, 60_000));
    const mine = await whose(about);
    if (p.ours && !mine) return;
    if (mine?.paid && ["failed", "window", "unconfirmed"].includes(kind)) return; // paid in the meantime
    const key = p.every ? kind : `${kind}:${(kind === "rejected" || kind === "window" ? null : about.paymentId) ?? about.razorpayOrderId ?? about.code ?? ""}`;
    if (!(await first(key, p.every ?? DAY))) return;
    if (p.capped && !(await first("all", HOUR, 40))) return void (await send("many", {}));
    const amount = about.amount ?? mine?.amount;
    const link = await adminLink(mine?.path ?? "/admin/integrations");
    await tellTeam("payments", async () => ({
      mail: fillWording(await teamWording("payments"), {
        problem: p.title, reason: about.reason?.replace(/\s+/g, " ").trim().slice(0, 300) ?? "", todo: p.todo,
        order: mine?.code ?? "", what: mine?.what ?? "", name: mine?.name ?? "", mobile: mine?.mobile ?? "",
        amount: amount ? inr(amount) : "", payment: about.paymentId ?? "",
        time: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }), link: link ?? "",
      }),
    }), mine?.orderId ?? null);
  } catch (err) {
    log("warn", "razorpay problem email failed", { kind, err: String(err) });
  }
}

/* ---------- the connection check, every 5 minutes ---------- */

const KEY = "razorpay_health", EVERY_MIN = 5;
/** `fails`: checks failed in a row. `told`: the team was emailed about it, so they also hear when it works again. */
export type RazorpayHealth = { ok: boolean; checkedAt: string; since: string; fails: number; told: boolean; reason: string };

export async function razorpayHealth(): Promise<RazorpayHealth | null> {
  const [row] = await getDb().select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, KEY)).limit(1);
  return (row?.value as RazorpayHealth | undefined) ?? null;
}

/** One read-only call with the saved keys. Emails when Razorpay stops answering (twice in a row) or refuses the keys, and when it is back. */
export async function checkRazorpay() {
  try {
    if (!hasDatabase() || !(await first("check", EVERY_MIN * 60 - 10))) return; // another server just did it
    let problem: "keys" | "connection" | null = null, reason = "";
    try {
      const cfg = await getPaymentConfig();
      if (!cfg) return void (await getDb().delete(schema.settings).where(eq(schema.settings.key, KEY))); // payments are off
      const r = await checkRazorpayKeys(cfg).catch(err => ({ ok: false as const, httpStatus: null, message: `No answer from Razorpay (${String((err as Error).message ?? err)})` }));
      if (!r.ok) { problem = r.httpStatus === 401 ? "keys" : "connection"; reason = r.message; }
    } catch { problem = "keys"; reason = "The saved Razorpay keys can't be read on this server. Enter them again."; }

    const before = await razorpayHealth(), now = new Date().toISOString();
    const fails = problem ? (before?.fails ?? 0) + 1 : 0;
    const tell = !!problem && !before?.told && (problem === "keys" || fails >= 2);
    const next: RazorpayHealth = {
      ok: !problem, checkedAt: now, since: before && before.ok === !problem ? before.since : now, fails, told: !!problem && (tell || !!before?.told), reason: reason.slice(0, 300),
    };
    await getDb().insert(schema.settings).values({ key: KEY, value: next }).onConflictDoUpdate({ target: schema.settings.key, set: { value: next, updatedAt: new Date() } });
    if (problem) log("warn", "razorpay check failed", { problem, fails, reason });
    if (tell) await send(problem!, { reason });
    else if (!problem && before?.told) await send("back", { reason: `It was down since ${new Date(before.since).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}.` });
  } catch (err) {
    log("warn", "razorpay check could not run", { err: String(err) });
  }
}

/** Starts with the server: the first check after a minute, then every 5 minutes. */
export function startRazorpayCheck() {
  const g = globalThis as unknown as { __pwmRazorpayCheck?: boolean };
  if (g.__pwmRazorpayCheck) return;
  g.__pwmRazorpayCheck = true;
  setTimeout(() => void checkRazorpay(), 60_000).unref();
  setInterval(() => void checkRazorpay(), EVERY_MIN * 60_000).unref();
}
