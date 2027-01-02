import { MAX_PATH, MAX_PAUSES, type DesignChoice, type DesignLook, type DesignProblem } from "@/lib/design-look";

/**
 * What happens in the pouch designer, for the customer journey. The designer says which screen is open and what is
 * chosen; JourneyTime adds the time and the pauses and sends it. Nothing is sent for somebody who never saw the designer.
 */
const fresh = (): DesignLook => ({
  look: `${Math.random().toString(36).slice(2, 12)}-${Date.now().toString(36)}`, added: false, path: [], ms: [0, 0, 0, 0, 0], pauses: [], problems: [],
  choice: { product: "", size: "", finish: "", qty: 0, variants: 1, total: null },
});
let now = fresh(), screen = 1, changed = false, pausedAt = 0;
/** In the cart: the designer is back at its first screen, and a new look starts once another screen is opened. */
let resting = false;
let finished: DesignLook[] = [];

export function setDesign(at: number, choice: DesignChoice, problems: DesignProblem[] = []) {
  if (resting && at !== 1 && at !== screen) resting = false;
  screen = at; now.choice = choice; changed = true;
  for (const p of problems) designProblem(p);
}
export function designProblem(p: DesignProblem) {
  if (!now.problems.includes(p)) { now.problems.push(p); changed = true; }
}
export function designAdded() {
  if (now.path.length) finished.push({ ...now, added: true });
  const { choice } = now;
  now = { ...fresh(), choice }; resting = true; changed = false; pausedAt = 0;
}

/** The designer is on screen and was used this long; true when another screen of it was opened. */
export function designUsed(ms: number) {
  if (resting) return false;
  const moved = now.path[now.path.length - 1] !== screen;
  if (moved) now.path = [...now.path, screen].slice(-MAX_PATH);
  now.ms[screen - 1] += ms; changed = true;
  return moved;
}
/** Nothing was touched since then; true the first time. */
export function designPaused(since: number) {
  if (pausedAt || resting || !now.path.length) return false;
  pausedAt = since; changed = true;
  now.pauses = [...now.pauses, { screen, ms: Date.now() - since, back: false }].slice(-MAX_PAUSES);
  return true;
}
export function designResumed() {
  if (!pausedAt) return;
  const last = now.pauses[now.pauses.length - 1];
  if (last) { last.ms = Date.now() - pausedAt; last.back = true; }
  pausedAt = 0; changed = true;
}

/** What has to be told, each look as it is now; give it back when it did not arrive. */
export function takeDesign(): DesignLook[] {
  const list = finished.splice(0, 3);
  if (changed && now.path.length) { list.push(structuredClone(now)); changed = false; }
  return list;
}
export function returnDesign(list: DesignLook[]) {
  finished = [...list.filter(l => l.added), ...finished].slice(0, 5);
  if (list.some(l => !l.added)) changed = true;
}
