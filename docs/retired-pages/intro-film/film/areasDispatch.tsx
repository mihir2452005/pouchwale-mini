"use client";
/* eslint-disable react-hooks/immutability -- three.js objects are mutated inside useFrame on purpose: that is how react-three-fiber animates without re-rendering React every frame. */

/**
 * Day 9: packing, loading, dispatch.
 * A packer closes, tapes and palletises the last carton; a forklift sets the last pallet into the truck; a loader
 * swings the rear door shut and locks it; the driver walks up, climbs in, starts the engine and drives out.
 * Positions are metres in the dispatch area (truck: +x is forward, origin at the rear of the load floor, on the ground).
 */

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { SPACING, clamp, seg, smooth } from "../timeline";
import { useFilm } from "./context";
import { Racking } from "./factory";
import { L, R, Worker, headingTo, lookAt, newBody, reach, turn, walkRoute, type Body } from "./human";
import { Path, mj, ramp, track } from "./motion";
import { B, Cyl, PI, RB, useTick, type V3 } from "./parts";
import { act, departAct, truckDrive } from "./shots";

const STATION = 9;
export const TRUCK_X = 1.0;
const TRUCK_Z = 0;

/* ================================================================ shared props */

/** timber pallet, 1.2 x 1.0 m, runners along x so forks enter from the ends */
function PalletBase({ p, r }: { p?: V3; r?: V3 }) {
  const { kit } = useFilm();
  const m = kit.m;
  return (
    <group position={p} rotation={r}>
      <RB s={[1.2, 0.022, 1.0]} p={[0, 0.133, 0]} m={m.wood} rad={0.004} />
      {[-0.45, 0, 0.45].map(z => <B key={z} s={[1.2, 0.1, 0.1]} p={[0, 0.072, z]} m={m.wood} />)}
      {[-0.55, 0, 0.55].map(x => <B key={x} s={[0.1, 0.022, 1.0]} p={[x, 0.011, 0]} m={m.wood} cast={false} />)}
    </group>
  );
}

/** a finished pallet: twelve cartons (2 x 2 x 3), stretch-wrapped */
function PalletLoad({ p, r, mats }: { p?: V3; r?: V3; mats: THREE.Material[] }) {
  const { kit } = useFilm();
  return (
    <group position={p} rotation={r}>
      <PalletBase />
      <mesh geometry={kit.geo.box} position={[0, 0.144 + 0.525, 0]} scale={[1.2, 1.05, 1.0]} material={mats} castShadow receiveShadow />
      <mesh geometry={kit.rbox(1.215, 0.9, 1.015, 0.03)} position={[0, 0.144 + 0.5, 0]} material={kit.m.wrap} />
    </group>
  );
}

/* ================================================================ packing */

const PACK = { x: -6.2, z: 2.4 };                      // where the packer stands, facing the bench (+z)
const BENCH = { x: -6.2, z: 2.95, top: 0.86 };
const CELL = { x: 0.196, z: 0.244, h: 0.06 };          // one bundle in the carton's top layer
const SUPPLY = { x: -5.8, z: 2.85 };
const GAP = { x: BENCH.x + CELL.x, y: BENCH.top + 0.27, z: BENCH.z - CELL.z / 2 };
const GUN_HOME = { x: -6.6, y: BENCH.top + 0.15, z: 2.78 };
const RUN_Y = BENCH.top + 0.35 + 0.12;
const PAL = { x: -5.15, z: 2.7 };                      // partly built pallet, turned so cartons sit long side along z
const SLOT = { x: PAL.x - 0.25, y: 0.144 + 0.7, z: PAL.z - 0.3 };
const CARRY = { y: 0.92, fwd: 0.42 };
const packWalk = new Path([[PACK.x, PACK.z], [SLOT.x - CARRY.fwd, PACK.z]]);

/** the packer's feet and heading, shared by the figure and the carton it carries */
function packerPose(a: number, b: Body) {
  b.pos.set(PACK.x, 0, PACK.z); b.yaw = 0;
  if (a >= 3.6) turn(b, 0, PI / 2, a, 3.6, 3.9);
  if (a >= 3.9) walkRoute(b, packWalk, a, 3.9, 4.32);
}
const SB = newBody();
const CP = { x: 0, y: 0, z: 0, yaw: 0 };
/** carton pose (bottom centre and turn) at pack action-second a */
function cartonPose(a: number) {
  CP.x = BENCH.x; CP.y = BENCH.top; CP.z = BENCH.z; CP.yaw = 0;
  if (a < 3.45) return CP;
  packerPose(a, SB);
  const cx = SB.pos.x + Math.sin(SB.yaw) * CARRY.fwd, cz = SB.pos.z + Math.cos(SB.yaw) * CARRY.fwd;
  if (a < 3.62) {
    const w = mj(seg(a, 3.45, 3.62));
    CP.x += (cx - CP.x) * w; CP.y += (CARRY.y - CP.y) * w + 0.05 * Math.sin(PI * w); CP.z += (cz - CP.z) * w;
    return CP;
  }
  CP.x = cx; CP.y = CARRY.y; CP.z = cz; CP.yaw = SB.yaw;
  const w = mj(seg(a, 4.3, 4.46));
  CP.x += (SLOT.x - CP.x) * w; CP.y += (SLOT.y - CP.y) * w; CP.z += (SLOT.z - CP.z) * w;
  return CP;
}
const CW = new THREE.Vector3();
/** a point given in carton space (x along the long side, y up from the bottom), in area space */
function onCarton(a: number, x: number, y: number, z: number) {
  const c = cartonPose(a), cy = Math.cos(c.yaw), sy = Math.sin(c.yaw);
  return CW.set(c.x + x * cy + z * sy, c.y + y, c.z - x * sy + z * cy);
}

/* flaps: minor flaps on the short ends close first, then the major flaps; angles are hinge rotations (0 = closed) */
const OPEN = 1.92;
const minorFlap = (a: number) => OPEN * (1 - mj(seg(a, 0.6, 0.84)));
const farFlap = (a: number) => OPEN * (1 - mj(seg(a, 0.86, 1.1)));
const nearFlap = (a: number) => OPEN * (1 - mj(seg(a, 1.02, 1.26)));
/** the tape gun's grip point: picked up, run along the seam from right to left, cut, put back */
const GUN_KEYS = [
  [0, GUN_HOME.x, GUN_HOME.y, GUN_HOME.z],
  [1.6, GUN_HOME.x, GUN_HOME.y, GUN_HOME.z],
  [1.88, BENCH.x - 0.36, RUN_Y + 0.06, BENCH.z],
  [2.0, BENCH.x - 0.33, RUN_Y, BENCH.z],
  [2.68, BENCH.x + 0.33, RUN_Y, BENCH.z],
  [2.8, BENCH.x + 0.35, RUN_Y - 0.06, BENCH.z],
  [2.9, BENCH.x + 0.3, RUN_Y + 0.04, BENCH.z],
  [3.12, GUN_HOME.x, GUN_HOME.y, GUN_HOME.z],
] as const;
const GK: number[] = [];
/** the last bundle: from the supply stack into the gap in the carton's top layer */
const BUNDLE_KEYS = [
  [0, SUPPLY.x, BENCH.top + 2 * CELL.h, SUPPLY.z],
  [0.2, SUPPLY.x, BENCH.top + 2 * CELL.h, SUPPLY.z],
  [0.38, SUPPLY.x - 0.08, GAP.y + 0.16, (SUPPLY.z + GAP.z) / 2],
  [0.55, GAP.x, GAP.y, GAP.z],
] as const;
const BK: number[] = [];

function PackStation({ blockMats }: { blockMats: THREE.Material[] }) {
  const { kit } = useFilm();
  const m = kit.m;
  const carton = useRef<THREE.Group>(null), bundle = useRef<THREE.Mesh>(null), gun = useRef<THREE.Group>(null);
  const minorA = useRef<THREE.Group>(null), minorB = useRef<THREE.Group>(null), majorA = useRef<THREE.Group>(null), majorB = useRef<THREE.Group>(null);
  const placed = useRef<THREE.Mesh>(null);
  const tape = useRef<THREE.Mesh>(null), tabA = useRef<THREE.Mesh>(null), tabB = useRef<THREE.Mesh>(null);
  const wallFront = useMemo(() => [m.kraft, m.kraft, m.kraft, m.kraft, m.cartonSide, m.kraftIn], [m]);
  const wallBack = useMemo(() => [m.kraft, m.kraft, m.kraft, m.kraft, m.kraftIn, m.cartonSide], [m]);

  useTick(t => {
    const a = act("pack", t);
    const c = cartonPose(a);
    carton.current!.position.set(c.x, c.y, c.z);
    carton.current!.rotation.y = c.yaw;
    minorA.current!.rotation.z = -minorFlap(a);
    minorB.current!.rotation.z = minorFlap(a);
    majorA.current!.rotation.x = farFlap(a);
    majorB.current!.rotation.x = -nearFlap(a);
    const b = track(BUNDLE_KEYS, a, BK);
    bundle.current!.position.set(b[0], b[1] + CELL.h / 2, b[2]);
    bundle.current!.visible = a < 0.55;
    placed.current!.visible = a >= 0.55;
    const g = track(GUN_KEYS, a, GK);
    gun.current!.position.set(g[0], g[1], g[2]);
    // tape: grows behind the gun across the closed flaps, folds over both ends
    const x0 = -0.3, x1 = clamp(g[0] - BENCH.x + 0.05, x0, 0.3);
    const len = a < 2.0 ? 0 : x1 - x0;
    tape.current!.visible = len > 0.001;
    tape.current!.scale.x = Math.max(len, 0.001);
    tape.current!.position.x = x0 + len / 2;
    tabA.current!.visible = a >= 2.0;
    tabB.current!.visible = a >= 2.8;
  });

  const packer = (t: number, b: Body) => {
    const a = act("pack", t);
    packerPose(a, b);
    const top = BENCH.top + 0.35;
    if (a < 3.2) {
      b.lean = 0.3 + 0.08 * seg(a, 1.9, 2.3);
      b.twist = 0.22 * seg(a, 2.2, 2.65) * (1 - seg(a, 2.9, 3.1));
      // left hand: the last bundle, then the near-left flaps, then holds the box while it is taped
      if (a < 0.58) {
        const k = track(BUNDLE_KEYS, a, BK);
        reach(b, L, k[0], k[1] + CELL.h + 0.01, k[2], mj(seg(a, 0.02, 0.2)));
      } else if (a < 0.86) {
        const f = minorFlap(a);
        reach(b, L, BENCH.x + 0.3 - 0.13 * Math.cos(f), top + 0.13 * Math.sin(f) + 0.03, BENCH.z, 1);
      } else if (a < 1.3) {
        const f = nearFlap(a);
        reach(b, L, BENCH.x + 0.08, top + 0.13 * Math.sin(f) + 0.03, BENCH.z - 0.25 + 0.13 * Math.cos(f), 1);
      } else {
        reach(b, L, BENCH.x + 0.12, top + 0.04, BENCH.z + 0.1, 1 - seg(a, 2.95, 3.1));
      }
      // right hand: the far flaps, then the tape gun
      if (a < 0.86) {
        const f = minorFlap(a);
        reach(b, R, BENCH.x - 0.3 + 0.13 * Math.cos(f), top + 0.13 * Math.sin(f) + 0.03, BENCH.z, mj(seg(a, 0.45, 0.62)));
      } else if (a < 1.4) {
        const f = farFlap(a);
        reach(b, R, BENCH.x - 0.08, top + 0.13 * Math.sin(f) + 0.03, BENCH.z + 0.25 - 0.13 * Math.cos(f), 1);
      } else {
        const g = track(GUN_KEYS, a, GK);
        reach(b, R, g[0], g[1], g[2], 1 - seg(a, 3.08, 3.2));
      }
      const g = track(GUN_KEYS, a, GK);
      if (a < 0.58) lookAt(b, GAP.x, GAP.y, GAP.z, 1);
      else if (a < 1.9) lookAt(b, BENCH.x, top, BENCH.z, 1);
      else lookAt(b, g[0], top, g[2], 1);
    } else {
      // both hands on the short ends, lift, turn, set it on the pallet
      b.lean = a < 4.3 ? 0.12 : 0.22;
      const w = mj(seg(a, 3.18, 3.42)) * (1 - mj(seg(a, 4.48, 4.62)));
      const pl = onCarton(a, 0.31, 0.24, 0);
      reach(b, L, pl.x, pl.y, pl.z, w);
      const pr = onCarton(a, -0.31, 0.24, 0);
      reach(b, R, pr.x, pr.y, pr.z, w);
      if (a < 3.9) lookAt(b, BENCH.x, top, BENCH.z, 1);
      else lookAt(b, SLOT.x, SLOT.y + 0.2, SLOT.z, 1);
    }
  };

  // static cartons on the pallet: two full layers and one carton of the third
  const stacked = useMemo(() => {
    const out: V3[] = [];
    for (let layer = 0; layer < 2; layer++)
      for (const dx of [-0.25, 0.25]) for (const dz of [-0.3, 0.3]) out.push([PAL.x + dx, 0.144 + 0.175 + layer * 0.35, PAL.z + dz]);
    out.push([PAL.x + 0.25, 0.144 + 0.175 + 0.7, PAL.z - 0.3]);
    return out;
  }, []);
  const topLayer = useMemo(() => {
    const out: V3[] = [];
    for (const ix of [-1, 0, 1]) for (const iz of [-0.5, 0.5]) if (!(ix === 1 && iz === -0.5)) out.push([ix * CELL.x, 0.27 + CELL.h / 2, iz * CELL.z]);
    return out;
  }, []);

  return (
    <group>
      {/* packing bench with a lower shelf of flat cartons */}
      <RB s={[1.0, 0.04, 0.7]} p={[BENCH.x, BENCH.top - 0.02, BENCH.z]} m={m.desk} rad={0.01} />
      {[-0.46, 0.46].flatMap(x => [-0.31, 0.31].map(z => <Cyl key={`${x}${z}`} p={[BENCH.x + x, (BENCH.top - 0.04) / 2, BENCH.z + z]} r={0.022} len={BENCH.top - 0.04} m={m.steelBright} axis="y" low />))}
      <RB s={[0.94, 0.03, 0.64]} p={[BENCH.x, 0.22, BENCH.z]} m={m.machine} rad={0.01} />
      <B s={[0.8, 0.12, 0.55]} p={[BENCH.x, 0.3, BENCH.z]} m={m.kraft} />
      {/* bundles waiting to be packed */}
      {[0, 1].map(k => <mesh key={k} geometry={kit.geo.box} position={[SUPPLY.x, BENCH.top + CELL.h * (k + 0.5), SUPPLY.z]} scale={[CELL.x, CELL.h, CELL.z]} material={m.bundle} castShadow receiveShadow />)}
      <mesh ref={bundle} geometry={kit.geo.box} scale={[CELL.x, CELL.h, CELL.z]} material={m.bundle} castShadow />
      {/* the carton being packed (origin at its bottom centre, long side along x) */}
      <group ref={carton}>
        <mesh geometry={kit.geo.box} position={[0, 0.003, 0]} scale={[0.6, 0.006, 0.5]} material={m.kraftIn} />
        <mesh geometry={kit.geo.box} position={[0, 0.175, 0.247]} scale={[0.6, 0.35, 0.006]} material={wallFront} castShadow receiveShadow />
        <mesh geometry={kit.geo.box} position={[0, 0.175, -0.247]} scale={[0.6, 0.35, 0.006]} material={wallBack} castShadow receiveShadow />
        {[-0.297, 0.297].map(x => <mesh key={x} geometry={kit.geo.box} position={[x, 0.175, 0]} scale={[0.006, 0.35, 0.488]} material={m.kraft} castShadow receiveShadow />)}
        <mesh geometry={kit.geo.box} position={[0, 0.14, 0]} scale={[0.585, 0.26, 0.485]} material={m.kraftIn} />
        {topLayer.map(p => <mesh key={`${p[0]}${p[2]}`} geometry={kit.geo.box} position={p} scale={[CELL.x - 0.004, CELL.h, CELL.z - 0.004]} material={m.bundle} />)}
        <mesh ref={placed} geometry={kit.geo.box} position={[CELL.x, 0.27 + CELL.h / 2, -CELL.z / 2]} scale={[CELL.x - 0.004, CELL.h, CELL.z - 0.004]} material={m.bundle} />
        {/* flaps */}
        <group ref={minorA} position={[0.3, 0.35, 0]}><mesh geometry={kit.geo.box} position={[-0.122, 0.002, 0]} scale={[0.244, 0.004, 0.486]} material={m.kraft} castShadow /></group>
        <group ref={minorB} position={[-0.3, 0.35, 0]}><mesh geometry={kit.geo.box} position={[0.122, 0.002, 0]} scale={[0.244, 0.004, 0.486]} material={m.kraft} castShadow /></group>
        <group ref={majorA} position={[0, 0.35, 0.25]}><mesh geometry={kit.geo.box} position={[0, 0.006, -0.125]} scale={[0.596, 0.004, 0.25]} material={m.kraft} castShadow /></group>
        <group ref={majorB} position={[0, 0.35, -0.25]}><mesh geometry={kit.geo.box} position={[0, 0.006, 0.125]} scale={[0.596, 0.004, 0.25]} material={m.kraft} castShadow /></group>
        {/* tape along the seam and over both ends */}
        <mesh ref={tape} geometry={kit.geo.box} position={[0, 0.359, 0]} scale={[0.001, 0.002, 0.05]} material={m.tape} />
        <mesh ref={tabA} geometry={kit.geo.box} position={[-0.301, 0.32, 0]} scale={[0.002, 0.065, 0.05]} material={m.tape} />
        <mesh ref={tabB} geometry={kit.geo.box} position={[0.301, 0.32, 0]} scale={[0.002, 0.065, 0.05]} material={m.tape} />
      </group>
      {/* tape gun: handle, frame, pink roll; origin at the grip */}
      <group ref={gun}>
        <RB s={[0.035, 0.1, 0.035]} p={[0, -0.02, 0]} m={m.plastic} rad={0.012} />
        <B s={[0.14, 0.018, 0.012]} p={[0.03, -0.08, 0]} m={m.red} />
        <Cyl p={[0.03, -0.075, 0]} r={0.05} len={0.052} m={m.tape} />
        <Cyl p={[0.03, -0.075, 0]} r={0.03} len={0.054} m={m.kraftIn} low />
        <B s={[0.012, 0.03, 0.055]} p={[0.1, -0.12, 0]} m={m.steelBright} />
      </group>
      {/* the pallet being built, with two full layers */}
      <PalletBase p={[PAL.x, 0, PAL.z]} r={[0, PI / 2, 0]} />
      {stacked.map(p => <mesh key={`${p[0]}${p[1]}${p[2]}`} geometry={kit.geo.box} position={p} rotation-y={PI / 2} scale={[0.6, 0.35, 0.5]} material={m.carton} castShadow receiveShadow />)}
      <Worker look={{ skin: 2, shirt: 1, pants: 0, wear: "vest", hat: "cap", gloves: true, seed: 16.1 }} script={packer} />
      {/* finished pallets waiting along the wall */}
      <PalletLoad p={[-5.2, 0, -2.8]} mats={blockMats} />
      <PalletLoad p={[-3.7, 0, -2.8]} mats={blockMats} />
      <PalletLoad p={[-5.2, 0, -4.1]} r={[0, 0.02, 0]} mats={blockMats} />
    </group>
  );
}

/* ================================================================ forklift */

const FL_Z = 0.55;                       // drives in along the right-hand row of the truck
const FORK_OFF = 1.075;                  // pallet centre ahead of the front axle
const FL_STOP = -0.8, FL_IN = TRUCK_X + 0.65 - FORK_OFF;
const flX = (a: number) => {
  if (a < 2.9) return -5.5 + (FL_STOP + 5.5) * ramp(a, 0, 2.9, 0.8).d;
  if (a < 3.6) return FL_STOP;
  if (a < 4.6) return FL_STOP + (FL_IN - FL_STOP) * ramp(a, 3.6, 4.6, 0.35).d;
  if (a < 5.0) return FL_IN;
  if (a < 6.4) return FL_IN + (-3 - FL_IN) * ramp(a, 5.0, 6.4, 0.5).d;
  return -3 - 4 * ramp(a, 6.4, 8.6, 0.6).d;
};
/** height of the fork blades' underside */
const forkY = (a: number) => track([[2.9, 0.15], [3.6, 1.25], [4.6, 1.25], [4.95, 1.175], [5.55, 1.175], [6.3, 0.12]], a)[0];
/** the last pallet: on the forks until it is set down on the truck floor */
const palletBottom = (a: number) => Math.max(a > 4.0 ? 1.15 : 0, forkY(a) - 0.03);
const SET_DOWN = 4.95;

function Forklift({ blockMats }: { blockMats: THREE.Material[] }) {
  const { kit } = useFilm();
  const m = kit.m;
  const body = useRef<THREE.Group>(null), mast = useRef<THREE.Group>(null), carriage = useRef<THREE.Group>(null), load = useRef<THREE.Group>(null);
  const front = useRef<THREE.Group>(null), rear = useRef<THREE.Group>(null);
  const beacon = useMemo(() => m.beacon.clone(), [m]);
  const wheel = useMemo(() => new THREE.TorusGeometry(0.15, 0.018, 8, 28), []);

  useTick(t => {
    const a = act("load", t), x = flX(a);
    // off the set while the packing chapter plays; it is already driving when its own chapter opens
    body.current!.visible = a >= 0;
    body.current!.position.set(x, 0, FL_Z);
    const roll = x - flX(0);
    front.current!.children.forEach(w => { w.rotation.z = -roll / 0.32; });
    rear.current!.children.forEach(w => { w.rotation.z = -roll / 0.24; });
    mast.current!.rotation.z = 0.05 * (1 - seg(a, 3.55, 3.85)) + 0.04 * seg(a, 5.6, 6.0);
    const fy = forkY(a);
    carriage.current!.position.y = fy - 0.12;
    load.current!.visible = a >= 0 && a < SET_DOWN;
    load.current!.position.set(x + FORK_OFF, palletBottom(a), FL_Z);
    beacon.emissiveIntensity = (t * 1.6) % 1 < 0.45 ? 4 : 0.2;
  });

  const operator = (t: number, b: Body) => {
    const a = act("load", t);
    b.pos.set(-0.9, 0.55, 0); b.yaw = PI / 2;
    b.sit = 1; b.seatH = 0.5; b.feetFwd = 0.4;
    const back = seg(a, 4.95, 5.25) * (1 - seg(a, 6.5, 7.0));
    b.twist = -0.5 * back;
    reach(b, L, -0.47, 1.3, -0.1, 1);
    const lever = track([[2.85, 0], [2.95, 1], [3.55, 1], [3.65, 0], [4.55, 0], [4.62, 1], [4.95, 1], [5.6, 1], [6.3, 1], [6.4, 0]], a)[0];
    reach(b, R, -0.34 - 0.03 * lever, 1.18, 0.27, 0.6 + 0.4 * lever);
    if (back > 0.5) lookAt(b, -4, 1.4, 1.4, 1);
    else if (a > 2.8 && a < 4.95) lookAt(b, 1.4, forkY(a) + 0.5, 0, 1);
    else lookAt(b, 4, 1.2, 0, 0.8);
  };

  return (
    <>
      <group ref={body}>
        {/* chassis, counterweight, engine hood with the seat on top */}
        <RB s={[1.75, 0.36, 1.0]} p={[-0.68, 0.37, 0]} m={m.forklift} rad={0.04} />
        <RB s={[0.5, 0.78, 1.08]} p={[-1.55, 0.72, 0]} m={m.machineDark} rad={0.06} />
        <RB s={[0.85, 0.32, 0.92]} p={[-0.95, 0.72, 0]} m={m.forklift} rad={0.04} />
        <RB s={[0.42, 0.08, 0.46]} p={[-0.9, 0.92, 0]} m={m.fabric} rad={0.03} />
        <RB s={[0.08, 0.46, 0.46]} p={[-1.14, 1.16, 0]} r={[0, 0, 0.12]} m={m.fabric} rad={0.03} />
        <RB s={[0.3, 0.5, 0.86]} p={[-0.12, 0.8, 0]} m={m.forklift} rad={0.04} />
        {/* steering wheel and levers */}
        <Cyl p={[-0.34, 1.12, -0.1]} r={0.025} len={0.36} m={m.plastic} axis="y" low />
        <group position={[-0.46, 1.3, -0.1]} rotation-z={-1.05}><mesh geometry={wheel} rotation-y={PI / 2} material={m.plastic} /></group>
        {[0.2, 0.26, 0.32].map(z => <Cyl key={z} p={[-0.28, 1.12, z]} r={0.01} len={0.2} m={m.steelBright} axis="y" low cast={false} />)}
        {/* overhead guard */}
        {[0.02, -1.25].flatMap(x => [-0.45, 0.45].map(z => <B key={`${x}${z}`} s={[0.06, x > 0 ? 1.6 : 1.05, 0.06]} p={[x, x > 0 ? 1.35 : 1.62, z]} m={m.machineDark} />))}
        {[-0.45, 0.45].map(z => <B key={z} s={[1.33, 0.06, 0.06]} p={[-0.61, 2.15, z]} m={m.machineDark} />)}
        {[-1.15, -0.85, -0.55, -0.25, 0.0].map(x => <B key={x} s={[0.04, 0.04, 0.9]} p={[x, 2.15, 0]} m={m.machineDark} cast={false} />)}
        <Cyl p={[-1.1, 2.23, 0]} r={0.05} len={0.1} m={beacon} axis="y" low cast={false} />
        {/* wheels */}
        <group ref={front}>
          {[-0.5, 0.5].map(z => (
            <group key={z} position={[0, 0.32, z]}>
              <mesh geometry={kit.geo.cyl} rotation-x={PI / 2} scale={[0.32, 0.22, 0.32]} material={m.tyre} castShadow />
              <mesh geometry={kit.geo.cylLow} rotation-x={PI / 2} position={[0, 0, z > 0 ? 0.08 : -0.08]} scale={[0.18, 0.07, 0.18]} material={m.forklift} />
              {[0, 1, 2, 3, 4].map(k => (
                <mesh key={k} geometry={kit.geo.cylLow} rotation-x={PI / 2} position={[Math.cos(k * 1.2566) * 0.1, Math.sin(k * 1.2566) * 0.1, z > 0 ? 0.12 : -0.12]} scale={[0.016, 0.02, 0.016]} material={m.chassis} />
              ))}
            </group>
          ))}
        </group>
        <group ref={rear}>
          {[-0.42, 0.42].map(z => (
            <group key={z} position={[-1.3, 0.24, z]}>
              <mesh geometry={kit.geo.cyl} rotation-x={PI / 2} scale={[0.24, 0.18, 0.24]} material={m.tyre} castShadow />
              <mesh geometry={kit.geo.cylLow} rotation-x={PI / 2} position={[0, 0, z > 0 ? 0.06 : -0.06]} scale={[0.13, 0.07, 0.13]} material={m.forklift} />
            </group>
          ))}
        </group>
        {/* mast: tilts on two cylinders; the carriage and forks ride up inside it */}
        <group ref={mast} position={[0.28, 0.12, 0]}>
          {[-0.32, 0.32].map(z => <B key={z} s={[0.08, 2.05, 0.1]} p={[0, 1.02, z]} m={m.machineDark} />)}
          {[-0.2, 0.2].map(z => <B key={z} s={[0.06, 2.0, 0.07]} p={[0.04, 1.0, z]} m={m.machineDark} />)}
          <B s={[0.1, 0.1, 0.74]} p={[0, 2.0, 0]} m={m.machineDark} />
          <B s={[0.1, 0.1, 0.74]} p={[0, 0.06, 0]} m={m.machineDark} />
          <Cyl p={[0, 1.05, 0]} r={0.04} len={1.9} m={m.chrome} axis="y" low />
          <group ref={carriage} position={[0, 0.15, 0]}>
            <B s={[0.05, 0.42, 0.95]} p={[0.12, 0.26, 0]} m={m.machineDark} />
            {[-0.42, -0.14, 0.14, 0.42].map(z => <B key={z} s={[0.03, 0.75, 0.03]} p={[0.12, 0.8, z]} m={m.machineDark} cast={false} />)}
            <B s={[0.04, 0.04, 0.95]} p={[0.12, 1.17, 0]} m={m.machineDark} cast={false} />
            {[-0.25, 0.25].map(z => (
              <group key={z}>
                <B s={[0.05, 0.5, 0.12]} p={[0.17, 0.25, z]} m={m.steel} />
                <B s={[1.1, 0.045, 0.12]} p={[0.72, 0.0225, z]} m={m.steel} />
              </group>
            ))}
          </group>
        </group>
        {[-0.42, 0.42].map(z => <Cyl key={z} p={[0.14, 0.82, z]} r={0.03} len={0.5} m={m.chrome} axis="y" low />)}
        <Worker look={{ skin: 4, shirt: 2, pants: 2, wear: "lime", hat: "white", gloves: true, seed: 17.3 }} script={operator} />
      </group>
      {/* the last pallet rides the forks (forks sit just above its bottom boards) */}
      <group ref={load}>
        <PalletLoad mats={blockMats} />
      </group>
    </>
  );
}

/* ================================================================ truck */

const DOOR_W = 1.12;
/** hinges stand proud of the body sides on short straps, so an open door can fold flat against the side */
const HINGE_Z = 1.25, HINGE_ARM = 0.1;
const REAR_OPEN = 1.6;
/** latched back against the body while loading, so nothing hides the pallets going in */
const FOLDED = 1.5 * PI - 0.02;
const rearR = (la: number) => {
  if (la < 6.4) return FOLDED + (REAR_OPEN - FOLDED) * mj(seg(la, 5.2, 5.9)); // unlatched and swung round, between shots
  return REAR_OPEN * (1 - ramp(la, 6.4, 7.9, 0.45).d);
};
const rearL = (la: number) => FOLDED * (1 - mj(seg(la, 5.2, 6.4)));
/** driver's door angle: opened by the driver, pulled shut from the seat */
const cabDoor = (da: number) => track([[1.75, 0], [2.15, 1.2], [2.6, 1.2], [3.0, 0.4], [3.3, 0]], da)[0];
const HINGE_CAB = { x: 6.2, z: 1.05 };
const ENGINE = 3.65, LIGHTS = 3.95;
/** truck position along the floor, metres from its parked spot */
const truckTravel = (t: number) => truckDrive(departAct(t));
const shake = (t: number, da: number) => {
  if (da < ENGINE) return { y: 0, r: 0 };
  const k = da - ENGINE, kick = Math.exp(-k * 5) * 1.0, idle = truckDrive(da) > 0.5 ? 0.25 : 0.45;
  const amp = kick + idle;
  return { y: 0.006 * amp * Math.sin(t * 69) - 0.012 * kick, r: 0.003 * amp * Math.sin(t * 43 + 1) };
};

/** exhaust: a dark puff when the engine catches, then a light idle haze, left behind as the truck moves off */
const LIFE = 1.6, PUFFS = 8;
const puffTime = (j: number) => (j < 7 ? ENGINE + 0.05 + 0.13 * j : 4.61 + 0.38 * (j - 7));
const puffCount = (da: number) => {
  if (da < ENGINE + 0.05) return 0;
  const burst = Math.min(7, Math.floor((da - ENGINE - 0.05) / 0.13) + 1);
  return da < 4.61 ? burst : 7 + Math.floor((da - 4.61) / 0.38) + 1;
};
const EXHAUST = { x: 4.55, y: 0.5, z: 1.1 };

function Truck({ blockMats }: { blockMats: THREE.Material[] }) {
  const { kit } = useFilm();
  const m = kit.m;
  const truck = useRef<THREE.Group>(null), doorR = useRef<THREE.Group>(null), doorL = useRef<THREE.Group>(null), cab = useRef<THREE.Group>(null);
  const wheels = useRef<THREE.Group>(null), lastPallet = useRef<THREE.Group>(null);
  const steer = useMemo(() => new THREE.TorusGeometry(0.21, 0.022, 10, 36), []);
  const glass = m.glass;

  useTick(t => {
    const da = departAct(t), la = act("load", t);
    const travel = truckTravel(t), s = shake(t, da);
    // the springs settle a little as the last pallet is set down
    const settle = -0.012 * smooth(seg(la, 4.7, 5.0)) * (1 - 0.5 * smooth(seg(la, 5.0, 5.5)));
    truck.current!.position.set(TRUCK_X + travel, s.y + settle, TRUCK_Z);
    truck.current!.rotation.x = s.r;
    wheels.current!.children.forEach(w => { w.rotation.z = -travel / 0.46; });
    doorR.current!.rotation.y = rearR(la);
    doorL.current!.rotation.y = -rearL(la);
    cab.current!.rotation.y = cabDoor(da);
    lastPallet.current!.visible = la >= SET_DOWN;
    m.headlight.emissiveIntensity = da >= LIGHTS ? 3.2 : 0;
    m.tail.emissiveIntensity = da >= ENGINE ? 2.2 : 0.35;
  });

  const driver = (t: number, b: Body) => {
    const da = departAct(t);
    if (da < 0) {
      // waits by the truck while it is loaded
      walkRoute(b, driverWalk, 0, 0, 1.5);
      lookAt(b, 0.5, 1.6, 0.6, 0.7);
      return;
    }
    if (da < 2.12) {
      // walks up along the truck, opens the cab door
      b.pos.set(5.0, 0, 1.5); b.yaw = PI;
      if (da < 1.5) walkRoute(b, driverWalk, da, 0, 1.5);
      else turn(b, DRIVER_END_YAW, PI, da, 1.45, 1.72);
      const th = cabDoor(da);
      const w = track([[1.45, 0], [1.7, 1], [2.0, 1], [2.12, 0.4]], da)[0];
      reach(b, R, HINGE_CAB.x - 0.85 * Math.cos(th), 1.6, HINGE_CAB.z + 0.03 + 0.85 * Math.sin(th), w);
      lookAt(b, 5.6, 1.7, 1.1, seg(da, 0.6, 1.2));
      return;
    }
    if (da < 2.95) {
      // climbs in (between shots)
      const k = mj(seg(da, 2.12, 2.95));
      b.pos.set(5.0 + 0.62 * k, 1.15 * smooth(seg(da, 2.3, 2.8)), 1.5 - 1.0 * k);
      b.yaw = PI - (PI / 2) * k;
      b.sit = smooth(seg(da, 2.6, 2.95)); b.seatH = 0.45; b.feetFwd = 0.42;
      b.gait = 0.5 * Math.sin(PI * seg(da, 2.12, 2.6)); b.walk = 1.2 * k;
      return;
    }
    // seated: pulls the door shut, hands to the wheel, turns the key, checks the mirror, drives
    b.pos.set(5.62, 1.15, 0.5); b.yaw = PI / 2;
    b.sit = 1; b.seatH = 0.45; b.feetFwd = 0.42;
    const th = cabDoor(da);
    const strap = { x: HINGE_CAB.x - 0.45 * Math.cos(th) - 0.06 * Math.sin(th), y: 1.85, z: HINGE_CAB.z + 0.45 * Math.sin(th) - 0.06 * Math.cos(th) };
    const key = { x: 6.12, y: 1.84, z: 0.68 }, wheelR = { x: 5.98, y: 1.95, z: 0.71 }, wheelL = { x: 5.98, y: 1.95, z: 0.29 };
    const toKey = mj(seg(da, 3.35, 3.6)), toWheel = mj(seg(da, 3.88, 4.08));
    const turnKey = da > 3.66 && da < 3.82 ? 0.012 : 0;
    let rx = strap.x + (key.x - strap.x) * toKey, ry = strap.y + (key.y - strap.y) * toKey - turnKey, rz = strap.z + (key.z - strap.z) * toKey + turnKey;
    rx += (wheelR.x - rx) * toWheel; ry += (wheelR.y - ry) * toWheel; rz += (wheelR.z - rz) * toWheel;
    reach(b, R, rx, ry, rz, 1);
    reach(b, L, wheelL.x, wheelL.y, wheelL.z, mj(seg(da, 3.05, 3.3)));
    const out = seg(da, 2.95, 3.05) * (1 - seg(da, 3.25, 3.45));
    b.twist = -0.3 * out; b.lean = 0.1 + 0.12 * out + 0.08 * seg(da, 3.4, 3.6) * (1 - seg(da, 3.85, 4.0));
    if (da < 3.3) lookAt(b, strap.x, strap.y, strap.z, 1);
    else if (da < 3.55) lookAt(b, 9, 1.9, 0.5, 1);
    else if (da < 3.86) lookAt(b, key.x, key.y, key.z, 1);
    else if (da > 4.15 && da < 4.6) lookAt(b, 6.95, 2.25, 1.4, 1);
    else lookAt(b, 12, 1.8, 0.4, 1);
  };

  return (
    <group ref={truck} position={[TRUCK_X, 0, TRUCK_Z]}>
      {/* ---------- chassis */}
      {[-0.45, 0.45].map(z => <B key={z} s={[6.7, 0.22, 0.1]} p={[3.25, 0.74, z]} m={m.chassis} />)}
      {[0.6, 1.6, 2.6, 3.6, 4.6].map(x => <B key={x} s={[0.08, 0.16, 1.0]} p={[x, 0.86, 0]} m={m.chassis} cast={false} />)}
      <RB s={[0.08, 0.12, 2.0]} p={[0.05, 0.5, 0]} m={m.machineDark} rad={0.02} />
      {[-0.4, 0.4].map(z => <B key={z} s={[0.06, 0.32, 0.06]} p={[0.12, 0.65, z]} m={m.chassis} cast={false} />)}
      {[-0.9, 0.9].map(z => <RB key={z} s={[0.04, 0.1, 0.22]} p={[0.0, 0.5, z]} m={m.tail} rad={0.01} />)}
      {/* side guards, fuel tank, battery box */}
      {[-1.08, 1.08].flatMap(z => [0.45, 0.72].map(y => <RB key={`${z}${y}`} s={[2.6, 0.06, 0.03]} p={[3.55, y, z]} m={m.safety} rad={0.01} />))}
      <Cyl p={[3.6, 0.6, -0.8]} r={0.24} len={1.0} m={m.steelBright} axis="x" />
      <RB s={[0.6, 0.4, 0.35]} p={[3.4, 0.62, 0.78]} m={m.chassis} rad={0.02} />
      {/* exhaust pipe ending under the side */}
      <Cyl p={[EXHAUST.x + 0.05, EXHAUST.y, 0.75]} r={0.045} len={0.7} m={m.steel} />
      {/* mudguards */}
      {[-0.88, 0.88].map(z => <RB key={z} s={[1.15, 0.04, 0.55]} p={[1.6, 1.0, z]} m={m.chassis} rad={0.015} />)}

      {/* ---------- wheels (dual rear, single front) */}
      <group ref={wheels}>
        {[
          [1.6, 1.0], [1.6, 0.74], [1.6, -0.74], [1.6, -1.0], [5.75, 0.98], [5.75, -0.98],
        ].map(([x, z]) => (
          <group key={`${x}${z}`} position={[x, 0.46, z]}>
            <mesh geometry={kit.geo.cyl} rotation-x={PI / 2} scale={[0.46, 0.24, 0.46]} material={m.tyre} castShadow />
            {Math.abs(z) > 0.9 && <mesh geometry={kit.geo.cylLow} rotation-x={PI / 2} position={[0, 0, z > 0 ? 0.11 : -0.11]} scale={[0.27, 0.03, 0.27]} material={m.rim} />}
            {Math.abs(z) > 0.9 && [0, 1, 2, 3, 4, 5].map(k => (
              <mesh key={k} geometry={kit.geo.cylLow} rotation-x={PI / 2} position={[Math.cos(k * PI / 3) * 0.16, Math.sin(k * PI / 3) * 0.16, z > 0 ? 0.13 : -0.13]} scale={[0.018, 0.02, 0.018]} material={m.chassis} />
            ))}
          </group>
        ))}
      </group>

      {/* ---------- box body: yellow sides, pink band, the official logo on both sides */}
      <RB s={[4.9, 0.1, 2.3]} p={[2.45, 1.1, 0]} m={m.deck} rad={0.01} />
      {[-1.13, 1.13].map(z => <RB key={z} s={[4.9, 2.2, 0.04]} p={[2.45, 2.25, z]} m={m.truckBox} rad={0.01} />)}
      <RB s={[4.9, 0.05, 2.3]} p={[2.45, 3.33, 0]} m={m.truckBox} rad={0.01} />
      <RB s={[0.04, 2.2, 2.3]} p={[4.88, 2.25, 0]} m={m.truckBox} rad={0.01} />
      {[-1.105, 1.105].map(z => <mesh key={z} geometry={kit.geo.plane} position={[2.45, 2.25, z]} rotation-y={z > 0 ? PI : 0} scale={[4.86, 2.16, 1]} material={m.interior} />)}
      <mesh geometry={kit.geo.plane} position={[2.45, 3.3, 0]} rotation-x={PI / 2} scale={[4.86, 2.2, 1]} material={m.interior} />
      <mesh geometry={kit.geo.plane} position={[4.855, 2.25, 0]} rotation-y={-PI / 2} scale={[2.2, 2.16, 1]} material={m.interior} />
      {/* aluminium corner rails and rub rails */}
      {[-1.15, 1.15].flatMap(z => [
        <B key={`t${z}`} s={[4.94, 0.06, 0.06]} p={[2.45, 3.33, z]} m={m.steelBright} cast={false} />,
        <B key={`b${z}`} s={[4.94, 0.12, 0.06]} p={[2.45, 1.12, z]} m={m.steelBright} cast={false} />,
        <B key={`f${z}`} s={[0.06, 2.3, 0.06]} p={[4.9, 2.22, z]} m={m.steelBright} cast={false} />,
      ])}
      {[-1.153, 1.153].map(z => <mesh key={z} geometry={kit.geo.plane} position={[2.45, 1.36, z]} rotation-y={z > 0 ? 0 : PI} scale={[4.88, 0.26, 1]} material={m.truckPink} />)}
      {m.logo && [-1.154, 1.154].map(z => (
        <mesh key={z} geometry={kit.geo.plane} position={[2.85, 2.38, z]} rotation-y={z > 0 ? 0 : PI} scale={[3.2, 3.2 * 434 / 1024, 1]} material={m.logo!} />
      ))}
      {/* rear portal frame */}
      {[-1.13, 1.13].map(z => <B key={z} s={[0.08, 2.25, 0.06]} p={[0.0, 2.25, z]} m={m.steelBright} />)}
      <B s={[0.08, 0.1, 2.3]} p={[0.0, 3.31, 0]} m={m.steelBright} />
      <B s={[0.08, 0.06, 2.3]} p={[0.0, 1.13, 0]} m={m.steelBright} />
      {/* rear doors: hinged at the outer posts; lock rods and handles on the outside */}
      {[1, -1].map(side => (
        <group key={side} ref={side > 0 ? doorR : doorL} position={[-0.03, 0, side * HINGE_Z]}>
          <RB s={[0.04, 2.12, DOOR_W]} p={[-0.02, 2.24, -side * (HINGE_ARM + DOOR_W / 2)]} m={m.truckBox} rad={0.008} />
          <mesh geometry={kit.geo.plane} position={[-0.041, 1.36, -side * (HINGE_ARM + DOOR_W / 2)]} rotation-y={-PI / 2} scale={[DOOR_W, 0.26, 1]} material={m.truckPink} />
          {[0.25, 0.85].map(r => <Cyl key={r} p={[-0.06, 2.24, -side * (HINGE_ARM + r)]} r={0.014} len={2.1} m={m.steelBright} axis="y" low />)}
          {[0.25, 0.85].map(r => <B key={`h${r}`} s={[0.04, 0.22, 0.03]} p={[-0.08, 1.55, -side * (HINGE_ARM + r)]} m={m.steelBright} cast={false} />)}
          {[1.4, 2.4, 3.15].map(y => <B key={y} s={[0.03, 0.12, HINGE_ARM + 0.06]} p={[-0.03, y, -side * (HINGE_ARM + 0.06) / 2]} m={m.steelBright} cast={false} />)}
        </group>
      ))}

      {/* ---------- load: seven pallets already on board, the eighth arrives on the forks */}
      {[[1.85, 0.55], [1.85, -0.55], [3.05, 0.55], [3.05, -0.55], [4.25, 0.55], [4.25, -0.55], [0.65, -0.55]].map(([x, z]) => (
        <PalletLoad key={`${x}${z}`} p={[x, 1.15, z]} mats={blockMats} />
      ))}
      <group ref={lastPallet} position={[0.65, 1.15, 0.55]}><PalletLoad mats={blockMats} /></group>

      {/* ---------- cab: white, cab-over, right-hand drive */}
      <RB s={[0.06, 2.05, 2.1]} p={[5.03, 1.975, 0]} m={m.truckCab} rad={0.02} />
      <RB s={[1.75, 0.1, 2.1]} p={[5.875, 2.95, 0]} m={m.truckCab} rad={0.04} />
      <RB s={[0.12, 1.05, 2.1]} p={[6.69, 1.475, 0]} m={m.truckCab} rad={0.04} />
      <RB s={[0.4, 0.14, 2.1]} p={[6.5, 0.98, 0]} m={m.truckCab} rad={0.03} />
      {/* windscreen with pillars, header and wipers */}
      <mesh geometry={kit.geo.plane} position={[6.71, 2.44, 0]} rotation={[0, PI / 2, 0]} scale={[1.96, 0.86, 1]} material={glass} />
      {[-1.01, 1.01].map(z => <B key={z} s={[0.08, 0.92, 0.07]} p={[6.7, 2.45, z]} m={m.truckCab} />)}
      <B s={[0.08, 0.07, 2.1]} p={[6.7, 2.9, 0]} m={m.truckCab} />
      {[-0.45, 0.35].map(z => <B key={z} s={[0.015, 0.015, 0.55]} p={[6.73, 2.06, z]} r={[0.25, 0, 0]} m={m.chassis} cast={false} />)}
      {/* grille, pink logo on the front, headlamps, indicators, bumper */}
      <B s={[0.02, 0.42, 1.2]} p={[6.755, 1.32, 0]} m={m.plastic} />
      {[1.18, 1.26, 1.34, 1.42].map(y => <B key={y} s={[0.025, 0.02, 1.16]} p={[6.765, y, 0]} m={m.chassis} cast={false} />)}
      {m.logoCab && <mesh geometry={kit.geo.plane} position={[6.752, 1.75, 0]} rotation-y={PI / 2} scale={[0.72, 0.72 * 434 / 1024, 1]} material={m.logoCab} />}
      {[-0.78, 0.78].map(z => (
        <group key={z}>
          <RB s={[0.05, 0.18, 0.32]} p={[6.76, 0.98, z]} m={m.headlight} rad={0.02} />
          <RB s={[0.05, 0.08, 0.12]} p={[6.76, 0.98, z + (z > 0 ? 0.25 : -0.25)]} m={m.indicator} rad={0.015} />
        </group>
      ))}
      <RB s={[0.16, 0.26, 2.12]} p={[6.82, 0.7, 0]} m={m.machineDark} rad={0.04} />
      {/* passenger side (-z): panel, window, B-pillar, mirror */}
      <RB s={[1.72, 1.05, 0.05]} p={[5.87, 1.475, -1.025]} m={m.truckCab} rad={0.02} />
      <mesh geometry={kit.geo.plane} position={[5.95, 2.42, -1.04]} rotation-y={PI} scale={[1.3, 0.8, 1]} material={glass} />
      <B s={[0.25, 0.95, 0.05]} p={[5.125, 2.45, -1.025]} m={m.truckCab} />
      <B s={[0.006, 1.0, 0.003]} p={[5.25, 1.5, -1.052]} m={m.chassis} cast={false} />
      {m.logoCab && <mesh geometry={kit.geo.plane} position={[5.72, 1.5, -1.053]} rotation-y={PI} scale={[0.62, 0.62 * 434 / 1024, 1]} material={m.logoCab} />}
      {/* driver's side (+z): fixed B-pillar and front corner; the door is hinged at its front edge */}
      <RB s={[0.25, 2.0, 0.05]} p={[5.125, 1.95, 1.025]} m={m.truckCab} rad={0.02} />
      <RB s={[0.5, 1.05, 0.05]} p={[6.45, 1.475, 1.025]} m={m.truckCab} rad={0.02} />
      <mesh geometry={kit.geo.plane} position={[6.43, 2.42, 1.04]} scale={[0.42, 0.8, 1]} material={glass} />
      <B s={[0.04, 0.32, 0.04]} p={[5.22, 1.95, 1.07]} m={m.chassis} />
      <group ref={cab} position={[HINGE_CAB.x, 0, HINGE_CAB.z]}>
        <RB s={[0.95, 1.0, 0.05]} p={[-0.475, 1.5, -0.025]} m={m.truckCab} rad={0.02} />
        <B s={[0.95, 0.05, 0.04]} p={[-0.475, 2.82, -0.02]} m={m.truckCab} />
        <B s={[0.05, 0.82, 0.04]} p={[-0.925, 2.41, -0.02]} m={m.truckCab} />
        <mesh geometry={kit.geo.plane} position={[-0.47, 2.41, -0.02]} scale={[0.86, 0.78, 1]} material={glass} />
        <B s={[0.1, 0.03, 0.03]} p={[-0.85, 1.6, 0.015]} m={m.chassis} cast={false} />
        <B s={[0.12, 0.03, 0.03]} p={[-0.45, 1.85, -0.065]} m={m.chassis} cast={false} />
        {m.logoCab && <mesh geometry={kit.geo.plane} position={[-0.5, 1.5, 0.002]} scale={[0.62, 0.62 * 434 / 1024, 1]} material={m.logoCab} />}
      </group>
      {/* steps */}
      {[0.42, 0.75].map(y => <RB key={y} s={[0.5, 0.04, 0.22]} p={[5.72, y, 0.98]} m={m.steelBright} rad={0.01} />)}
      <B s={[0.04, 0.4, 0.04]} p={[5.48, 0.6, 1.05]} m={m.chassis} cast={false} />
      <B s={[0.04, 0.4, 0.04]} p={[5.96, 0.6, 1.05]} m={m.chassis} cast={false} />
      {/* mirrors */}
      {[-1, 1].map(s => (
        <group key={s}>
          <B s={[0.03, 0.03, 0.3]} p={[6.62, 2.3, s * 1.18]} m={m.chassis} cast={false} />
          <RB s={[0.06, 0.36, 0.2]} p={[6.62, 2.3, s * 1.36]} m={m.chassis} rad={0.02} />
        </group>
      ))}
      {/* interior: floor, seats, dash, steering wheel, key */}
      <RB s={[1.6, 0.06, 2.0]} p={[5.85, 1.12, 0]} m={m.interior} rad={0.01} />
      {[0.5, -0.5].map(z => (
        <group key={z}>
          <RB s={[0.4, 0.36, 0.4]} p={[5.6, 1.33, z]} m={m.chassis} rad={0.02} />
          <RB s={[0.48, 0.1, 0.48]} p={[5.62, 1.55, z]} m={m.fabric} rad={0.04} />
          <RB s={[0.1, 0.62, 0.48]} p={[5.33, 1.92, z]} r={[0, 0, 0.12]} m={m.fabric} rad={0.04} />
        </group>
      ))}
      <RB s={[0.35, 0.38, 1.95]} p={[6.48, 1.8, 0]} m={m.plastic} rad={0.03} />
      <group position={[6.22, 1.86, 0.5]} rotation-z={1.04}><Cyl p={[0, 0, 0]} r={0.03} len={0.5} m={m.plastic} axis="y" low /></group>
      <group position={[5.98, 1.95, 0.5]} rotation-z={-0.95}><mesh geometry={steer} rotation-y={PI / 2} material={m.plastic} /></group>
      <B s={[0.03, 0.03, 0.02]} p={[6.12, 1.84, 0.66]} m={m.steelBright} cast={false} />
      <Worker look={{ skin: 2, shirt: 4, pants: 0, wear: "shirt", hat: "none", seed: 18.6 }} script={driver} />
    </group>
  );
}
const driverWalk = new Path([[3.6, 2.6], [5.0, 1.5]]);
const DRIVER_END_YAW = headingTo(3.6, 2.6, 5.0, 1.5);

function Exhaust() {
  const { kit, clock } = useFilm();
  const camera = useThree(s => s.camera);
  const mats = useMemo(() => Array.from({ length: PUFFS }, () => kit.m.puff.clone()), [kit]);
  const puffs = useRef<(THREE.Mesh | null)[]>([]);
  const dark = useMemo(() => new THREE.Color("#4e5257"), []), light = useMemo(() => new THREE.Color("#9a9ea3"), []);
  useTick(() => {
    const t = clock.current, da = departAct(t), n = puffCount(da);
    puffs.current.forEach(p => { if (p) p.visible = false; });
    for (let j = Math.max(0, n - PUFFS); j < n; j++) {
      const te = puffTime(j), age = da - te;
      if (age < 0 || age > LIFE) continue;
      const p = puffs.current[j % PUFFS];
      if (!p) continue;
      const u = age / LIFE, burst = j < 7;
      const x0 = TRUCK_X + truckDrive(te) + EXHAUST.x;
      p.visible = true;
      p.position.set(x0 - 0.25 * u, EXHAUST.y + 0.3 * u + 0.45 * u * u, EXHAUST.z + 0.08 + 0.6 * u);
      p.scale.setScalar((burst ? 0.22 : 0.16) + (burst ? 1.1 : 0.7) * u);
      p.quaternion.copy(camera.quaternion);
      const mat = mats[j % PUFFS];
      mat.color.copy(burst ? dark : light);
      mat.opacity = (burst ? 0.5 : 0.2) * (1 - u) * (1 - u) * smooth(Math.min(1, age / 0.08));
    }
  });
  return (
    <>
      {mats.map((mat, k) => <mesh key={k} ref={el => { puffs.current[k] = el; }} geometry={kit.geo.plane} material={mat} visible={false} />)}
    </>
  );
}

/* ================================================================ loader: waves the forklift in, swings the rear door shut, locks it */

const HINGE_R = { x: TRUCK_X - 0.03, z: HINGE_Z };
/** a point on the right rear door: r along the panel from its hinge edge, `out` off its outer face */
const doorPoint = (th: number, r: number, out: number) => ({
  x: HINGE_R.x - (r + HINGE_ARM) * Math.sin(th) - out * Math.cos(th),
  z: HINGE_R.z - (r + HINGE_ARM) * Math.cos(th) + out * Math.sin(th),
});
const STANCE_R = 0.9, STANCE_OUT = 0.45;
const loaderStart = doorPoint(REAR_OPEN, STANCE_R, STANCE_OUT);
const loaderWalk = new Path([[-0.4, 2.0], [loaderStart.x, loaderStart.z]]);
const LOADER_WALK_YAW = headingTo(-0.4, 2.0, loaderStart.x, loaderStart.z);
const doorFacing = (th: number) => Math.atan2(Math.cos(th), -Math.sin(th));

function loader(t: number, b: Body) {
  const la = act("load", t);
  if (la < 5.4) {
    b.pos.set(-0.4, 0, 2.0);
    b.yaw = -PI / 2;
    turn(b, -PI / 2, headingTo(-0.4, 2.0, 1.4, 0.55), la, 2.85, 3.3);
    if (la < 2.9) {
      // beckons the forklift in
      const k = Math.sin(la * 2 * PI * 1.5);
      reach(b, R, -0.62 - 0.1 * k, 1.5, 1.72, mj(seg(la, 0.1, 0.4)) * (1 - mj(seg(la, 2.6, 2.9))));
      lookAt(b, flX(la) + 1, 1.3, FL_Z, 1);
    } else {
      // "lower" signal while the pallet goes down onto the floor
      const sig = mj(seg(la, 4.45, 4.6)) * (1 - mj(seg(la, 4.95, 5.15)));
      reach(b, R, -0.05, 1.35 - 0.12 * seg(la, 4.6, 4.95), 1.75, sig);
      lookAt(b, TRUCK_X + 0.65, palletBottom(la) + 0.3, 0.55, 1);
    }
    return;
  }
  if (la < 6.45) {
    b.pos.set(-0.4, 0, 2.0); b.yaw = LOADER_WALK_YAW;
    walkRoute(b, loaderWalk, la, 5.4, 6.2);
    if (la > 6.15) turn(b, LOADER_WALK_YAW, doorFacing(REAR_OPEN), la, 6.15, 6.45);
    lookAt(b, HINGE_R.x - 1.0, 1.6, HINGE_R.z, 1);
    return;
  }
  // walks the door round on its hinge, pushing the outer face near the free edge
  const th = rearR(la), r = ramp(la, 6.4, 7.9, 0.45);
  const p = doorPoint(th, STANCE_R, STANCE_OUT);
  b.pos.set(p.x, 0, p.z); b.yaw = doorFacing(th);
  b.walk = Math.hypot(STANCE_R, STANCE_OUT) * (REAR_OPEN - th);
  b.gait = clamp(r.s * 1.0);
  b.lean = 0.12;
  const push = mj(seg(la, 6.3, 6.5)) * (1 - mj(seg(la, 7.95, 8.15)));
  const hl = doorPoint(th, 1.02, 0.07), hr = doorPoint(th, 0.8, 0.07);
  reach(b, L, hl.x, 1.45, hl.z, push);
  // then throws the lock lever
  const lock = mj(seg(la, 8.1, 8.25)) * (1 - mj(seg(la, 8.6, 8.8)));
  const lv = doorPoint(0, 0.85, 0.1);
  if (la < 8.05) reach(b, R, hr.x, 1.3, hr.z, push);
  else reach(b, R, lv.x, 1.62 - 0.28 * mj(seg(la, 8.25, 8.5)), lv.z, lock);
  lookAt(b, la < 8.0 ? hl.x : lv.x, 1.5, la < 8.0 ? hl.z : lv.z, 1);
}

/* ================================================================ the area */

export function DispatchArea() {
  const { kit } = useFilm();
  const m = kit.m;
  const blockMats = useMemo(() => {
    const side = kit.tex.cartonSide.clone(); side.wrapS = side.wrapT = THREE.RepeatWrapping; side.repeat.set(2, 3); side.needsUpdate = true;
    const top = kit.tex.cartonTop.clone(); top.wrapS = top.wrapT = THREE.RepeatWrapping; top.repeat.set(2, 2); top.needsUpdate = true;
    const s = new THREE.MeshStandardMaterial({ map: side, roughness: 0.9 });
    const tp = new THREE.MeshStandardMaterial({ map: top, roughness: 0.85 });
    return [s, s, tp, m.kraft, s, s];
  }, [kit, m]);

  return (
    <group>
      {/* loading bay markings either side of the truck */}
      {[-1.65, 1.65].map(z => <mesh key={z} rotation-x={-PI / 2} position={[5, 0.004, z]} material={m.lineYellow} receiveShadow><planeGeometry args={[11, 0.1]} /></mesh>)}
      <mesh rotation-x={-PI / 2} position={[-0.6, 0.004, 0]} material={m.lineYellow} receiveShadow><planeGeometry args={[0.1, 3.4]} /></mesh>
      <PackStation blockMats={blockMats} />
      <Forklift blockMats={blockMats} />
      <Truck blockMats={blockMats} />
      <Exhaust />
      <Worker look={{ skin: 0, shirt: 0, pants: 1, wear: "vest", hat: "yellow", gloves: true, seed: 19.8 }} script={loader} />
      {/* wheel chocks by the parked spot */}
      {[-1, 1].map(s => <RB key={s} s={[0.25, 0.16, 0.18]} p={[TRUCK_X + 1.0, 0.08, s * 1.3]} m={m.safety} rad={0.03} />)}
      <Racking x={-1} bays={3} load="cartons" />
      <Racking x={9} bays={2} load="cartons" />
    </group>
  );
}

/* ================================================================ headlights: always mounted, so the light count never changes */

export function TruckLights() {
  const { clock } = useFilm();
  const a = useRef<THREE.SpotLight>(null), b = useRef<THREE.SpotLight>(null);
  useFrame(() => {
    const t = clock.current, da = departAct(t);
    const on = da >= LIGHTS ? 1 : 0, x = STATION * SPACING + TRUCK_X + truckDrive(da) + 6.8;
    [a.current!, b.current!].forEach((l, k) => {
      const z = k ? -0.78 : 0.78;
      l.position.set(x, 1.0, z);
      l.target.position.set(x + 12, 0, z * 1.6);
      l.target.updateMatrixWorld();
      l.intensity = 45 * on;
    });
  });
  return (
    <>
      <spotLight ref={a} color="#fff3dc" angle={0.42} penumbra={0.65} distance={32} decay={1.4} intensity={0} />
      <spotLight ref={b} color="#fff3dc" angle={0.42} penumbra={0.65} distance={32} decay={1.4} intensity={0} />
    </>
  );
}
