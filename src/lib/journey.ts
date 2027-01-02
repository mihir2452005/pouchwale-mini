/**
 * The customer journey: the steps of the shop, in the order a customer takes them, and what they say about somebody.
 * Used by the shop (which step is on screen), the server and Admin → Customers.
 */
export const MAIN_STEPS = ["site", "design", "cart", "mobile", "address", "confirm", "pay", "order"] as const;
export const SIDE_STEPS = ["kit", "thanks", "account", "policy"] as const;
export type MainStep = (typeof MAIN_STEPS)[number];
export type Step = MainStep | (typeof SIDE_STEPS)[number];
/** What the shop may report. An order is written down by our own site, never on a browser's word. */
export const SHOWN_STEPS = ["site", "design", "cart", "mobile", "address", "confirm", "pay", ...SIDE_STEPS] as const;
export const STEP_LABEL: Record<Step, string> = {
  site: "Opened the site", design: "Designing the pouch", cart: "Cart", mobile: "Mobile number and OTP", address: "Delivery address",
  confirm: "Boxes to tick before paying", pay: "Payment window", order: "Order placed",
  kit: "Sample kit form", thanks: "Thank-you page", account: "Your orders", policy: "Policies",
};
export const isMain = (s: string): s is MainStep => (MAIN_STEPS as readonly string[]).includes(s);
const rank = (s: string) => (MAIN_STEPS as readonly string[]).indexOf(s);

/** A visit ends after this long without anything; somebody is "on the site now" this long after their last sign of life. */
export const VISIT_GAP_MIN = 30, NOW_MIN = 5;
export const DEFAULT_JOURNEY = { on: false, days: 7 };
export type JourneySettings = typeof DEFAULT_JOURNEY;

export type StepRow = { visitorId: string; visitAt: Date; step: string; ms: number; firstAt: Date; lastAt: Date; device: string | null };
export type Seen = "now" | "left" | "inactive";
export const SEEN_LABEL: Record<Seen, string> = { now: "On the site now", left: "Left", inactive: "Inactive" };

export const seenState = (onSite: Date | null, last: Date, now: Date, days: number): Seen =>
  onSite && now.getTime() - onSite.getTime() < NOW_MIN * 60_000 ? "now" : now.getTime() - last.getTime() > days * 864e5 ? "inactive" : "left";

/** "6 min 20 s" */
export function spent(ms: number) {
  const s = Math.round(ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} min` : m >= 10 ? `${m} min` : m ? `${m} min${s % 60 ? ` ${s % 60} s` : ""}` : `${s} s`;
}

/**
 * The steps that count now: those since the last order, once the customer is at the cart again. Until then the journey
 * that ended in that order is shown, because looking at the site again is not yet a new purchase.
 */
export function currentJourney<R extends Pick<StepRow, "step" | "firstAt">>(rows: R[], orders: Date[]) {
  const paid = orders.map(d => d.getTime()).sort((a, b) => b - a);
  const top = (list: R[]) => Math.max(-1, ...list.map(r => (r.step === "order" ? -1 : rank(r.step))));
  const after = rows.filter(r => r.firstAt.getTime() > (paid[0] ?? -Infinity));
  if (!paid.length || top(after) >= rank("cart")) {
    const t = top(after);
    return { rows: after, at: t < 0 ? null : MAIN_STEPS[t] };
  }
  return { rows: rows.filter(r => r.firstAt.getTime() <= paid[0] && r.firstAt.getTime() > (paid[1] ?? -Infinity)), at: "order" as MainStep };
}

/** One line per main step: done, where they are or stopped, or not reached. */
export function track(rows: StepRow[], at: MainStep | null) {
  return MAIN_STEPS.map((step, i) => {
    const mine = rows.filter(r => r.step === step);
    return {
      step, state: !at || i > rank(at) ? "not" as const : i < rank(at) || at === "order" ? "done" as const : "here" as const,
      firstAt: mine.length ? new Date(Math.min(...mine.map(r => r.firstAt.getTime()))) : null, ms: mine.reduce((a, r) => a + r.ms, 0),
    };
  });
}

/** The visits, newest first, each with its steps in the order they were opened. */
export function visitsOf<R extends StepRow>(rows: R[]) {
  const by = new Map<string, R[]>();
  for (const r of rows) { const k = `${r.visitorId} ${r.visitAt.getTime()}`; by.set(k, [...(by.get(k) ?? []), r]); }
  return [...by.values()].map(steps => ({
    at: steps[0].visitAt, lastAt: new Date(Math.max(...steps.map(s => s.lastAt.getTime()))), device: steps[0].device,
    ms: steps.reduce((a, s) => a + s.ms, 0), steps: steps.sort((a, b) => a.firstAt.getTime() - b.firstAt.getTime() || rank(a.step) - rank(b.step)),
  })).sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** People by the furthest step they reached (1 = the first of MAIN_STEPS); `here` of them are on the site at this moment. */
export type Furthest = { n: number; people: number; here: number };
export type StopRow = { step: MainStep; reached: number; continued: number; here: number; stopped: number; lost: number };
const share = (part: number, of: number) => (of > 0 ? (part / of) * 100 : 0);

/**
 * Where customers stop: everybody counts once, at the furthest step they reached. Somebody still on the site has not
 * stopped. `lost` is the share of those who reached a step and did not go on.
 */
export function stopsOf(rows: Furthest[]) {
  const sum = (ok: (r: Furthest) => boolean, of: "people" | "here") => rows.filter(ok).reduce((a, r) => a + r[of], 0);
  const steps: StopRow[] = MAIN_STEPS.map((step, i) => {
    const reached = sum(r => r.n > i, "people"), continued = sum(r => r.n > i + 1, "people");
    const here = step === "order" ? 0 : sum(r => r.n === i + 1, "here"), stopped = step === "order" ? 0 : reached - continued - here;
    return { step, reached, continued, here, stopped, lost: share(stopped, reached) };
  });
  const most = (list: StopRow[]) => list.reduce<StopRow | null>((a, r) => (r.stopped > (a?.stopped ?? 0) ? r : a), null);
  const visitors = steps[0].reached, orders = steps[steps.length - 1].reached;
  return { steps, visitors, orders, rate: share(orders, visitors), worst: most(steps), worstAfterCart: most(steps.slice(rank("cart"))) };
}
