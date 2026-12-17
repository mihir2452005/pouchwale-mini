import * as THREE from "three";
import { SPACING, STAGE, STAGES, clamp, smooth, stageIndex } from "../timeline";

/**
 * The edit. Each chapter is cut into one to three shots, like a real promo film: slow dolly moves on fixed lenses,
 * straight cuts inside a chapter, a short dip to black between chapters (drawn by the HUD).
 * A shot also says where its action starts, so a cut can skip time exactly the way film editing does:
 * the forklift is driving in one shot and already at the truck in the next.
 * Positions are local to the factory area the chapter is filmed in.
 */

type Cam = readonly [number, number, number, number, number, number]; // position xyz, target xyz
export type Shot = { t: number; a: number; from: Cam; to: Cam; fov: number; show?: readonly number[] };

const S: Record<string, Shot[]> = {
  artwork: [
    // establishing: the whole line, haze and daylight, people already at work
    { t: 0, a: 0.8, from: [-7.5, 5.2, 10.5, 9, 1.5, -1.5], to: [-6.8, 4.8, 10.0, 10, 1.45, -1.5], fov: 38, show: [0, 1, 2, 3] },
    // over the reviewer's shoulder: proof, stamp, approved
    { t: 0.8, a: 2.4, from: [-2.95, 1.66, 2.38, -1.95, 0.88, 1.25], to: [-2.87, 1.61, 2.31, -1.95, 0.86, 1.25], fov: 32 },
  ],
  qc: [
    // one move: the inspector lifts a sample and turns it in the light
    { t: 0, a: 0.25, from: [2.4, 1.75, 3.0, 0, 1.1, -0.1], to: [2.0, 1.7, 2.6, 0, 1.12, -0.1], fov: 34 },
  ],
  pack: [
    // the last bundle goes in and the flaps close, then the tape run seals it
    { t: 0, a: 0.2, from: [-4.6, 1.75, 5.3, -6, 0.95, 2.8], to: [-4.75, 1.71, 5.08, -6, 0.95, 2.8], fov: 32 },
    { t: 0.9, a: 2.0, from: [-5.2, 1.45, 4.1, -6, 1.02, 3.0], to: [-5.3, 1.43, 4.03, -6, 1.02, 3.0], fov: 28 },
  ],
  load: [
    // over the forklift: the last pallet goes into the truck
    { t: 0, a: 3.4, from: [-2.4, 2.8, 2.9, 1.0, 1.7, 0.3], to: [-2.2, 2.75, 2.75, 1.1, 1.7, 0.3], fov: 34 },
  ],
  depart: [
    // the cab, head on: key turned, engine on, headlights on
    { t: 0, a: 3.25, from: [11.6, 1.45, 4.0, 7.0, 1.75, 0.2], to: [11.4, 1.45, 3.87, 7.0, 1.75, 0.2], fov: 34 },
  ],
  finale: [
    // tracking with the truck as it pulls away through the open loading door
    { t: 0, a: 5.0, from: [6.5, 1.6, 6.4, 7.8, 1.7, 0], to: [13.5, 2.1, 5.6, 19, 2.0, 0], fov: 38 },
  ],
};

/**
 * Where a chapter's action jumps to once it is over, hidden by the cut: loading is finished (doors shut and locked)
 * before the truck is seen again, so nothing is still happening at its back when it drives off.
 */
const AFTER: Record<string, number> = { load: 9.0 };
/** areas that are no longer a chapter of their own still dress the background, held in their opening pose */
const IDLE = 0;

export const SHOTS: Shot[][] = STAGES.map(s => S[s.id]);

/** stage, shot and action-seconds at film time t */
export function shotAt(t: number) {
  const i = stageIndex(t), sec = t - STAGES[i].start, list = SHOTS[i];
  let k = 0;
  while (k < list.length - 1 && sec >= list[k + 1].t) k++;
  const shot = list[k];
  const end = k < list.length - 1 ? list[k + 1].t : STAGES[i].dur;
  return { i, k, shot, u: clamp((sec - shot.t) / (end - shot.t)), action: shot.a + (sec - shot.t) };
}

/** action-seconds for stage `id` at film time t (-1 before it starts; after it ends the action runs on, or jumps to AFTER) */
export function act(id: string, t: number) {
  const i = STAGE[id];
  if (i === undefined) return IDLE;
  const s = STAGES[i];
  if (t < s.start) return -1;
  if (t >= s.start + s.dur) {
    const list = SHOTS[i], last = list[list.length - 1], over = t - s.start - s.dur;
    return Math.max(last.a + (s.dur - last.t) + over, (AFTER[id] ?? 0) + over);
  }
  const list = SHOTS[i], sec = t - s.start;
  let k = 0;
  while (k < list.length - 1 && sec >= list[k + 1].t) k++;
  return list[k].a + (sec - list[k].t);
}

/** is factory area `station` on screen at time t */
export function stationOn(station: number, t: number) {
  const { i, shot } = shotAt(t);
  if (shot.show) return shot.show.includes(station);
  const home = STAGES[i].station;
  return Math.abs(station - home) <= 1;
}
export const stationX = (station: number) => station * SPACING;

/* ---------------------------------------------------------------- dispatch timing shared by the truck and the camera */

/** truck travel (metres) during departure; it pulls away from rest at action-second 5 of the departure */
export const truckDrive = (a: number) => {
  const tau = Math.max(0, a - 5);
  return 1.5 * tau * tau; // 3 m/s² away from rest: through the door before the page takes over
};
/** action-seconds of departure, continuous across the depart and finale chapters */
export const departAct = (t: number) => {
  const f = act("finale", t);
  return f >= 0 ? f : act("depart", t);
};

/* ---------------------------------------------------------------- camera */

const A = new THREE.Vector3(), B = new THREE.Vector3();
/** steadicam drift: a few slow sines, small enough to read as an operator, not as shake */
const drift = (t: number, out: THREE.Vector3, amp: number) =>
  out.set(Math.sin(t * 0.83) * 0.6 + Math.sin(t * 2.1 + 1) * 0.25, Math.sin(t * 1.13 + 2) * 0.5 + Math.sin(t * 2.9) * 0.15, Math.sin(t * 0.71 + 4) * 0.4).multiplyScalar(amp);

export function cameraAt(t: number, pos: THREE.Vector3, tgt: THREE.Vector3, portrait: boolean) {
  const { i, shot, u } = shotAt(t);
  const e = 0.6 * u + 0.4 * smooth(u);
  const f = shot.from, to = shot.to;
  pos.set(f[0] + (to[0] - f[0]) * e, f[1] + (to[1] - f[1]) * e, f[2] + (to[2] - f[2]) * e);
  tgt.set(f[3] + (to[3] - f[3]) * e, f[4] + (to[4] - f[4]) * e, f[5] + (to[5] - f[5]) * e);
  if (STAGES[i].id === "finale") {
    // follow the truck's cab until it reaches the door
    const cab = Math.min(19, 7.8 + truckDrive(departAct(t)));
    tgt.x = cab;
    pos.x = Math.min(pos.x, cab - 1.5);
  }
  const x = stationX(STAGES[i].station);
  pos.x += x; tgt.x += x;
  pos.add(drift(t, A, 0.018));
  tgt.add(drift(t + 7, B, 0.01));
  let fov = shot.fov;
  if (portrait) {
    // narrow screens: pull back along the lens axis and widen a little
    pos.sub(tgt).multiplyScalar(1.3).add(tgt);
    fov = Math.min(60, fov * 1.45);
  }
  return fov;
}
