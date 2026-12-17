import type * as THREE from "three";
import { clamp } from "../timeline";

/** Motion curves. Everything is a pure function of time, so any second of the film can be rendered on demand. */

/** minimum-jerk curve: how people move a hand from A to B */
export const mj = (x: number) => {
  x = clamp(x);
  return x * x * x * (10 + x * (-15 + 6 * x));
};

/** keyframes: [time, ...values]. Values ease between neighbours with minimum jerk and hold outside the range. */
export type Keys = readonly (readonly number[])[];
const scratch: number[] = [];
export function track(keys: Keys, t: number, out: number[] = scratch): number[] {
  const n = keys[0].length - 1;
  if (t <= keys[0][0]) {
    for (let j = 0; j < n; j++) out[j] = keys[0][j + 1];
    return out;
  }
  for (let k = 1; k < keys.length; k++) {
    if (t <= keys[k][0]) {
      const a = keys[k - 1], b = keys[k], e = mj((t - a[0]) / (b[0] - a[0]));
      for (let j = 0; j < n; j++) out[j] = a[j + 1] + (b[j + 1] - a[j + 1]) * e;
      return out;
    }
  }
  const last = keys[keys.length - 1];
  for (let j = 0; j < n; j++) out[j] = last[j + 1];
  return out;
}
export const track1 = (keys: Keys, t: number) => track(keys, t)[0];
export const trackV = (keys: Keys, t: number, v: THREE.Vector3) => {
  const o = track(keys, t);
  return v.set(o[0], o[1], o[2]);
};

/** trapezoid speed profile (accelerate, cruise, brake): distance 0..1 and speed relative to cruise */
export function ramp(t: number, t0: number, t1: number, acc = 0.4) {
  const T = t1 - t0, r = Math.min(acc, T / 2), v = 1 / (T - r), x = t - t0;
  if (x <= 0) return { d: 0, s: 0 };
  if (x >= T) return { d: 1, s: 0 };
  if (x < r) return { d: (0.5 * v * x * x) / r, s: x / r };
  if (x > T - r) return { d: 1 - (0.5 * v * (T - x) * (T - x)) / r, s: (T - x) / r };
  return { d: 0.5 * v * r + v * (x - r), s: 1 };
}

export const lerpAngle = (a: number, b: number, k: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
};

/** a walking route on the floor (x, z). Heading is smoothed so people round corners instead of snapping. */
export class Path {
  readonly cum: number[] = [0];
  readonly total: number;
  constructor(readonly pts: readonly (readonly [number, number])[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.total = this.cum[this.cum.length - 1];
  }
  point(d: number, out: { x: number; z: number }) {
    d = clamp(d, 0, this.total);
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < d) i++;
    const a = this.pts[i - 1], b = this.pts[i], len = this.cum[i] - this.cum[i - 1] || 1, k = (d - this.cum[i - 1]) / len;
    out.x = a[0] + (b[0] - a[0]) * k;
    out.z = a[1] + (b[1] - a[1]) * k;
    return out;
  }
  private pa = { x: 0, z: 0 };
  private pb = { x: 0, z: 0 };
  /** position plus a heading that looks ahead along the route */
  at(d: number, out: { x: number; z: number; yaw: number }) {
    this.point(d, out);
    const look = 0.35;
    const a = this.point(Math.min(d, this.total - look) - look * 0.2, this.pa);
    const b = this.point(Math.min(d + look, this.total), this.pb);
    const dx = b.x - a.x, dz = b.z - a.z;
    out.yaw = Math.hypot(dx, dz) > 1e-4 ? Math.atan2(dx, dz) : out.yaw;
    return out;
  }
}
