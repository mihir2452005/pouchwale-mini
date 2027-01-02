import "server-only";
import { and, asc, eq, gte, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { addWorkingDays, fmtDate } from "@/lib/catalog";
import { NO_TARGETS, WORK, WORK_IDS, doneToday, workOf, type Did, type Targets, type WorkId } from "@/lib/my-day";
import { indiaDay, isWorkingDay, workingDaysBetween } from "@/lib/pipeline";
import { STAGES, isStage, type Stage } from "@/lib/production";
import { listArtworkOrders, unreadChats } from "./artwork";
import { audit } from "./audit";
import type { Admin } from "./auth";
import { getDb, schema } from "./db";
import { designerList, ownOrdersOnly } from "./designers";
import { waitingInvoices } from "./invoices";
import { poWaitingCount } from "./item-codes";
import { OTHERS_KEPT, mergeForm, oneAtATime } from "./merge";
import { getClosed } from "./order-timer";
import { leadWaits } from "./queries";
import { CHECK_DAYS, DESIGN_DAYS } from "./team-reminders";

/**
 * Admin → My day: for each kind of work what waits, what is late, what was finished today and the target. Counted from
 * the same lists the work screens show, and from what people pressed (the audit log and the job steps).
 */

const KEY = "daily-targets";
const INVOICE_DAYS = 1, LEAD_DAYS = 1;
/** listed under "Do these first" */
const FIRST = 5;

export const TargetsInput = z.object(Object.fromEntries(WORK_IDS.map(id => [id, z.number("Enter a whole number.").int("Enter a whole number.").min(0, "A target can’t be below 0.").max(100_000, "That target is too high.")])) as Record<WorkId, z.ZodNumber>);

type Reader = Pick<ReturnType<typeof getDb>, "select">;
export async function getTargets(db: Reader = getDb()): Promise<Targets> {
  const s = schema.settings;
  const [row] = await db.select({ value: s.value }).from(s).where(eq(s.key, KEY)).limit(1);
  return { ...NO_TARGETS, ...(row?.value as Partial<Targets> | undefined) };
}

/** `was`: what the form showed when it was opened, so what a colleague saved since then is kept. */
export const saveTargets = (typed: Targets, was: unknown, admin: Admin): Promise<{ note?: string }> => oneAtATime(KEY, async tx => {
  const before = await getTargets(tx);
  const { value, others } = mergeForm(typed, was, before, k => `the target of ${WORK[k as WorkId]?.label ?? k}`);
  await tx.insert(schema.settings).values({ key: KEY, value, updatedBy: admin.id })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedBy: admin.id, updatedAt: new Date() } });
  await audit(admin, "targets.save", undefined, before, value);
  return others ? { note: OTHERS_KEPT } : {};
});

export type Waiting = { title: string; text: string; href: string; /** in words, when it is late */ late: string | null };
export type Work = {
  id: WorkId; todo: number; late: number; done: number; /** of those, finished by the person looking */ mine: number;
  /** 0 = none set */ target: number; note: string; /** the most urgent ones, late ones on top */ first: Waiting[];
  /** who finished how many today */ people: { name: string; n: number }[];
  /** the designers one by one, for whoever sees them all */ designers?: { name: string; todo: number; late: number; done: number; target: number }[];
};

type Row = Waiting & { owner?: string | null };
const lateText = (since: Date, now: Date, closed: ReadonlySet<string>) => {
  const n = workingDaysBetween(since, now, closed);
  return n ? `${n} working day${n === 1 ? "" : "s"} late` : "Late";
};
/** late ones on top; the rest stays in its order */
const urgent = (rows: Row[]) => [...rows.filter(r => r.late), ...rows.filter(r => !r.late)].slice(0, FIRST).map(({ title, text, href, late }) => ({ title, text, href, late }));

/** The jobs waiting at these stages, the one to dispatch first on top. */
async function jobsAt(stages: Stage[]) {
  const j = schema.productionJobs, o = schema.orders, c = schema.itemCodes;
  return getDb().select({ stage: j.stage, stageAt: j.stageAt, slot: j.slot, item: c.code, code: o.code, name: o.contactName, due: o.dispatchDueAt, stopped: o.timerStoppedAt })
    .from(j).innerJoin(o, eq(o.id, j.orderId)).leftJoin(c, and(eq(c.orderId, j.orderId), eq(c.slot, j.slot)))
    .where(and(inArray(j.stage, stages), ne(o.status, "cancelled"))).orderBy(sql`${o.dispatchDueAt} asc nulls last`, asc(j.stageAt));
}

/** The designs still to make, the longest waiting first. */
async function designsToMake() {
  const { rows } = await getDb().execute<{ code: string; name: string; slot: number; designer: string | null; at: string }>(sql`
    select o.code, o.contact_name as name, j.slot, c.designer_id as designer, case when j.art = 'changes' then j.updated_at else greatest(j.routed_at, c.assigned_at) end as at
    from production_jobs j join orders o on o.id = j.order_id left join order_chats c on c.order_id = o.id
    where j.art in ('designing', 'changes') and o.status <> 'cancelled' order by at`);
  return rows;
}

/** What was pressed today, oldest first. */
async function pressedToday(today: Date): Promise<Did[]> {
  const db = getDb(), a = schema.auditLog, s = schema.jobSteps;
  const [log, steps] = await Promise.all([
    db.select({ action: a.action, target: a.target, actor: a.actorId, variant: sql<string | null>`${a.after} ->> 'variant'`, before: sql<string | null>`${a.before} ->> 'status'`, after: sql<string | null>`${a.after} ->> 'status'` })
      .from(a).where(and(gte(a.createdAt, today), inArray(a.action, ["artwork.to_designer", "order.artwork_changes", "artwork.design_sent", "invoice.approve", "invoice.upload", "lead.update"]))).orderBy(asc(a.id)),
    db.select({ job: s.jobId, stage: s.stage, undone: s.undone, actor: s.actorId }).from(s).where(gte(s.createdAt, today)).orderBy(asc(s.createdAt)),
  ]);
  return [
    ...log.map(x => ({ action: x.action, key: x.action === "artwork.design_sent" ? `${x.target}/${x.variant}` : x.target ?? "", actor: x.actor, before: x.before, after: x.after })),
    ...steps.map(x => ({ action: `${x.undone ? "undo" : "stage"}.${x.stage}`, key: x.job, actor: x.actor })),
  ];
}

/** POs are made by themselves when a customer approves a design; an older order gets one by hand. */
async function posToday(today: Date) {
  const j = schema.productionJobs, o = schema.orders, n = sql<number>`count(*)::int`;
  const [[made], [typed]] = await Promise.all([
    getDb().select({ n }).from(j).where(and(isNotNull(j.poSeq), gte(j.approvedAt, today))),
    getDb().select({ n }).from(o).where(and(isNotNull(o.poNumber), gte(o.poSavedAt, today))),
  ]);
  return made.n + typed.n;
}

export async function myDay(admin: Admin, now = new Date()) {
  const ids = workOf(admin.permissions), has = (id: WorkId) => ids.includes(id), stages = STAGES.filter(has);
  const own = ownOrdersOnly(admin), today = indiaDay(now), tomorrow = new Date(today.getTime() + 24 * 3600000);
  const closed = await getClosed();
  const [targets, log, jobs, artwork, designs, designers, chats, poTodo, poDone, invoices, leads] = await Promise.all([
    getTargets(), pressedToday(today), stages.length ? jobsAt(stages) : [],
    has("artwork") ? listArtworkOrders({ tab: "check", limit: 1000, offset: 0 }) : null,
    has("design") ? designsToMake() : [], has("design") && !own ? designerList() : [], has("design") && own ? unreadChats(admin.id) : [],
    has("po") ? poWaitingCount() : 0, has("po") ? posToday(today) : 0,
    has("invoices") ? waitingInvoices() : [], has("enquiries") ? leadWaits() : [],
  ]);

  /** something that should be finished within `days` working days */
  const waits = (at: Date, days: number, r: Omit<Row, "late" | "text">, text = ""): Row => {
    const due = addWorkingDays(at, days, closed);
    return { ...r, text: [text, `waiting since ${fmtDate(at)}`].filter(Boolean).join(", "), late: due <= now ? lateText(due, now, closed) : null };
  };
  const job = (x: (typeof jobs)[number]): Row => ({
    title: x.item ?? x.code, href: `${WORK[x.stage as Stage].href}?q=${encodeURIComponent(x.item ?? x.code)}`,
    text: [x.item ? `order ${x.code}` : "", x.name, x.stopped ? "timer stopped" : x.due ? `dispatch by ${fmtDate(x.due)}` : ""].filter(Boolean).join(", "),
    late: !x.stopped && x.due && x.due < now ? lateText(x.due, now, closed) : null,
  });
  const rows: Partial<Record<WorkId, Row[]>> = {
    artwork: artwork?.rows.map(r => waits(new Date(r.sentAt ?? r.placedAt), CHECK_DAYS, { title: r.code, href: `/admin/artwork/${r.code}` }, r.name)),
    design: designs.filter(d => !own || d.designer === admin.id)
      .map(d => waits(new Date(d.at), DESIGN_DAYS, { title: d.code, href: `/admin/artwork/${d.code}`, owner: d.designer }, `variant ${d.slot}, ${d.name}`)),
    invoices: invoices.map(i => waits(i.at, INVOICE_DAYS, { title: i.number ?? `Order ${i.code}`, href: `/admin/invoices/${i.id}` }, i.number ? `e-invoice number (IRN) missing, ${i.name}` : i.name)),
    enquiries: leads.map(l => waits(l.at, LEAD_DAYS, { title: l.ref, href: `/admin/enquiries?q=${encodeURIComponent(l.ref)}` }, l.name)),
    ...Object.fromEntries(stages.map(s => [s, jobs.filter(x => x.stage === s).map(job)])),
  };
  const outToday = (s: Stage) => jobs.filter(x => x.stage === s && !x.stopped && x.due && x.due >= now && x.due < tomorrow).length;

  const done = doneToday(log);
  const actors = [...new Set(ids.flatMap(id => [...done[id].values()]))].filter(x => x !== null);
  const a = schema.adminUsers;
  const names = new Map(actors.length ? (await getDb().select({ id: a.id, name: a.name }).from(a).where(inArray(a.id, actors))).map(x => [x.id, x.name]) : []);
  const by = (id: WorkId, who: string) => [...done[id].values()].filter(x => x === who).length;

  const work = ids.map((id): Work => {
    const list = rows[id] ?? [], mine = by(id, admin.id), n = list.length;
    const base = { id, todo: n, late: list.filter(r => r.late).length, done: done[id].size, mine, target: targets[id], note: "", first: urgent(list), people: actors.map(x => ({ name: names.get(x) ?? "Removed login", n: by(id, x) })).filter(p => p.n).sort((x, y) => y.n - x.n) };
    if (id === "po") return { ...base, todo: poTodo, done: poDone, mine: 0, note: poTodo ? "Older orders that need a PO by hand" : "POs are made automatically" };
    if (id === "design") {
      if (own) return { ...base, done: mine, note: chats.length ? `${chats.length} ${chats.length === 1 ? "customer has" : "customers have"} written to you` : "" };
      const waiting = (who: string | null) => list.filter(r => (r.owner ?? null) === who), nobody = waiting(null).length;
      const shown = designers.filter(d => d.designerOnly || waiting(d.id).length || by("design", d.id))
        .map(d => ({ name: d.name, todo: waiting(d.id).length, late: waiting(d.id).filter(r => r.late).length, done: by("design", d.id), target: d.designerOnly ? targets.design : 0 }));
      return { ...base, designers: shown, target: shown.reduce((t, d) => t + d.target, 0), note: nobody ? `${nobody} without a designer` : "" };
    }
    const out = isStage(id) ? outToday(id) : 0;
    return { ...base, note: out ? `${out} to dispatch today` : "" };
  });
  return { work, targets, working: isWorkingDay(now, closed) };
}
