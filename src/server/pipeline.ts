import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { addWorkingDays, fmtDate } from "@/lib/catalog";
import { indiaDay, isWorkingDay, stepsDue } from "@/lib/pipeline";
import { DB_CEILING_MB } from "./artwork";
import { getDb, hasDatabase, schema } from "./db";
import { tellCustomer } from "./customer-mail";
import { log } from "./errors";
import { inTurn } from "./in-turn";
import { retryIrns } from "./invoices";
import { sendChatAlerts } from "./chat";
import { mailsNeverSent, retryMails } from "./mail-retry";
import { closeUnpaid, findMissedPayments } from "./missed-payments";
import { getClosed } from "./order-timer";
import { sendReminders } from "./reminders";
import { adminLink, tellTeam } from "./team-mail";
import { STATUS_EVENT, readBotReports, sendWaiting } from "./whatsapp";
import { factoryToday, remindTeam } from "./team-reminders";
import { tellSales } from "./team-steps";
import { STATUS_EVENT } from "./whatsapp";
import { isCustomerEmail } from "@/lib/customer-emails";

/**
 * Moves orders through In production, Quality checked and Dispatched at the times saved on them when the artwork was
 * approved (src/lib/pipeline.ts), and emails the team each working morning about the orders that need a look.
 * The times are in the database, so nothing is lost while the server is off or asleep: it catches up when it starts.
 */

const o = schema.orders;
const MOVING = ["artwork_approved", "in_production", "quality_check"] as const;
const SOON = "will be shared soon";

/** Moves every order whose time has come. Safe with several servers: an order is locked while it is moved. */
async function moveOrders(now: Date) {
  const db = getDb();
  const due = await db.select({ id: o.id }).from(o).where(and(inArray(o.status, [...MOVING]), isNull(o.autoHeldAt),
    or(lte(o.autoProductionAt, now), lte(o.autoQualityAt, now), lte(o.autoDispatchAt, now)))).orderBy(asc(o.autoDispatchAt));
  let moved = 0;
  for (const { id } of due) {
    try {
      const done = await db.transaction(async tx => {
        const [order] = await tx.select().from(o).where(eq(o.id, id)).for("update", { skipLocked: true });
        const steps = order ? stepsDue(order, now) : [];
        if (!steps.length) return null;
        const status = steps[steps.length - 1].status;
        await tx.update(o).set({ status, updatedAt: new Date() }).where(eq(o.id, id));
        await tx.insert(schema.orderEvents).values(steps.map(s => ({ orderId: id, status: s.status, note: "Moved by itself, as planned" })));
        return { order, status };
      });
      if (!done) continue;
      moved++;
      log("info", "order moved by itself", { order: done.order.code, status: done.status });
      const event = STATUS_EVENT[done.status];
      // no AWB number yet: say so, instead of leaving a gap. Entering it later sends the message again (updateOrder)
      const extra: Record<string, string> = done.status === "dispatched" && !done.order.awb ? { awb: SOON, ...(!done.order.courier && { courier: SOON }) } : {};
      if (isCustomerEmail(event)) await inTurn(() => tellCustomer(event, id, extra));
      if (done.status === "dispatched") await inTurn(() => tellSales(id, "dispatched"));
    } catch (err) {
      log("error", "an order could not be moved by itself", { id, err: String(err) });
    }
  }
  return moved;
}

/* ---------- the morning email to the team ---------- */

const DIGEST = "dispatch_digest", FROM_HOUR = 10;

async function morningEmail(now: Date) {
  const today = indiaDay(now);
  if (now.getTime() < today.getTime() + FROM_HOUR * 3600000) return;
  const closed = await getClosed();
  if (!isWorkingDay(now, closed)) return;
  const db = getDb(), s = schema.settings, day = today.toISOString();
  // once a day, whichever server gets here first
  const [mine] = await db.insert(s).values({ key: DIGEST, value: day })
    .onConflictDoUpdate({ target: s.key, set: { value: day, updatedAt: new Date() }, setWhere: sql`${s.value} <> ${JSON.stringify(day)}::jsonb` }).returning({ key: s.key });
  if (!mine) return;

  const next = indiaDay(addWorkingDays(now, 1, closed)), after = new Date(next.getTime() + 24 * 3600000);
  const rows = await db.select().from(o).where(or(
    and(inArray(o.status, [...MOVING]), or(isNotNull(o.autoHeldAt), isNotNull(o.timerStoppedAt), lte(o.dispatchDueAt, after), lte(o.autoDispatchAt, after))),
    // sent by itself in the last two weeks, and the customer still waits for the number
    and(eq(o.status, "dispatched"), sql`coalesce(${o.awb}, '') = ''`, gte(o.autoDispatchAt, new Date(now.getTime() - 14 * 86400000))),
  )).orderBy(asc(o.dispatchDueAt));

  const lists: Record<"late" | "held" | "today" | "next" | "noAwb", string[]> = { late: [], held: [], today: [], next: [], noAwb: [] };
  for (const r of rows) {
    const key = r.status === "dispatched" ? "noAwb" : r.timerStoppedAt ? "held" : r.dispatchDueAt && r.dispatchDueAt < now ? "late" : r.autoHeldAt ? "held"
      : (r.autoDispatchAt ?? r.dispatchDueAt ?? after) < next ? "today" : "next";
    const by = r.timerStoppedAt ? ", timer stopped" : r.dispatchDueAt ? `, promised by ${fmtDate(r.dispatchDueAt)}` : "";
    const hold = key === "late" && r.autoHeldAt ? ", on hold" : "";
    const awb = (key === "today" || key === "next") && !r.awb ? ", no AWB number yet" : "";
    const hand = (key === "today" || key === "next") && !r.autoDispatchAt ? ", press Done in Production when it leaves" : "";
    lists[key].push(`- ${r.code}, ${r.contactName}${by}${hold}${awb}${hand}`);
  }
  const part = (title: string, list: string[]) => (list.length ? [`${title}\n${list.join("\n")}`] : []);
  const parts = [
    ...part("LATE: past the promised date and not dispatched", lists.late),
    ...part("Due today", lists.today),
    ...part("Due on the next working day", lists.next),
    ...part("On hold: these wait until you press Continue, or Start the timer again", lists.held),
    ...part("Dispatched, but the customer has no AWB number yet", lists.noAwb),
  ];
  // the people who have to act get their own list too; a fault here never costs the team its morning list
  const still = await remindTeam(now, closed).catch(err => { log("warn", "looking for orders that stand still failed", { err: String(err) }); return null; });
  const factory = await factoryToday(now).catch(err => { log("warn", "the morning lists of the factory failed", { err: String(err) }); return null; });
  if (factory) parts.push(...factory.parts);
  if (still) parts.push(...still.parts);
  // customers' files are kept in the database, and new ones are refused once it is full
  const { rows: [{ mb }] } = await db.execute<{ mb: number }>(sql`select (pg_database_size(current_database()) / 1048576)::int as mb`);
  if (mb > DB_CEILING_MB * 0.8) parts.push(`STORAGE IS NEARLY FULL: ${mb} of ${DB_CEILING_MB} MB used. When it is full, customers can’t upload artwork. Move the database to a bigger plan on Render.`);
  if (!parts.length) return;
  const link = await adminLink("/admin/orders");
  const count = [lists.late.length && `${lists.late.length} late`, lists.today.length && `${lists.today.length} going out today`, lists.held.length && `${lists.held.length} on hold`, still?.count && `${still.count} waiting`, factory?.count && `${factory.count} in the factory`].filter(Boolean).join(", ");
  await tellTeam("dispatch", { subject: `Orders to check today${count ? `: ${count}` : ""}`, text: [...parts, link ? `Open the orders: ${link}` : "Open them in the admin panel under Orders."].join("\n\n") });
}

export async function runPipeline(now = new Date()) {
  const moved = await moveOrders(now);
  // before the reminders: nobody is told to pay again for a payment that did arrive
  await findMissedPayments().catch(err => log("warn", "asking Razorpay about open payments failed", { err: String(err) }));
  await closeUnpaid().catch(err => log("warn", "closing unpaid orders failed", { err: String(err) }));
  await retryMails().catch(err => log("warn", "sending failed emails again did not work", { err: String(err) }));
  await sendWaiting().catch(err => log("warn", "handing waiting WhatsApp messages to the bot failed", { err: String(err) }));
  await readBotReports().catch(err => log("warn", "asking the bot about WhatsApp messages failed", { err: String(err) }));
  await mailsNeverSent().catch(err => log("warn", "looking for orders without their emails failed", { err: String(err) }));
  await retryIrns(now).catch(err => log("warn", "registering invoices with the government failed", { err: String(err) }));
  await morningEmail(now).catch(err => log("warn", "the morning order email failed", { err: String(err) }));
  await sendReminders(now).catch(err => log("warn", "the reminders to customers failed", { err: String(err) }));
  await sendChatAlerts().catch(err => log("warn", "the emails about unread chat messages failed", { err: String(err) }));
  return moved;
}

/* ---------- the timer ---------- */

const EVERY_MIN = 5;
const g = globalThis as unknown as { __pwmPipeline?: string };
/** Known only inside this server process, so nobody outside can start the job. */
export const pipelineKey = () => g.__pwmPipeline;

/**
 * Starts with the server: soon after the start, then every 5 minutes. It calls this server's own address because the
 * shop's wording and prices can only be read while answering a request.
 */
export function startPipeline() {
  if (!hasDatabase() || g.__pwmPipeline) return;
  const key = (g.__pwmPipeline = randomBytes(32).toString("hex"));
  const run = () => fetch(`http://127.0.0.1:${process.env.PORT || 3000}/api/v1/pipeline`, { method: "POST", headers: { "x-pipeline-key": key }, signal: AbortSignal.timeout(EVERY_MIN * 60_000) })
    .then(r => { if (!r.ok) log("warn", "automatic order steps did not run", { httpStatus: r.status }); })
    .catch(err => log("warn", "automatic order steps did not run", { err: String(err) }));
  setTimeout(run, 15_000).unref();
  setInterval(run, EVERY_MIN * 60_000).unref();
}
