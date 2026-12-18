/**
 * "A pouch is born": the score for the first-visit intro.
 * One clock (seconds) drives everything, so the 3D scene, the captions and the hand-over to the page never drift apart.
 *
 *   0.0  a flat printed film slides in
 *   0.5  it folds along its base
 *   1.3  heat-seal jaws close on both sides
 *   1.95 the zipper is pressed shut, left to right
 *   2.6  the base pops out and the pouch stands up
 *   3.3  the camera pushes into the pouch and the page opens through it
 */
export const TOTAL = 4.0;
/** shorter run for the version without 3D */
export const LITE_TOTAL = 2.4;

export const STEPS = [
  { at: 0, word: "Printed." },
  { at: 0.5, word: "Folded." },
  { at: 1.3, word: "Sealed." },
  { at: 1.95, word: "Zipped." },
  { at: 2.65, word: "Ready." },
] as const;

export const stepAt = (t: number) => {
  let i = 0;
  for (let j = 0; j < STEPS.length; j++) if (t >= STEPS[j].at) i = j;
  return i;
};

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const out = (x: number) => 1 - Math.pow(1 - x, 3);
const inn = (x: number) => x * x * x;
/** settles a touch past the mark and back: the "pop" of the base opening */
const pop = (x: number) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2);

export type Pose = {
  enter: number;   // film slides into view
  fold: number;    // 0 flat sheet, 1 back panel folded up behind the front
  mouth: number;   // top of the pouch gapes open
  jaws: number;    // seal jaws: 0 away, 1 clamped on the side seals
  zip: number;     // zipper slider travel, 0 left to 1 right
  inflate: number; // 0 flat films, 1 full pouch with its base out
  stand: number;   // 0 lying back, 1 upright
  push: number;    // camera travel into the pouch
  spin?: number;   // extra turn about the upright axis, radians
  drop?: number;   // how far the pouch has sunk below its resting place, in pouch units
};

export function poseAt(t: number): Pose {
  return {
    enter: out(seg(t, 0, 0.55)),
    fold: inOut(seg(t, 0.5, 1.35)),
    mouth: inOut(seg(t, 1.0, 1.4)),
    jaws: out(seg(t, 1.3, 1.52)) - inOut(seg(t, 1.72, 1.98)),
    zip: inOut(seg(t, 1.95, 2.65)),
    inflate: pop(seg(t, 2.6, 3.25)),
    stand: inOut(seg(t, 2.5, 3.25)),
    push: inn(seg(t, 3.3, TOTAL)),
  };
}
