import { addWorkingDays, type ShopRules } from "./catalog";

/**
 * The steps an order takes by itself after its artwork is approved (src/server/pipeline.ts moves it; Admin → Orders
 * shows them and can hold them). The planned times are saved on the order when it is approved.
 */
export const AUTO_STEPS = [
  { status: "in_production", at: "autoProductionAt", hour: 10 },
  { status: "quality_check", at: "autoQualityAt", hour: 10 },
  // the evening of the last day: the team has the day to add the AWB number, or to hold the order
  { status: "dispatched", at: "autoDispatchAt", hour: 18 },
] as const;
type Step = (typeof AUTO_STEPS)[number];
export type AutoPlan = Record<Step["at"], Date>;
export type AutoOrder = { status: string; autoHeldAt: Date | null } & { [K in Step["at"]]: Date | null };

const IST = 330 * 60000, HOUR = 3600000;
/** Midnight at the start of that day in India. */
export const indiaDay = (d: Date) => new Date(Math.floor((d.getTime() + IST) / (24 * HOUR)) * 24 * HOUR - IST);
export const isWorkingDay = (d: Date) => new Date(d.getTime() + IST).getUTCDay() !== 0;

/** How far along an order is. Steps only ever move it forward; 0 = the steps don't touch it. */
const RANK: Record<string, number> = { artwork_approved: 1, in_production: 2, quality_check: 3, dispatched: 4, delivered: 5 };
export const rankOf = (status: string) => RANK[status] ?? 0;
const onTheWay = (status: string) => rankOf(status) >= 1 && rankOf(status) <= 3;

export function planFrom(approvedAt: Date, r: Pick<ShopRules, "productionDay" | "qualityDay" | "dispatchDays">): AutoPlan {
  const on = (day: number, hour: number) => new Date(indiaDay(addWorkingDays(approvedAt, Math.min(day, r.dispatchDays))).getTime() + hour * HOUR);
  return { autoProductionAt: on(r.productionDay, 10), autoQualityAt: on(r.qualityDay, 10), autoDispatchAt: on(r.dispatchDays, 18) };
}

/** The steps still to come, soonest first. Empty: an order without a plan, or one the steps don't touch any more. */
export function stepsLeft(o: AutoOrder) {
  if (!onTheWay(o.status)) return [];
  return AUTO_STEPS.flatMap(s => { const at = o[s.at]; return at && rankOf(s.status) > rankOf(o.status) ? [{ ...s, when: at }] : []; });
}

/** The steps whose time has come. None while the order is on hold. */
export const stepsDue = (o: AutoOrder, now: Date) => (o.autoHeldAt ? [] : stepsLeft(o).filter(s => s.when <= now));

/** Working days that began between two moments. */
export function workingDaysBetween(from: Date, to: Date) {
  let n = 0;
  for (let d = addWorkingDays(from, 1); indiaDay(d) <= to; d = addWorkingDays(d, 1)) n++;
  return n;
}

/** Which working day after the approval it is, from 1 to the `days` promised. The approval day itself still counts as 1. */
export const workingDayNumber = (approvedAt: Date, now: Date, days: number) => Math.min(Math.max(workingDaysBetween(approvedAt, now), 1), days);

/**
 * The plan after a hold: the steps still to come move later by the working days the order stood still, and by one more
 * day when the next one would otherwise already be over (so Continue never dispatches an order on the spot).
 */
export function planAfterHold(o: AutoOrder, now: Date): Partial<AutoPlan> {
  const left = stepsLeft(o);
  if (!o.autoHeldAt || !left.length) return {};
  const later = (d: Date, days: number) => (days ? addWorkingDays(d, days) : d);
  let days = workingDaysBetween(o.autoHeldAt, now);
  while (later(left[0].when, days) <= now) days++;
  return Object.fromEntries(left.map(s => [s.at, later(s.when, days)]));
}
