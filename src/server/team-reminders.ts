import "server-only";
import { and, asc, eq, lt, ne, or, sql } from "drizzle-orm";
import { addWorkingDays, fmtDate } from "@/lib/catalog";
import { rupees } from "@/lib/invoice";
import { indiaDay } from "@/lib/pipeline";
import { STAGES, STAGE_LABEL } from "@/lib/production";
import { listArtworkOrders } from "./artwork";
import { getDb, schema } from "./db";
import { waitsForIrn } from "./invoices";
import { jobsInFactory } from "./production";
import { waitingForCustomer } from "./reminders";
import { adminLink, tellTeam } from "./team-mail";
import { stageLogins, tickedFor } from "./team-people";

/**
 * What stands still, looked up once each working morning (pipeline.ts): artwork nobody checked, designs not made,
 * customers who do not answer and invoices not approved. Whoever has to act gets their own list, and the people ticked
 * for the morning list see all of it.
 */

/** working days before it counts as standing still */
export const CHECK_DAYS = 1, DESIGN_DAYS = 2;
/** the customer had both reminders by then (reminders.ts) */
const CUSTOMER_DAYS = 5;
const SHOWN = 30;

const o = schema.orders, v = schema.invoices;
type Line = { text: string; designer?: string };
const lines = (all: string[]) => [...all.slice(0, SHOWN), ...(all.length > SHOWN ? [`and ${all.length - SHOWN} more`] : [])].map(t => `- ${t}`).join("\n");
const since = (at: Date | string) => `since ${fmtDate(new Date(at))}`;

/**
 * The jobs at each stage this morning. Every stage is emailed its own list; the answer is all five, for the morning
 * list. No prices, phone numbers or addresses in it.
 */
export async function factoryToday(now: Date) {
  const [jobs, logins, all] = await Promise.all([jobsInFactory(), stageLogins(), tickedFor("dispatch")]);
  const stages = STAGES.map(stage => ({ stage, label: STAGE_LABEL[stage], jobs: jobs.filter(x => x.stage === stage) }));
  const count = (n: number) => `${n} job${n === 1 ? "" : "s"}`;
  const line = (x: (typeof jobs)[number]) => [
    `${!x.order.timerStopped && x.order.dueAt && x.order.dueAt < now ? "LATE: " : ""}${x.code}`, `PO ${x.po}`, `order ${x.order.code}`, x.order.name, `${x.pouches.toLocaleString("en-IN")} pouches`,
    ...(x.stageAt ? [`here since ${fmtDate(x.stageAt)}`] : []), ...(x.order.timerStopped ? ["timer stopped"] : x.order.dueAt ? [`dispatch by ${fmtDate(x.order.dueAt)}`] : []),
  ].join(", ");
  for (const { stage, label, jobs } of stages) {
    if (!jobs.length) continue;
    const link = await adminLink(`/admin/production/${stage}`);
    await tellTeam("production", {
      subject: `${label} today: ${count(jobs.length)}`,
      text: [`These wait in ${label} this morning. The first one has to be dispatched first.`, lines(jobs.map(line)), link ? `Open the list: ${link}` : "Open the list in the admin panel under Production."].join("\n\n"),
    }, null, { only: logins[stage].map(x => x.email), not: all });
  }
  return {
    count: jobs.length,
    parts: jobs.length ? [`FACTORY THIS MORNING\n${stages.map(s => `${s.label}: ${count(s.jobs.length)}`).join("\n")}`, ...stages.filter(s => s.jobs.length).map(s => `In ${s.label}\n${lines(s.jobs.map(line))}`)] : [],
  };
}

export async function remindTeam(now: Date, closed: ReadonlySet<string>) {
  const stands = (at: Date | string, days: number) => addWorkingDays(new Date(at), days, closed) <= now;
  const invoice = { code: o.code, name: o.contactName, number: v.number, total: v.total, at: v.updatedAt, status: v.status };
  const [toCheck, designs, silent, invoices] = await Promise.all([
    listArtworkOrders({ tab: "check", limit: 200, offset: 0 }),
    getDb().execute<{ code: string; name: string; designer: string | null; email: string | null; at: string }>(sql`
      select o.code, o.contact_name as name, d.name as designer, d.email, min(case when j.art = 'changes' then j.updated_at else greatest(j.routed_at, c.assigned_at) end) as at
      from production_jobs j join orders o on o.id = j.order_id left join order_chats c on c.order_id = o.id left join admin_users d on d.id = c.designer_id and d.enabled
      where j.art in ('designing', 'changes') and o.status <> 'cancelled' group by o.code, o.contact_name, d.name, d.email order by at`),
    waitingForCustomer(now.getTime() - CUSTOMER_DAYS * 86400000),
    getDb().select(invoice).from(v).innerJoin(o, eq(o.id, v.orderId))
      .where(and(eq(v.closed, false), lt(v.updatedAt, indiaDay(now)), or(and(eq(v.kind, "invoice"), ne(v.status, "approved"), ne(o.status, "cancelled")), waitsForIrn))).orderBy(asc(v.updatedAt)).limit(200),
  ]);

  const check = toCheck.rows.filter(r => stands(r.sentAt ?? r.placedAt, CHECK_DAYS)).map(r => `${r.code}, ${r.name}, ${since(r.sentAt ?? r.placedAt)}`);
  const design: Line[] = designs.rows.filter(r => !r.email || stands(r.at, DESIGN_DAYS)).map(r => ({ text: `${r.code}, ${r.name}, ${since(r.at)}`, designer: r.email ?? undefined, by: r.designer }))
    .map(r => ({ text: `${r.text}${r.by ? `, with ${r.by}` : ", NO DESIGNER: choose one"}`, designer: r.designer }));
  const files = silent.filter(r => r.kind === "artworkReminder"), answers = silent.filter(r => r.kind === "approvalReminder");
  const call = (r: (typeof silent)[number]) => `${r.code}, ${r.name}, ${r.mobile}, ${since(r.since)}`;
  const toApprove = invoices.filter(r => r.status === "draft"), back = invoices.filter(r => r.status === "sent_back"), irn = invoices.filter(r => r.status === "approved");

  const all = await tickedFor("dispatch");
  const link = async (path: string, where: string) => { const l = await adminLink(path); return l ? `Open the list: ${l}` : `Open the list in the admin panel under ${where}.`; };
  const artwork = await link("/admin/artwork", "Artwork");
  if (check.length) await tellTeam("artwork", {
    subject: `Artwork still to check: ${check.length}`,
    text: [`This artwork is in, but it is not with a designer yet. Check it and send it on.`, lines(check), artwork].join("\n\n"),
  }, null, { not: all });
  for (const email of new Set(design.flatMap(d => d.designer ?? []))) {
    const mine = design.filter(d => d.designer === email);
    await tellTeam("design", {
      subject: `Designs still to make: ${mine.length}`,
      text: [`The customer waits for your design of ${mine.length > 1 ? "these orders" : "this order"}.`, lines(mine.map(d => d.text.replace(/, with .*$/, ""))), artwork].join("\n\n"),
    }, null, { only: email, not: all });
  }
  if (toApprove.length || irn.length) await tellTeam("invoices", {
    subject: `Invoices waiting for you: ${toApprove.length + irn.length}`,
    text: [
      ...(toApprove.length ? [`To approve, or the parcel leaves without its invoice:\n${lines(toApprove.map(r => `Order ${r.code}, ${r.name}, ${rupees(r.total)}, ${since(r.at)}`))}`] : []),
      ...(irn.length ? [`Approved, but the e-invoice number (IRN) is missing, so the customer has not got it:\n${lines(irn.map(r => `${r.number}, order ${r.code}, ${r.name}, ${since(r.at)}`))}`] : []),
      await link("/admin/invoices", "Invoices"),
    ].join("\n\n"),
  }, null, { not: all });

  const part = (title: string, list: string[]) => (list.length ? [`${title}\n${lines(list)}`] : []);
  return {
    count: check.length + design.length + silent.length + invoices.length,
    parts: [
      ...part("Artwork not checked yet", check),
      ...part("Design not made yet", design.map(d => d.text)),
      ...part(`Design waiting for the customer’s approval for ${CUSTOMER_DAYS} days or more: call them`, answers.map(call)),
      ...part(`Artwork not sent by the customer for ${CUSTOMER_DAYS} days or more: call them`, files.map(call)),
      ...part("Invoice sent back: correct the order, then send it to the accountant again", back.map(r => `${r.code}, ${r.name}, ${since(r.at)}`)),
      ...part("Invoice waiting for the accountant", [...toApprove, ...irn].map(r => `${r.code}, ${r.name}, ${since(r.at)}`)),
    ],
  };
}
