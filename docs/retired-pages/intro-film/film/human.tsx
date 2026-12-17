"use client";

/**
 * Factory staff. Each worker is an articulated figure (pelvis, spine, head, two-bone arms and legs) posed every frame
 * by a small script: where to stand or walk, where each hand should be, where to look. Arms and legs are solved with
 * two-bone IK, so hands land exactly on the handle, the stamp or the carton they are working with, and feet never
 * slide while walking. Proportions are adult (about 1.73 m); faces are kept simple and mostly seen at a distance,
 * the way a documentary crew would film people at work.
 */

import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { clamp } from "../timeline";
import { useArea, useFilm } from "./context";
import { Path, ramp, lerpAngle } from "./motion";
import { stationOn } from "./shots";

export type Look = {
  skin: number; shirt: number; pants?: number;
  wear?: "vest" | "lime" | "coat" | "shirt";
  hat?: "white" | "yellow" | "cap" | "none";
  gloves?: boolean; glasses?: boolean; seed: number;
};

export type Body = {
  pos: THREE.Vector3; yaw: number;
  /** metres walked (drives the gait cycle) and how much of a walk to show (0 standing, 1 walking) */
  walk: number; gait: number;
  crouch: number; lean: number; twist: number;
  sit: number; seatH: number; feetFwd: number;
  look: THREE.Vector3; lookW: number;
  /** hand targets in the parent's space; reach = how far each hand goes to its target (0 = relaxed) */
  hand: [THREE.Vector3, THREE.Vector3]; reach: [number, number];
};
export const L = 0, R = 1;

export const newBody = (): Body => ({
  pos: new THREE.Vector3(), yaw: 0, walk: 0, gait: 0, crouch: 0, lean: 0, twist: 0, sit: 0, seatH: 0.48, feetFwd: 0.42,
  look: new THREE.Vector3(), lookW: 0, hand: [new THREE.Vector3(), new THREE.Vector3()], reach: [0, 0],
});
function reset(b: Body) {
  b.gait = 0; b.crouch = 0; b.lean = 0; b.twist = 0; b.sit = 0; b.lookW = 0; b.reach[0] = 0; b.reach[1] = 0;
}

/* ---------------------------------------------------------------- script helpers */

const pt = { x: 0, z: 0, yaw: 0 };
/** walk a route between t0 and t1 (accelerate, cruise, brake); returns 0..1 progress */
export function walkRoute(b: Body, path: Path, t: number, t0: number, t1: number, startYaw?: number) {
  const r = ramp(t, t0, t1, 0.45);
  pt.yaw = startYaw ?? b.yaw;
  path.at(r.d * path.total, pt);
  b.pos.x = pt.x; b.pos.z = pt.z;
  b.yaw = pt.yaw;
  b.walk = r.d * path.total;
  b.gait = clamp(r.s * 1.2);
  return r.d;
}
/** turn on the spot toward a heading between t0 and t1 */
export function turn(b: Body, from: number, to: number, t: number, t0: number, t1: number) {
  const k = clamp((t - t0) / (t1 - t0));
  b.yaw = lerpAngle(from, to, k * k * (3 - 2 * k));
}
export const headingTo = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(tx - fx, tz - fz);
export function reach(b: Body, side: number, x: number, y: number, z: number, w = 1) {
  b.hand[side].set(x, y, z);
  b.reach[side] = w;
}
export function lookAt(b: Body, x: number, y: number, z: number, w = 1) {
  b.look.set(x, y, z);
  b.lookW = w;
}

/* ---------------------------------------------------------------- body geometry (shared by every worker) */

const SEG = { thigh: 0.43, shin: 0.43, upper: 0.29, fore: 0.27 };
let G: ReturnType<typeof makeGeo> | null = null;
/** the body geometry, built on first use and shared by every worker */
const bodyGeo = () => (G ??= makeGeo());
function makeGeo() {
  const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 12);
  const hat = new THREE.SphereGeometry(0.118, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  return {
    thigh: cap(0.072, SEG.thigh), shin: cap(0.055, SEG.shin), upper: cap(0.05, SEG.upper), fore: cap(0.042, SEG.fore),
    pelvis: cap(0.125, 0.1), abdomen: cap(0.13, 0.12), chest: cap(0.155, 0.17), vest: cap(0.163, 0.21), coat: cap(0.165, 0.62),
    neck: new THREE.CylinderGeometry(0.045, 0.05, 0.12, 14), skull: new THREE.SphereGeometry(0.1, 24, 18), hat,
    brim: new THREE.CylinderGeometry(0.122, 0.124, 0.01, 24), small: new THREE.SphereGeometry(1, 12, 8), box: new THREE.BoxGeometry(1, 1, 1),
    hand: new THREE.BoxGeometry(0.08, 0.1, 0.034), thumb: cap(0.014, 0.04), boot: new THREE.BoxGeometry(0.11, 0.09, 0.28),
  };
}

/* ---------------------------------------------------------------- solver scratch */

const UP = new THREE.Vector3(0, 1, 0);
const v = () => new THREE.Vector3();
const S = {
  pelvis: v(), up: v(), left: v(), fwd: v(), q: new THREE.Quaternion(), qi: new THREE.Quaternion(), hq: new THREE.Quaternion(), e: new THREE.Euler(),
  sh: [v(), v()], hip: [v(), v()], elbow: [v(), v()], wrist: [v(), v()], knee: [v(), v()], ankle: [v(), v()],
  tgt: v(), pole: v(), rest: v(), d: v(), p: v(), dir: v(), x: v(), z: v(), m: new THREE.Matrix4(), head: v(), lt: v(),
};

/** two-bone IK: joint position on the side of `pole`, end clamped to reach */
function solve2(root: THREE.Vector3, target: THREE.Vector3, a: number, b: number, pole: THREE.Vector3, joint: THREE.Vector3, end: THREE.Vector3) {
  const d = S.d.subVectors(target, root);
  const dist = clamp(d.length(), Math.abs(a - b) + 1e-3, a + b - 1e-3);
  d.normalize();
  const cosA = (a * a + dist * dist - b * b) / (2 * a * dist), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const p = S.p.copy(pole).addScaledVector(d, -pole.dot(d));
  if (p.lengthSq() < 1e-8) p.set(0, 0, 1);
  p.normalize();
  joint.copy(root).addScaledVector(d, a * cosA).addScaledVector(p, a * sinA);
  end.copy(root).addScaledVector(d, dist);
}
function bone(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  o.position.addVectors(a, b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(UP, S.dir.subVectors(b, a).normalize());
}

/** gait: no-slide foot placement. Stance moves back at body speed, swing lifts and travels forward. */
const CYCLE = 1.36;
function footAt(phase: number, out: { z: number; lift: number }) {
  const c = phase - Math.floor(phase), Lh = CYCLE / 4;
  if (c < 0.5) { out.z = Lh - (c / 0.5) * 2 * Lh; out.lift = 0; }
  else { const s = (c - 0.5) / 0.5, e = s * s * (3 - 2 * s); out.z = -Lh + e * 2 * Lh; out.lift = Math.sin(Math.PI * s) * 0.085; }
  return out;
}
const FT = [{ z: 0, lift: 0 }, { z: 0, lift: 0 }];

type Parts = Record<"root" | "torso" | "head" | "upperL" | "upperR" | "foreL" | "foreR" | "handL" | "handR" | "thighL" | "thighR" | "shinL" | "shinR" | "bootL" | "bootR", THREE.Object3D | null>;

function pose(b: Body, P: Parts, t: number, seed: number) {
  const root = P.root!;
  root.position.copy(b.pos);
  root.rotation.y = b.yaw;
  const cy = Math.cos(b.yaw), sy = Math.sin(b.yaw);
  const toLocal = (w: THREE.Vector3, out: THREE.Vector3) => {
    const dx = w.x - b.pos.x, dz = w.z - b.pos.z;
    return out.set(dx * cy - dz * sy, w.y - b.pos.y, dx * sy + dz * cy);
  };

  const g = b.gait, still = (1 - g) * (1 - b.sit), ph = b.walk / CYCLE;
  footAt(ph, FT[0]); footAt(ph + 0.5, FT[1]);

  // pelvis
  const bob = -0.03 * g * (0.5 + 0.5 * Math.cos(4 * Math.PI * ph));
  const sway = 0.022 * g * Math.sin(2 * Math.PI * ph) + 0.012 * still * Math.sin(t * 0.55 + seed);
  const standY = 0.98 - b.crouch * 0.34 + bob;
  S.pelvis.set(sway, standY + (b.seatH + 0.09 - standY) * b.sit, -0.05 * b.sit - 0.06 * b.crouch);

  // spine
  S.e.set(b.lean + 0.05 * g + 0.25 * b.crouch - 0.04 * b.sit, b.twist + 0.07 * g * Math.sin(2 * Math.PI * ph), 0, "YXZ");
  S.q.setFromEuler(S.e);
  S.up.set(0, 1, 0).applyQuaternion(S.q);
  S.left.set(1, 0, 0).applyQuaternion(S.q);
  S.fwd.set(0, 0, 1).applyQuaternion(S.q);
  const breath = 0.004 * Math.sin(t * 1.7 + seed);
  P.torso!.position.copy(S.pelvis);
  P.torso!.quaternion.copy(S.q);

  // head: turn toward the look target within a natural range, with small idle motion
  S.head.copy(S.pelvis).addScaledVector(S.up, 0.56 + breath);
  let hy = 0.12 * Math.sin(t * 0.37 + seed * 3) * (1 - b.lookW), hp = 0.06 + 0.04 * Math.sin(t * 0.61 + seed);
  if (b.lookW > 0) {
    toLocal(b.look, S.lt).sub(S.head);
    S.qi.copy(S.q).invert();
    S.lt.applyQuaternion(S.qi);
    const yy = clamp(Math.atan2(S.lt.x, S.lt.z), -1.2, 1.2), pp = clamp(Math.atan2(-S.lt.y + 0.1, Math.hypot(S.lt.x, S.lt.z)), -0.5, 0.85);
    hy += (yy - hy) * b.lookW; hp += (pp - hp) * b.lookW;
  }
  P.head!.position.copy(S.head);
  S.e.set(hp, hy, 0, "YXZ");
  P.head!.quaternion.copy(S.q).multiply(S.hq.setFromEuler(S.e));

  // arms
  for (let s = 0; s < 2; s++) {
    const side = s === 0 ? 1 : -1;
    const sh = S.sh[s].copy(S.pelvis).addScaledVector(S.up, 0.43 + breath).addScaledVector(S.left, side * 0.175);
    // relaxed: hanging with a slight bend and swing; seated: resting on the thighs
    const swing = -0.17 * g * (FT[s].z / (CYCLE / 4));
    S.rest.copy(sh).addScaledVector(S.up, -0.5).addScaledVector(S.left, side * 0.06).addScaledVector(S.fwd, 0.05 + swing);
    if (b.sit > 0) {
      S.tgt.copy(S.pelvis).addScaledVector(S.fwd, 0.3).addScaledVector(S.left, side * 0.13);
      S.tgt.y += 0.1;
      S.rest.lerp(S.tgt, b.sit);
    }
    const w = b.reach[s];
    if (w > 0) {
      toLocal(b.hand[s], S.tgt);
      // aim the wrist a hand's length short of the grip point
      S.dir.subVectors(sh, S.tgt).normalize();
      S.tgt.addScaledVector(S.dir, 0.07);
      S.rest.lerp(S.tgt, w);
    }
    S.pole.copy(S.fwd).multiplyScalar(-1 + 0.8 * w).addScaledVector(S.left, side * (0.35 + 0.6 * w)).addScaledVector(S.up, -0.25 - 0.9 * w);
    solve2(sh, S.rest, SEG.upper, SEG.fore, S.pole, S.elbow[s], S.wrist[s]);
    const upper = s === 0 ? P.upperL! : P.upperR!, fore = s === 0 ? P.foreL! : P.foreR!, hand = s === 0 ? P.handL! : P.handR!;
    bone(upper, sh, S.elbow[s]);
    bone(fore, S.elbow[s], S.wrist[s]);
    // hand: continues the forearm, palm facing the body's midline
    const y = S.dir.subVectors(S.wrist[s], S.elbow[s]).normalize();
    const x = S.x.copy(S.left).multiplyScalar(side).addScaledVector(y, -S.left.dot(y) * side).normalize();
    const z = S.z.crossVectors(x, y).normalize();
    S.m.makeBasis(x, y, z);
    hand.quaternion.setFromRotationMatrix(S.m);
    hand.position.copy(S.wrist[s]).addScaledVector(y, 0.055);
  }

  // legs
  for (let s = 0; s < 2; s++) {
    const side = s === 0 ? 1 : -1;
    const hip = S.hip[s].set(S.pelvis.x + side * 0.092, S.pelvis.y - 0.06, S.pelvis.z);
    const spread = 0.105 + 0.04 * b.crouch;
    S.tgt.set(side * spread, 0.075 + FT[s].lift * g, FT[s].z * g + (s === 0 ? 0.1 : -0.04) * b.crouch);
    if (b.sit > 0) S.tgt.lerp(S.rest.set(side * 0.13, 0.075, b.feetFwd), b.sit);
    S.pole.set(side * 0.12, 0.3 * b.sit, 1);
    solve2(hip, S.tgt, SEG.thigh, SEG.shin, S.pole, S.knee[s], S.ankle[s]);
    bone(s === 0 ? P.thighL! : P.thighR!, hip, S.knee[s]);
    bone(s === 0 ? P.shinL! : P.shinR!, S.knee[s], S.ankle[s]);
    const boot = s === 0 ? P.bootL! : P.bootR!;
    boot.position.set(S.ankle[s].x, S.ankle[s].y - 0.035, S.ankle[s].z + 0.055);
    boot.rotation.set(-FT[s].lift * g * 1.6, 0, 0);
  }
}

/* ---------------------------------------------------------------- the figure */

export function Worker({ look, script }: { look: Look; script: (t: number, b: Body) => void }) {
  const { kit, clock } = useFilm();
  const area = useArea();
  const body = useMemo(() => newBody(), []);
  const P = useMemo<Parts>(() => ({ root: null, torso: null, head: null, upperL: null, upperR: null, foreL: null, foreR: null, handL: null, handR: null, thighL: null, thighR: null, shinL: null, shinR: null, bootL: null, bootR: null }), []);
  const g = bodyGeo();
  const m = kit.m;
  const skin = m.skins[look.skin % m.skins.length], shirt = m.shirts[look.shirt % m.shirts.length], pants = m.pants[(look.pants ?? 0) % m.pants.length];
  const wear = look.wear ?? "vest", hat = look.hat ?? "white";
  const handMat = look.gloves === false || wear === "coat" || wear === "shirt" ? skin : m.glove;
  const sleeve = wear === "coat" ? m.coat : shirt;

  useFrame(() => {
    const t = clock.current;
    if (!stationOn(area, t)) return;
    reset(body);
    script(t, body);
    pose(body, P, t, look.seed);
  });

  const set = (k: keyof Parts) => (el: THREE.Object3D | null) => { P[k] = el; };
  const sc = (x: number, y: number, z: number) => [x, y, z] as [number, number, number];
  return (
    <group ref={set("root")}>
      <group ref={set("torso")}>
        <mesh geometry={g.pelvis} rotation-z={Math.PI / 2} scale={sc(0.8, 1, 0.82)} position={[0, -0.02, 0]} material={pants} castShadow />
        <mesh geometry={g.abdomen} position={[0, 0.15, 0]} scale={sc(1.04, 1, 0.74)} material={wear === "coat" ? m.coat : shirt} castShadow />
        <mesh geometry={g.chest} position={[0, 0.3, 0]} scale={sc(1.13, 1, 0.68)} material={wear === "coat" ? m.coat : shirt} castShadow />
        {(wear === "vest" || wear === "lime") && (
          <mesh geometry={g.vest} position={[0, 0.28, 0]} scale={sc(1.12, 1, 0.7)} material={wear === "lime" ? m.vestLime : m.vestOrange} castShadow />
        )}
        {wear === "coat" && <mesh geometry={g.coat} position={[0, 0.06, 0]} scale={sc(1.1, 1, 0.72)} material={m.coat} castShadow />}
      </group>
      <group ref={set("head")}>
        <mesh geometry={g.neck} position={[0, 0.0, 0]} material={skin} />
        <mesh geometry={g.skull} position={[0, 0.11, 0.005]} scale={sc(0.9, 1.08, 1)} material={skin} castShadow />
        <mesh geometry={g.box} position={[0, 0.098, 0.101]} scale={sc(0.024, 0.04, 0.03)} material={skin} />
        {[1, -1].map(s => <mesh key={s} geometry={g.small} position={[s * 0.091, 0.105, 0]} scale={sc(0.012, 0.024, 0.018)} material={skin} />)}
        {look.glasses !== false && <mesh geometry={g.box} position={[0, 0.125, 0.094]} scale={sc(0.155, 0.032, 0.012)} material={m.lens} />}
        {hat === "white" || hat === "yellow" ? (
          <>
            <mesh geometry={g.hat} position={[0, 0.142, -0.004]} scale={sc(0.98, 0.95, 1.1)} material={hat === "white" ? m.hatWhite : m.hatYellow} castShadow />
            <mesh geometry={g.brim} position={[0, 0.146, 0.022]} scale={sc(1, 1, 1.28)} material={hat === "white" ? m.hatWhite : m.hatYellow} />
            <mesh geometry={g.box} position={[0, 0.25, -0.004]} scale={sc(0.03, 0.02, 0.2)} material={hat === "white" ? m.hatWhite : m.hatYellow} />
          </>
        ) : hat === "cap" ? (
          <mesh geometry={g.hat} position={[0, 0.13, -0.008]} scale={sc(0.96, 0.85, 1.03)} material={m.capBlue} />
        ) : (
          <mesh geometry={g.hat} position={[0, 0.128, -0.01]} scale={sc(0.93, 0.78, 1.0)} material={m.hair} />
        )}
      </group>
      <mesh ref={set("upperL")} geometry={g.upper} material={sleeve} castShadow />
      <mesh ref={set("upperR")} geometry={g.upper} material={sleeve} castShadow />
      <mesh ref={set("foreL")} geometry={g.fore} material={sleeve} castShadow />
      <mesh ref={set("foreR")} geometry={g.fore} material={sleeve} castShadow />
      <group ref={set("handL")}>
        <mesh geometry={g.hand} material={handMat} castShadow />
        <mesh geometry={g.thumb} position={[-0.045, -0.01, 0.02]} rotation-z={0.5} material={handMat} />
      </group>
      <group ref={set("handR")}>
        <mesh geometry={g.hand} material={handMat} castShadow />
        <mesh geometry={g.thumb} position={[0.045, -0.01, 0.02]} rotation-z={-0.5} material={handMat} />
      </group>
      <mesh ref={set("thighL")} geometry={g.thigh} material={pants} castShadow />
      <mesh ref={set("thighR")} geometry={g.thigh} material={pants} castShadow />
      <mesh ref={set("shinL")} geometry={g.shin} material={pants} castShadow />
      <mesh ref={set("shinR")} geometry={g.shin} material={pants} castShadow />
      <mesh ref={set("bootL")} geometry={g.boot} material={m.boot} castShadow />
      <mesh ref={set("bootR")} geometry={g.boot} material={m.boot} castShadow />
    </group>
  );
}
