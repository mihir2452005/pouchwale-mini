/** One clock drives the whole intro: the 3D scene, the 2D fallback and the HUD all read the same seconds. */

export type Stage = {
  id: string;
  /** which general process step (STEPS) the chapter belongs to */
  node: number;
  /** which factory area the camera is in */
  station: number;
  title: string;
  line: string;
  start: number;
  dur: number;
};

/** the general process steps shown to the visitor: no machine names, just what happens and when */
export const STEPS = [
  { label: "Approved", days: "Before day 1", big: "00" },
  { label: "Quality check", days: "Day 7–8", big: "07–08" },
  { label: "Packing", days: "Day 9", big: "09" },
  { label: "Dispatch", days: "Day 9", big: "09" },
] as const;

/** the film: short chapters, cut fast. Several chapters can share one step (dispatch is three) */
const RAW: Omit<Stage, "start">[] = [
  { id: "artwork", node: 0, station: 0, title: "Artwork approved", line: "", dur: 2.2 },
  { id: "qc", node: 1, station: 7, title: "Quality check", line: "", dur: 1.8 },
  { id: "pack", node: 2, station: 9, title: "Packing", line: "", dur: 1.8 },
  { id: "load", node: 3, station: 9, title: "Dispatch", line: "", dur: 1.6 },
  { id: "depart", node: 3, station: 9, title: "Dispatch", line: "", dur: 1.3 },
  { id: "finale", node: 3, station: 9, title: "Manufactured with precision. Delivered with trust.", line: "Your packaging journey, completed in 9 days.", dur: 3.6 },
];

export const STAGES: Stage[] = RAW.reduce<Stage[]>((acc, s) => {
  const prev = acc[acc.length - 1];
  acc.push({ ...s, start: prev ? prev.start + prev.dur : 0 });
  return acc;
}, []);

export const TOTAL = STAGES[STAGES.length - 1].start + STAGES[STAGES.length - 1].dur;
export const FINALE = STAGES.length - 1;
export const STAGE = Object.fromEntries(STAGES.map((s, i) => [s.id, i])) as Record<string, number>;
/** distance between factory areas on the floor */
export const SPACING = 16;

export const stageIndex = (t: number) => {
  for (let i = STAGES.length - 1; i >= 0; i--) if (t >= STAGES[i].start) return i;
  return 0;
};

/** HUD timeline: each step spans every chapter that belongs to it */
export const NODE_COUNT = STEPS.length;
const NODE_RANGE = Array.from({ length: NODE_COUNT }, (_, n) => {
  const own = STAGES.filter(s => s.node === n);
  return [own[0].start, own[own.length - 1].start + own[own.length - 1].dur] as const;
});
export const nodeFill = (n: number, t: number) => clamp((t - NODE_RANGE[n][0]) / (NODE_RANGE[n][1] - NODE_RANGE[n][0]));

/** a short dip to black when the step changes; chapters inside one step are joined by straight cuts */
const DIP = 0.14;
export const dip = (t: number) => {
  let d = 0;
  for (let i = 1; i < STAGES.length; i++) {
    if (STAGES[i].node === STAGES[i - 1].node) continue;
    const k = 1 - Math.abs(t - STAGES[i].start) / DIP;
    if (k > d) d = k;
  }
  return smooth(clamp(d));
};

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
/** 0..1 progress of x between a and b */
export const seg = (x: number, a: number, b: number) => clamp((x - a) / (b - a));
export const smooth = (x: number) => x * x * (3 - 2 * x);
export const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
export const easeIn = (x: number) => x * x * x;
export const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
