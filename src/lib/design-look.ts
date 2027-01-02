/**
 * Inside the step "Designing the pouch" of the customer journey (src/lib/journey.ts): one look is one pouch being
 * designed, from the first screen of the designer until it is in the cart or the customer is gone.
 */
export const DESIGN_SCREENS = ["Pouch", "Size", "Finish", "Quantity", "Review"] as const;
/** The price did not load · a quantity was full for the day · every quantity was · the cart can hold no more */
export const DESIGN_PROBLEMS = ["price", "some-full", "all-full", "cart-full"] as const;
export type DesignProblem = (typeof DESIGN_PROBLEMS)[number];
export const PROBLEM_LABEL: Record<DesignProblem, string> = {
  price: "The price did not load", "some-full": "A quantity was full for the day", "all-full": "All quantities were full for the day", "cart-full": "The cart was full",
};

/** What was chosen when it was last reported; `total` is the price on screen in paise, null without one. */
export type DesignChoice = { product: string; size: string; finish: string; qty: number; variants: number; total: number | null };
/** More than a minute without a touch on a screen; `back`: they went on afterwards. */
export type DesignPause = { screen: number; ms: number; back: boolean };
/** Screens are 1 to 5. `path`: the screens in the order they were opened; `ms`: the time used on each of the five. */
export type DesignData = { path: number[]; ms: number[]; pauses: DesignPause[]; choice: DesignChoice; problems: DesignProblem[] };
export type DesignLook = DesignData & { look: string; added: boolean };
export const MAX_PATH = 30, MAX_PAUSES = 10;

/** How often they went back to an earlier screen; with a screen: from that one. */
export const wentBack = (path: number[], from?: number) => path.filter((s, i) => i > 0 && s < path[i - 1] && (!from || path[i - 1] === from)).length;

/** A look with what became of the customer: `left` stopped at designing, `here` is designing at this moment. Newest first. */
export type DesignRow = DesignData & { who: string; left: boolean; here: boolean };

/** Admin → Where customers stop: everybody once on each screen they opened; who left counts at the last screen they were on. */
export function designStops(rows: DesignRow[]) {
  const by = new Map<string, DesignRow[]>();
  for (const r of rows) by.set(r.who, [...(by.get(r.who) ?? []), r]);
  const people = [...by.values()], lastOf = (p: DesignRow[]) => p[0].path[p[0].path.length - 1], gone = people.filter(p => p[0].left);
  const screens = DESIGN_SCREENS.map((name, i) => {
    const n = i + 1, opened = people.filter(p => p.some(r => r.path.includes(n)));
    const pauses = people.map(p => p.flatMap(r => r.pauses.filter(x => x.screen === n))).filter(x => x.length);
    const left = gone.filter(p => lastOf(p) === n).length;
    return {
      name, opened: opened.length, left, lost: opened.length ? (left / opened.length) * 100 : 0, here: people.filter(p => p[0].here && lastOf(p) === n).length,
      ms: opened.length ? opened.reduce((a, p) => a + p.reduce((b, r) => b + (r.ms[i] ?? 0), 0), 0) / opened.length : 0,
      paused: pauses.length, cameBack: pauses.filter(x => x.every(y => y.back)).length, back: people.filter(p => p.some(r => wentBack(r.path, n))).length,
    };
  });
  const count = (of: (c: DesignChoice) => string) => {
    const m = new Map<string, number>();
    for (const p of gone) { const k = of(p[0].choice); m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m].map(([value, n]) => ({ value, people: n })).sort((a, b) => b.people - a.people);
  };
  const prices = gone.flatMap(p => p[0].choice.total ?? []);
  return {
    people: people.length, left: gone.length, screens, worst: screens.reduce<(typeof screens)[number] | null>((a, s) => (s.left > (a?.left ?? 0) ? s : a), null),
    choices: { size: count(c => c.size), finish: count(c => c.finish), product: count(c => c.product), qty: count(c => String(c.qty)), price: prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null },
    problems: DESIGN_PROBLEMS.map(problem => {
      const met = people.filter(p => p.some(r => r.problems.includes(problem)));
      return { problem, people: met.length, left: met.filter(p => p[0].left).length };
    }).filter(x => x.people),
  };
}
export type DesignStops = ReturnType<typeof designStops>;
