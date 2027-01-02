import type { Step } from "./journey";

/**
 * Admin → Where customers stop: every slide of the shop as one box, and the buttons on it. The shop marks a button with
 * data-press="<name>" (components/layout/JourneyTime.tsx); a name that is not listed here is not kept.
 */
export const PRESS_LABEL = {
  "intro-order": "Order your pouch", "intro-kit": "Get a free sample kit",
  "menu-intro": "Menu: first slide", "menu-sample-kit": "Menu: sample kit", "menu-order": "Menu: designer", "menu-cart": "Menu: cart",
  "kit-start": "Started the form", "kit-otp": "Send OTP", "kit-again": "Send OTP again", "kit-verify": "Verify", "kit-send": "Send the form",
  "design-next-1": "Next: Size", "design-next-2": "Next: Finish", "design-next-3": "Next: Quantity", "design-next-4": "Next: Review",
  "design-back-2": "Back", "design-back-3": "Back", "design-back-4": "Back", "design-back-5": "Back", "design-add": "Add to cart",
  "cart-checkout": "Checkout", "cart-more": "Add another pouch", "cart-remove": "Remove a pouch",
  "mobile-otp": "Send OTP", "mobile-again": "Send OTP again", "mobile-verify": "Verify",
  "confirm-pay": "Pay",
} as const;
export type Press = keyof typeof PRESS_LABEL;
export const PRESSES = Object.keys(PRESS_LABEL) as [Press, ...Press[]];
export const isPress = (s: unknown): s is Press => typeof s === "string" && Object.hasOwn(PRESS_LABEL, s);

/** What takes somebody on from a box: a button, or a step that can only be reached from there. */
type Goal = { press: Press } | { then: "another" | "confirm" | "order"; label: string };
export type SlideBox = { id: string; title: string; goal: Goal; presses: Press[] } & ({ step: Step } | { screen: number });
const screen = (n: number, title: string, press: Press, ...more: Press[]): SlideBox => ({ id: `design-${n}`, title: `${n}. ${title}`, screen: n, goal: { press }, presses: [press, ...more] });

export const SLIDE_GROUPS: { title: string; boxes: SlideBox[] }[] = [
  { title: "Slides of the home page", boxes: [
    { id: "site", title: "Slide 1: Intro", step: "site", goal: { then: "another", label: "Went on to a slide or the cart" }, presses: ["intro-order", "intro-kit", "menu-intro", "menu-sample-kit", "menu-order", "menu-cart"] },
    { id: "kit", title: "Slide 2: Sample kit", step: "kit", goal: { press: "kit-send" }, presses: ["kit-start", "kit-otp", "kit-again", "kit-verify", "kit-send"] },
    { id: "design", title: "Slide 3: Designer", step: "design", goal: { press: "design-add" }, presses: ["design-next-1", "design-next-2", "design-next-3", "design-next-4", "design-add"] },
  ] },
  { title: "Inside the designer", boxes: [
    screen(1, "Pouch", "design-next-1"), screen(2, "Size", "design-next-2", "design-back-2"), screen(3, "Finish", "design-next-3", "design-back-3"),
    screen(4, "Quantity", "design-next-4", "design-back-4"), screen(5, "Review", "design-add", "design-back-5"),
  ] },
  { title: "Checkout", boxes: [
    { id: "cart", title: "Cart", step: "cart", goal: { press: "cart-checkout" }, presses: ["cart-checkout", "cart-more", "cart-remove"] },
    { id: "mobile", title: "Mobile and OTP", step: "mobile", goal: { press: "mobile-verify" }, presses: ["mobile-otp", "mobile-again", "mobile-verify"] },
    { id: "address", title: "Address", step: "address", goal: { then: "confirm", label: "Address filled in" }, presses: [] },
    { id: "confirm", title: "Boxes to tick", step: "confirm", goal: { press: "confirm-pay" }, presses: ["confirm-pay"] },
    { id: "pay", title: "Payment", step: "pay", goal: { then: "order", label: "Paid" }, presses: [] },
  ] },
];
export const SLIDE_BOXES = SLIDE_GROUPS.flatMap(g => g.boxes);

/** How long people stayed: under 10 seconds, up to a minute, up to 3 minutes, longer. */
export const STAY_LABEL = ["Under 10 s", "10 to 60 s", "1 to 3 min", "Over 3 min"] as const;
/** People who saw a part of the shop; `since`: those of them seen since presses are recorded. */
export type SeenRow = { key: string; people: number; since: number; ms: number; stay: number[]; on: number };
export type PressRow = { press: string; people: number; times: number };

const share = (part: number, of: number) => (of > 0 ? Math.min(100, (part / of) * 100) : null);

/** One box with its figures. `rate` is null while nothing can be said: nobody was there since presses are recorded. */
export function boxFigures(b: SlideBox, seen: SeenRow[], presses: PressRow[]) {
  const s = seen.find(x => x.key === b.id) ?? { key: b.id, people: 0, since: 0, ms: 0, stay: [0, 0, 0, 0], on: 0 };
  const did = b.presses.map(press => {
    const p = presses.find(x => x.press === press);
    return { press, label: PRESS_LABEL[press], people: p?.people ?? 0, times: p?.times ?? 0 };
  });
  const goal = b.goal, done = "then" in goal ? s.on : did.find(d => d.press === goal.press)!.people;
  return { ...s, did, done, label: "then" in goal ? goal.label : PRESS_LABEL[goal.press], rate: share(done, "then" in goal ? s.people : Math.max(s.since, done)) };
}
