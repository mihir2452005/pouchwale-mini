import "server-only";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { addWorkingDays, endOfDayIndia, fmtDate, indiaDate } from "@/lib/catalog";
import { DEFAULT_WORKDAYS, WEEK, holidayDay, type Holiday, type OrderTimer, type WorkCalendar } from "@/lib/holidays";
import { AUTO_STEPS, indiaDay, isWorkingDay, moveDay, planAfterHold, rankOf, stepsLeft, workingDaysBetween } from "@/lib/pipeline";
import { audit } from "./audit";
import type { Admin } from "./auth";
import { getDb, schema } from "./db";
import { badRequest, notFound } from "./errors";
import type { Tx } from "./store";

/**
 * The dispatch timer of an order: the team can stop it, start it again and pick another date (Admin → an order), and
 * only the working days count (Admin → Holidays: the weekdays and the holidays). The date the customer sees is always orders.dispatch_due_at.
 */

const o = schema.orders, s = schema.settings, e = schema.orderEvents;
type Order = typeof o.$inferSelect;
type Reader = Pick<Tx, "select">;
const KEY = "holidays", DAYS_KEY = "workdays", DAY = 86400000, HOUR = 3600000;

/* ---------- working days and holidays ---------- */

export async function getCalendar(db: Reader = getDb()): Promise<WorkCalendar> {
  const rows = await db.select({ key: s.key, value: s.value }).from(s).where(inArray(s.key, [KEY, DAYS_KEY]));
  const of = (key: string) => rows.find(r => r.key === key)?.value;
  return { holidays: (of(KEY) as Holiday[] | undefined) ?? [], workdays: (of(DAYS_KEY) as number[] | undefined) ?? DEFAULT_WORKDAYS };
}
/** The days that don't count, as addWorkingDays reads them: weekdays off ("0" = Sunday) and dates. */
export const closedOn = (c: WorkCalendar): ReadonlySet<string> => new Set([...WEEK.filter(d => !c.workdays.includes(d)).map(String), ...c.holidays.map(h => h.date)]);
export const getClosed = async (db?: Reader) => closedOn(await getCalendar(db));

const running = (x: Pick<Order, "status">) => rankOf(x.status) >= 1 && rankOf(x.status) <= 3;
const DateText = z.iso.date("Pick a date.");
export const HolidaysInput = z.object({
  add: z.array(z.object({ from: DateText, to: DateText.or(z.literal("")).optional(), name: z.string().trim().min(2, "Write the name of the holiday or event.").max(80) })).max(60),
  remove: z.array(DateText).max(60),
  /** the weekdays the factory works, when they change */
  workdays: z.array(z.number().int().min(0).max(6)).min(1, "Tick at least one working day.").max(7).optional(),
  /** the admin saw which orders move */
  sure: z.boolean(),
});
export type OrderMove = { code: string; from: string; to: string };

/**
 * Adds or removes holidays, or changes the working days of the week. An order that is being made keeps the working days it has left, so its dispatch date moves;
 * the first call only lists those orders. Days that are over can't be changed: what was promised then stays.
 */
export async function saveHolidays(admin: Admin, input: unknown): Promise<{ message: string; moves: OrderMove[]; saved: boolean }> {
  const v = HolidaysInput.parse(input), now = new Date(), today = indiaDate(now), last = indiaDate(new Date(now.getTime() + 730 * DAY));
  const picked: Holiday[] = [];
  for (const { from, to, name } of v.add) {
    const end = to || from;
    if (from < today) throw badRequest("Pick today or a later date.");
    if (end < from) throw badRequest("The last day is before the first day.");
    if (end > last) throw badRequest("Pick a date within the next two years.");
    if (holidayDay(end).getTime() - holidayDay(from).getTime() > 31 * DAY) throw badRequest("A holiday can be at most 32 days long.");
    for (let d = holidayDay(from); indiaDate(d) <= end; d = new Date(d.getTime() + DAY)) picked.push({ date: indiaDate(d), name });
  }
  if (v.remove.some(d => d < today)) throw badRequest("A holiday that is over can't be removed.");
  if (!picked.length && !v.remove.length && !v.workdays) throw badRequest("Pick at least one holiday.");
  return getDb().transaction(async tx => {
    await tx.insert(s).values({ key: KEY, value: [] }).onConflictDoNothing();
    await tx.select({ key: s.key }).from(s).where(eq(s.key, KEY)).for("update"); // one change at a time
    const calendar = await getCalendar(tx), before = calendar.holidays, byDate = new Map(before.map(h => [h.date, h]));
    const workdays = v.workdays ? WEEK.filter(d => v.workdays!.includes(d)) : calendar.workdays;
    const days = picked.filter(h => isWorkingDay(holidayDay(h.date), closedOn({ workdays, holidays: [] })));
    if (picked.length && !days.length) throw badRequest("Your factory doesn't work on that weekday, so it is not counted anyway.");
    v.remove.forEach(d => byDate.delete(d));
    days.forEach(h => byDate.set(h.date, h));
    const next = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    const was = closedOn(calendar), is = closedOn({ workdays, holidays: next });

    const orders = await tx.select().from(o).where(and(inArray(o.status, ["artwork_approved", "in_production", "quality_check"]), isNotNull(o.dispatchDueAt))).orderBy(o.dispatchDueAt).for("update");
    const approvals = orders.length ? await tx.select({ orderId: e.orderId, at: sql<string>`max(${e.createdAt})` }).from(e)
      .where(and(inArray(e.orderId, orders.map(x => x.id)), eq(e.status, "artwork_approved"))).groupBy(e.orderId) : [];
    const moves: (OrderMove & { id: string; status: Order["status"]; patch: Partial<Order> })[] = [];
    for (const x of orders) {
      const due = x.dispatchDueAt!;
      if (!x.timerStoppedAt && due < now) continue; // late already: a change now does not change that
      // today still counts, unless the order was approved today
      const approvedAt = new Date(approvals.find(a => a.orderId === x.id)?.at ?? 0);
      const since = x.timerStoppedAt ?? new Date(Math.max(now.getTime() - DAY, approvedAt.getTime()));
      const move = (at: Date) => moveDay(at, since, was, since, is);
      const to = move(due);
      if (to.getTime() === due.getTime()) continue;
      const steps = Object.fromEntries(stepsLeft(x).filter(p => p.when > now).map(p => [p.at, move(p.when)]));
      moves.push({ id: x.id, status: x.status, code: x.code, from: fmtDate(due), to: fmtDate(to), patch: { dispatchDueAt: to, ...steps } });
    }
    const list = moves.map(({ code, from, to }) => ({ code, from, to }));
    if (moves.length && !v.sure) return { message: "", moves: list, saved: false };
    await tx.update(s).set({ value: next, updatedBy: admin.id, updatedAt: now }).where(eq(s.key, KEY));
    if (v.workdays) await tx.insert(s).values({ key: DAYS_KEY, value: workdays, updatedBy: admin.id })
      .onConflictDoUpdate({ target: s.key, set: { value: workdays, updatedBy: admin.id, updatedAt: now } });
    for (const m of moves) {
      await tx.update(o).set({ ...m.patch, updatedAt: now }).where(eq(o.id, m.id));
      await tx.insert(e).values({ orderId: m.id, status: m.status, note: `Dispatch date moved from ${m.from} to ${m.to}: the ${v.workdays ? "working days" : "holidays"} changed`, actorId: admin.id });
    }
    if (v.workdays) await audit(admin, "workdays.save", DAYS_KEY, { workdays: calendar.workdays }, { workdays, orders: list });
    if (days.length || v.remove.length) await audit(admin, "holidays.save", KEY, { removed: v.remove.map(d => before.find(h => h.date === d) ?? d) }, { added: days, orders: list });
    return { message: `Saved.${moves.length ? ` ${moves.length} order${moves.length === 1 ? "" : "s"} moved.` : ""}`, moves: list, saved: true };
  });
}

/* ---------- the timer of one order ---------- */

/** What the shop and the admin show about it; null when no timer runs. */
export function timerOf(x: Order, approvedAt: Date | string | null | undefined, calendar: WorkCalendar, now = new Date()): OrderTimer | null {
  if (!running(x) || !x.dispatchDueAt || !approvedAt) return null;
  const first = indiaDate(new Date(approvedAt)), last = indiaDate(x.dispatchDueAt);
  return {
    stoppedAt: x.timerStoppedAt?.toISOString() ?? null, pausedDays: x.timerPausedDays, edited: x.dueEdited,
    left: workingDaysBetween(x.timerStoppedAt ?? now, x.dispatchDueAt, closedOn(calendar)), workdays: calendar.workdays,
    holidays: calendar.holidays.filter(h => h.date > first && h.date <= last && isWorkingDay(holidayDay(h.date), closedOn({ ...calendar, holidays: [] }))),
  };
}

const Reason = z.string().trim().min(3, "Write a short reason. Only your team sees it.").max(300);

/** Runs `change` on an order whose timer runs, with the order locked, and writes it in the history. */
function onTimer(admin: Admin, id: string, action: string, change: (x: Order, closed: ReadonlySet<string>, now: Date) => { set: Partial<Order>; note: string; message: string }) {
  return getDb().transaction(async tx => {
    const now = new Date();
    const [x] = await tx.select().from(o).where(eq(o.id, z.uuid().parse(id))).for("update");
    if (!x) throw notFound("No such order.");
    if (!running(x) || !x.dispatchDueAt) throw badRequest("This order has no running timer. Reload the page.");
    const { set, note, message } = change(x, await getClosed(tx), now);
    await tx.update(o).set({ ...set, updatedAt: now }).where(eq(o.id, x.id));
    await tx.insert(e).values({ orderId: x.id, status: x.status, note, actorId: admin.id });
    await audit(admin, action, x.code, { dispatchDueAt: x.dispatchDueAt, timerStoppedAt: x.timerStoppedAt }, { ...set, note });
    return { message };
  });
}

export function stopTimer(admin: Admin, id: string, reason: unknown) {
  const why = Reason.parse(reason);
  return onTimer(admin, id, "order.timer_stop", (x, _closed, now) => {
    if (x.timerStoppedAt) throw badRequest("The timer is already stopped. Reload the page.");
    if (x.dispatchDueAt! < now) throw badRequest("The dispatch date has passed. Change the date instead.");
    // an order from before the production stages also moves by itself: that waits too
    return { set: { timerStoppedAt: now, ...(stepsLeft(x).length && !x.autoHeldAt && { autoHeldAt: now }) },
      note: `Timer stopped: ${why}`, message: "The timer is stopped. The customer sees “Timer paused”." };
  });
}

/** The working days left when it was stopped are counted again from today. */
export function startTimer(admin: Admin, id: string) {
  return onTimer(admin, id, "order.timer_start", (x, closed, now) => {
    if (!x.timerStoppedAt) throw badRequest("The timer is already running. Reload the page.");
    const plan = planAfterHold(x, now, closed);
    let due = moveDay(x.dispatchDueAt!, x.timerStoppedAt, closed, now, closed);
    if (plan.autoDispatchAt && plan.autoDispatchAt > due) due = endOfDayIndia(plan.autoDispatchAt);
    const paused = workingDaysBetween(x.timerStoppedAt, now, closed);
    return { set: { ...plan, autoHeldAt: null, timerStoppedAt: null, timerPausedDays: x.timerPausedDays + paused, dispatchDueAt: due },
      note: `Timer started again after ${paused} working day${paused === 1 ? "" : "s"}. Dispatch by ${fmtDate(due)}`, message: `The timer runs again. Dispatch by ${fmtDate(due)}.` };
  });
}

export function setDispatchDate(admin: Admin, id: string, input: unknown) {
  const v = z.object({ date: DateText, reason: Reason }).parse(input);
  return onTimer(admin, id, "order.dispatch_date", (x, closed, now) => {
    if (x.timerStoppedAt) throw badRequest("Start the timer first, then change the date.");
    const day = holidayDay(v.date), due = endOfDayIndia(day);
    if (v.date < indiaDate(now)) throw badRequest("Pick today or a later date.");
    if (day.getTime() > now.getTime() + 366 * DAY) throw badRequest("Pick a date within one year.");
    if (!isWorkingDay(day, closed)) throw badRequest("That is not a working day. Pick another day.");
    if (due.getTime() === x.dispatchDueAt!.getTime()) throw badRequest("That is already the dispatch date.");
    // the automatic steps of an older order never run after the new date, and it leaves on that evening
    const start = indiaDay(day).getTime();
    const steps = Object.fromEntries(stepsLeft(x).map(p => {
      const at = new Date(start + AUTO_STEPS.find(a => a.at === p.at)!.hour * HOUR);
      return [p.at, p.at !== "autoDispatchAt" ? (p.when < at ? p.when : at) : at > now ? at : due];
    }));
    return { set: { ...steps, dispatchDueAt: due, dueEdited: true },
      note: `Dispatch date changed from ${fmtDate(x.dispatchDueAt!)} to ${fmtDate(due)}: ${v.reason}`, message: `Saved. Dispatch by ${fmtDate(due)}.` };
  });
}

/** The date Start again would give, to show before it is pressed. */
export const dueIfStarted = (x: Order, closed: ReadonlySet<string>, now = new Date()) =>
  x.timerStoppedAt && x.dispatchDueAt ? moveDay(x.dispatchDueAt, x.timerStoppedAt, closed, now, closed) : null;
/** The next working days, for the date box. */
export const nextWorkingDay = (closed: ReadonlySet<string>, now = new Date()) => indiaDate(addWorkingDays(now, 1, closed));
