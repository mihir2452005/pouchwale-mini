import "server-only";
import { and, asc, eq, isNotNull, lte, sql } from "drizzle-orm";
import { getDb, schema } from "./db";
import { log } from "./errors";
import { inTurn } from "./in-turn";
import { getEmailConfig, sendEmail, TEAM_CHANNEL } from "./integrations";
import { announceKit, kitEmails } from "./kit-payment";
import { mailOrderConfirmed } from "./customer-mail";
import { adminLink, tellTeamOrder } from "./team-mail";

/**
 * Emails that did not go out. One the mail server refused is kept (mail_outbox, see keepMail) and sent again by the
 * 5-minute timer. One that was never tried, because the server restarted first, is found by the order it belongs to.
 */

const b = schema.mailOutbox, m = schema.customerMessages;
/** minutes to wait after the 1st, 2nd, ... failed try */
const WAIT = [5, 15, 60, 180, 720];

/** Sends the kept emails whose time has come. */
export async function retryMails() {
  const db = getDb();
  const due = await db.select({ id: b.id }).from(b).where(lte(b.nextAt, new Date())).orderBy(asc(b.nextAt)).limit(10);
  for (const { id } of due) {
    // one server takes it: it is not due again while it is being sent
    const [row] = await db.update(b).set({ nextAt: sql`now() + interval '10 minutes'` }).where(and(eq(b.id, id), lte(b.nextAt, new Date()))).returning();
    const cfg = row && await getEmailConfig();
    if (!cfg) return; // emails are switched off: they wait
    const { attachments, to, ...mail } = row.mail;
    const r = await sendEmail(cfg, { ...mail, to, attachments: attachments.map(a => ({ ...a, content: Buffer.from(a.content, "base64") })) });
    const wait = r.ok ? undefined : WAIT[row.tries];
    if (r.ok || !wait) {
      await db.delete(b).where(eq(b.id, id));
      if (!r.ok) log("error", "an email could not be sent after several tries", { subject: mail.subject, httpStatus: r.httpStatus, message: r.message });
    } else await db.update(b).set({ tries: row.tries + 1, nextAt: sql`now() + make_interval(mins => ${wait})` }).where(eq(b.id, id));
    if (row.messageId) await db.update(m).set({ status: r.ok ? "sent" : "failed", error: r.ok ? null : `${r.message.slice(0, 440)} (tried ${row.tries + 1} times)`, updatedAt: new Date() }).where(eq(m.id, row.messageId));
  }
}

/** Orders and sample kits paid in the last day whose emails were never tried. */
export async function mailsNeverSent() {
  const db = getDb(), o = schema.orders, l = schema.leads;
  const recent = (paidAt: typeof o.paidAt | typeof l.paidAt) => and(isNotNull(paidAt), sql`${paidAt} between now() - interval '1 day' and now() - interval '10 minutes'`);
  const tried = (channel: string, event: string) => sql<boolean>`exists (select 1 from customer_messages x where x.order_id = orders.id and x.channel = ${channel} and x.event = ${event})`;
  const orders = await db.select({ order: o, team: tried(TEAM_CHANNEL, "orders"), customer: tried("email", "orderConfirmed") }).from(o)
    .where(and(eq(o.paymentStatus, "paid"), recent(o.paidAt))).limit(100);
  for (const { order, team, customer } of orders) {
    const link = await adminLink(`/admin/orders/${order.code}`);
    if (!team) await inTurn(() => tellTeamOrder(order, link));
    if (!customer && order.status !== "cancelled") await inTurn(() => mailOrderConfirmed(order.id));
  }
  const kits = await db.select().from(l).where(and(eq(l.kind, "sampleKit"), eq(l.paymentStatus, "paid"), recent(l.paidAt))).limit(100);
  const mails = await kitEmails(kits);
  for (const kit of kits) {
    const seen = mails.get(kit.ref);
    if (!seen?.team && !seen?.customer) await inTurn(async () => announceKit(kit, await adminLink("/admin/enquiries")));
  }
}
