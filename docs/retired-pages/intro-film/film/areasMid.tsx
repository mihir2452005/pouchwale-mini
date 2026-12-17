"use client";
/* eslint-disable react-hooks/immutability -- three.js objects are mutated inside useFrame on purpose: that is how react-three-fiber animates without re-rendering React every frame. */

/**
 * Days 4 to 8: curing room, slitter, pouch machine, quality bench, counting and banding.
 * Hand positions are kept inside a real arm's reach (about 0.63 m from the shoulder), so nothing floats.
 */

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { clamp, seg, smooth } from "../timeline";
import { useFilm } from "./context";
import { Extinguisher, Racking } from "./factory";
import { L, R, Worker, headingTo, lookAt, reach, turn, walkRoute, type Body } from "./human";
import { BUNDLE } from "./kit";
import { Path, mj, ramp, track } from "./motion";
import { B, Cabinet, Console, Cyl, Motor, PI, PathWeb, RB, Roll, StackLight, StandPouch, WEB_ROW, WEB_TILE, useTick, type V2 } from "./parts";
import { act } from "./shots";

/* ================================================================ curing room */

const DOOR_OPEN = 2.55;
const doorX = (a: number) => DOOR_OPEN * (1 - smooth(seg(a, 2.6, 3.3)));
const TROLLEY_X = -0.3, TROLLEY_END = -0.1;
const trolleyZ = (a: number) => 1.7 + (TROLLEY_END - 1.7) * ramp(a, 0, 1.6, 0.5).d;
const exitRoute = new Path([[TROLLEY_X, TROLLEY_END + 0.97], [-0.5, 2.8]]);
const EXIT_YAW = headingTo(TROLLEY_X, TROLLEY_END + 0.97, -0.5, 2.8);

export function CureArea() {
  const { kit } = useFilm();
  const m = kit.m;
  // own copies: the same heater and lamp materials glow independently in other areas
  const heat = useMemo(() => m.heat.clone(), [m]);
  const amber = useMemo(() => m.lampAmber.clone(), [m]);
  const door = useRef<THREE.Group>(null), trolley = useRef<THREE.Group>(null);

  useTick(t => {
    const a = act("cure", t);
    door.current!.position.x = doorX(a);
    trolley.current!.position.z = trolleyZ(a);
    const on = seg(a, 3.1, 3.5);
    amber.emissiveIntensity = a >= 3.15 ? 3 : 0;
    heat.emissiveIntensity = 0.2 + 1.8 * on;
    m.porthole.emissiveIntensity = 0.3 + 1.2 * on;
  });

  const pusher = (t: number, b: Body) => {
    const a = act("cure", t);
    if (a < 1.6) {
      const r = ramp(a, 0, 1.6, 0.5), z = trolleyZ(a);
      b.pos.set(TROLLEY_X, 0, z + 0.97); b.yaw = PI;
      b.walk = (1.7 - TROLLEY_END) * r.d; b.gait = clamp(r.s * 1.05);
      b.lean = 0.16;
      const hold = 1 - seg(a, 1.45, 1.6);
      reach(b, L, TROLLEY_X - 0.25, 1.0, z + 0.56, hold); reach(b, R, TROLLEY_X + 0.25, 1.0, z + 0.56, hold);
      lookAt(b, TROLLEY_X, 0.9, z - 1.2, 0.8);
    } else {
      // lets go, turns, and walks out toward camera before the door comes across
      b.pos.set(TROLLEY_X, 0, TROLLEY_END + 0.97);
      turn(b, PI, EXIT_YAW, a, 1.55, 1.95);
      if (a >= 1.95) walkRoute(b, exitRoute, a, 1.95, 3.35);
      lookAt(b, 1.4, 1.5, 1.5, 0.4 * seg(a, 2.2, 2.8));
    }
  };
  const closer = (t: number, b: Body) => {
    const a = act("cure", t);
    b.pos.set(1.55, 0, 1.45); b.yaw = PI;
    // one firm pull on the handle, then the door rolls shut on its rail
    const hx = doorX(a) - 1.18;
    const pull = track([[2.35, 0], [2.55, 1], [2.74, 1], [2.92, 0]], a)[0];
    reach(b, L, hx, 1.1, 1.0, pull);
    b.twist = 0.18 * seg(a, 2.55, 2.74) * (1 - seg(a, 2.9, 3.2));
    b.lean = 0.06;
    if (a < 2.3) lookAt(b, TROLLEY_X, 1.0, trolleyZ(a) + 0.4, 1);
    else lookAt(b, hx - 0.3, 1.25, 0.95, 1);
  };

  const W = 6, D = 4.2, H = 3.2, FZ = 0.8;
  return (
    <group position={[0, 0, -0.6]}>
      {/* insulated panel room */}
      <RB s={[W, H, 0.12]} p={[0, H / 2, FZ - D]} m={m.panel} rad={0.02} />
      {[-W / 2, W / 2].map(x => <RB key={x} s={[0.12, H, D]} p={[x, H / 2, FZ - D / 2]} m={m.panel} rad={0.02} />)}
      <RB s={[W + 0.1, 0.12, D + 0.1]} p={[0, H, FZ - D / 2]} m={m.panel} rad={0.02} />
      <RB s={[1.75, H, 0.12]} p={[-2.125, H / 2, FZ]} m={m.panel} rad={0.02} />
      <RB s={[1.75, H, 0.12]} p={[2.125, H / 2, FZ]} m={m.panel} rad={0.02} />
      <RB s={[2.5, 0.6, 0.12]} p={[0, 2.9, FZ]} m={m.panel} rad={0.02} />
      {/* aluminium trims at the panel joints */}
      {[-1.25, 1.25, -2.4, 2.4].map(x => <B key={x} s={[0.04, H, 0.02]} p={[x, H / 2, FZ + 0.07]} m={m.steelBright} cast={false} />)}
      {/* sliding door on its top rail */}
      <B s={[5.4, 0.08, 0.08]} p={[1.3, 2.7, FZ + 0.16]} m={m.steelBright} />
      <group ref={door} position={[DOOR_OPEN, 0, FZ + 0.12]}>
        <RB s={[2.6, 2.62, 0.08]} p={[0, 1.33, 0]} m={m.panel} rad={0.02} />
        <Cyl p={[-1.18, 1.1, 0.07]} r={0.018} len={0.5} m={m.steelBright} axis="y" low />
        {[-0.24, 0.24].map(y => <B key={y} s={[0.03, 0.03, 0.07]} p={[-1.18, 1.1 + y, 0.035]} m={m.steelBright} cast={false} />)}
        <mesh geometry={kit.geo.disc} position={[0.2, 1.75, 0.042]} scale={0.14} material={m.porthole} />
        <mesh geometry={kit.geo.cylLow} rotation-x={PI / 2} position={[0.2, 1.75, 0.04]} scale={[0.16, 0.02, 0.16]} material={m.steelBright} />
        <B s={[2.5, 0.05, 0.1]} p={[0, 0.04, 0]} m={m.rubber} cast={false} />
      </group>
      {/* controller with the heating lamp */}
      <group position={[-2.6, 0, FZ + 0.08]}>
        <RB s={[0.34, 0.44, 0.12]} p={[0, 1.5, 0]} m={m.machine} rad={0.015} />
        <Cyl p={[-0.08, 1.62, 0.065]} r={0.025} len={0.02} m={amber} cast={false} />
        <Cyl p={[0.05, 1.62, 0.065]} r={0.025} len={0.02} m={m.lampGreen} cast={false} />
        <B s={[0.2, 0.08, 0.006]} p={[0, 1.44, 0.062]} m={m.plastic} cast={false} />
        <Cyl p={[0, 2.35, -0.02]} r={0.018} len={1.5} m={m.steelBright} axis="y" low />
      </group>
      {/* heater on the back wall */}
      <RB s={[1.5, 0.6, 0.3]} p={[0, 2.5, FZ - D + 0.2]} m={m.machine} rad={0.02} />
      {[-0.15, -0.05, 0.05, 0.15].map(y => <B key={y} s={[1.3, 0.03, 0.02]} p={[0, 2.5 + y, FZ - D + 0.36]} m={heat} cast={false} />)}
      {/* roll stands inside */}
      {[-2.0, 2.0].map(x => (
        <group key={x} position={[x, 0, FZ - D + 1.2]}>
          {[-0.5, 0.5].map(dz => <B key={dz} s={[0.9, 0.06, 0.06]} p={[0, 0.95, dz]} m={m.steel} />)}
          {[-0.4, 0.4].flatMap(dx => [-0.5, 0.5].map(dz => <B key={`${dx}${dz}`} s={[0.06, 1.0, 0.06]} p={[dx, 0.5, dz]} m={m.steel} />))}
          <group rotation-y={PI / 2}>
            <Roll x={0} y={0.4} r={0.34} len={1.0} side={m.rollSide} end={m.rollEnd} travel={() => 0} />
            <Roll x={0} y={1.32} r={0.34} len={1.0} side={m.rollSide} end={m.rollEnd} travel={() => 0} />
          </group>
        </group>
      ))}
      {/* roll trolley */}
      <group ref={trolley} position={[TROLLEY_X, 0, 1.7]}>
        <RB s={[0.9, 0.06, 1.2]} p={[0, 0.3, 0]} m={m.accent} rad={0.01} />
        {[-0.35, 0.35].flatMap(x => [-0.48, 0.48].map(z => <Cyl key={`${x}${z}`} p={[x, 0.09, z]} r={0.08} len={0.05} m={m.rubber} axis="x" low />))}
        {[-0.35, 0.35].flatMap(x => [-0.48, 0.48].map(z => <B key={`f${x}${z}`} s={[0.06, 0.12, 0.06]} p={[x, 0.2, z]} m={m.machineDark} cast={false} />))}
        {[-0.3, 0.3].map(z => <RB key={z} s={[0.7, 0.14, 0.08]} p={[0, 0.39, z]} m={m.machineDark} rad={0.01} />)}
        <group rotation-y={PI / 2}><Roll x={0} y={0.74} r={0.36} len={1.0} side={m.rollSide} end={m.rollEnd} travel={() => 0} /></group>
        {[-0.3, 0.3].map(x => <Cyl key={x} p={[x, 0.66, 0.56]} r={0.016} len={0.7} m={m.steelBright} axis="y" low />)}
        <Cyl p={[0, 1.0, 0.56]} r={0.018} len={0.62} m={m.steelBright} axis="x" low />
      </group>
      <Worker look={{ skin: 0, shirt: 2, pants: 2, wear: "vest", hat: "yellow", seed: 8.4 }} script={pusher} />
      <Worker look={{ skin: 3, shirt: 1, wear: "lime", hat: "white", gloves: true, seed: 15.2 }} script={closer} />
      <Extinguisher p={[3.3, 0.4, 0.9]} />
      <Racking x={6.2} z={-6.1} bays={1} />
    </group>
  );
}

/* ================================================================ slitting */

const SLIT_SPEED = 1.0;
const masterR = (a: number) => 0.42 - 0.1 * clamp(a / 3.4);
const narrowR = (a: number) => 0.1 + 0.15 * clamp(a / 3.4);
const LANES = [-WEB_ROW - 0.003, 0, WEB_ROW + 0.003];
const SPREAD = 0.012; // radians each outer lane turns away after the knives
const BLADES = [-1.5 * WEB_ROW, -0.5 * WEB_ROW, 0.5 * WEB_ROW, 1.5 * WEB_ROW];

export function SlitArea() {
  const { kit } = useFilm();
  const m = kit.m;
  const knives = useRef<THREE.Group>(null);
  const feed = (t: number) => t * SLIT_SPEED;
  const inPts = (t: number): V2[] => [[-2.8, 0.8 + masterR(act("slit", t))], [-1.5, 1.445], [0, 1.38]];
  const outPts = (t: number): V2[] => [[0, 1.38], [1.4, 1.32], [2.6, 0.78 + narrowR(act("slit", t))]];
  useTick(t => { knives.current!.children.forEach(k => { k.rotation.y = -t * 9; }); });

  const operator = (t: number, b: Body) => {
    const a = act("slit", t);
    b.pos.set(0.55, 0, 1.25); b.yaw = headingTo(0.55, 1.25, 0.1, 0);
    reach(b, L, 0.28, 1.0, 0.9, 1);
    const close = track([[0, 0], [2.3, 0], [2.7, 1]], a)[0];
    b.lean = 0.05 + 0.2 * close;
    reach(b, R, 0.85, 1.0, 0.9, 0.6 + 0.4 * close);
    lookAt(b, 0.3 + 0.9 * close, 1.35, 0, 1);
  };

  return (
    <group>
      <RB s={[6.6, 0.1, 2.1]} p={[0, 0.05, 0]} m={m.machineDark} rad={0.02} />
      {/* back frame tall, front frame low */}
      <RB s={[6.0, 1.7, 0.14]} p={[0, 0.85, -0.72]} m={m.machine} rad={0.03} />
      <RB s={[1.2, 0.75, 0.14]} p={[-2.8, 0.38, 0.72]} m={m.machine} rad={0.03} />
      <RB s={[1.2, 0.75, 0.14]} p={[2.6, 0.38, 0.72]} m={m.machine} rad={0.03} />
      <RB s={[0.9, 1.2, 0.14]} p={[0, 0.6, 0.72]} m={m.machine} rad={0.03} />
      <Roll x={-2.8} y={0.8} r={t => masterR(act("slit", t))} len={1.0} side={m.rollSide} end={m.rollEnd} travel={feed} />
      <Roll x={-1.5} y={1.39} r={0.055} len={1.1} side={m.chrome} travel={feed} core={false} />
      <Roll x={0} y={1.32} r={0.06} len={1.1} side={m.chrome} travel={feed} core={false} />
      <Roll x={1.4} y={1.27} r={0.05} len={1.1} side={m.chrome} travel={feed} core={false} />
      <PathWeb pts={inPts} w={3 * WEB_ROW} mats={m.laminate} feed={feed} rows={3} />
      {/* slit lanes fan out a little after the knives (a spreader roll), so each narrow roll winds clear of its neighbour */}
      {LANES.map(z => (
        <group key={z} rotation-y={-SPREAD * Math.sign(z)}>
          <PathWeb pts={outPts} w={WEB_ROW - 0.004} z={z} mats={m.laminate} feed={feed} rows={1} />
          <Roll x={2.6} y={0.78} z={z} r={t => narrowR(act("slit", t))} len={WEB_ROW - 0.006} side={m.rollSide} end={m.rollEnd} travel={feed} core={false} />
        </group>
      ))}
      {/* knife beam with circular blades between the lanes */}
      <B s={[0.14, 0.12, 1.3]} p={[0, 1.66, 0]} m={m.machineDark} />
      {BLADES.map(z => <B key={z} s={[0.05, 0.16, 0.04]} p={[0, 1.55, z]} m={m.accent} />)}
      {BLADES.map(z => (
        <group key={z} position={[0, 1.455, z]} rotation-x={PI / 2}>
          <mesh geometry={kit.geo.cyl} scale={[0.075, 0.003, 0.075]} material={m.chrome} />
        </group>
      ))}
      {/* a bolt pattern on each blade hub, so the spin reads */}
      <group ref={knives}>
        {BLADES.map(z => (
          <group key={z} position={[0, 1.455, z]} rotation-x={PI / 2}>
            <mesh geometry={kit.geo.box} scale={[0.07, 0.0045, 0.012]} material={m.machineDark} />
          </group>
        ))}
      </group>
      <mesh geometry={kit.rbox(0.9, 0.42, 1.2, 0.02)} position={[0, 1.55, 0]} material={m.guard} />
      {/* rewind shaft with three narrow rolls */}
      <Cyl p={[2.6, 0.78, 0]} r={0.035} len={1.5} m={m.steelBright} />
      <Motor p={[2.6, 0.78, -0.98]} />
      <Motor p={[-2.8, 0.8, -0.98]} />
      <RB s={[4.6, 0.05, 0.05]} p={[0.2, 1.0, 0.9]} m={m.safety} rad={0.02} />
      {[-2.0, 2.4].map(x => <Cyl key={x} p={[x, 0.5, 0.9]} r={0.022} len={1.0} m={m.safety} axis="y" low />)}
      <Console p={[-1.6, 0, 1.35]} screen={m.hmiLine} />
      <StackLight p={[-0.4, 1.72, -0.72]} />
      <Cabinet p={[-3.8, 0, -1.6]} />
      <Worker look={{ skin: 3, shirt: 0, wear: "vest", hat: "white", gloves: true, seed: 9.1 }} script={operator} />
      <Racking x={-2.5} bays={2} />
    </group>
  );
}

/* ================================================================ pouch making */

const P = WEB_TILE / 4;              // one pouch width along the web
const CYC = 0.6;                     // one machine cycle: index, then dwell while the jaws seal
const X0 = -3.6;                     // first sealing station
const SEALS = [0, 1, 2, 3].map(k => X0 + k * 5 * P);
const KNIFE = X0 + 20 * P;
const BED_START = -5.5, ROLL_TOP: V2 = [-6.2, 0.85 + 0.26];
const S_BED = Math.hypot(BED_START - ROLL_TOP[0], 1.006 - ROLL_TOP[1]);
const PHASE = (S_BED + (X0 - BED_START)) % P;
const cycle = (t: number) => { const n = Math.floor(t / CYC); return { n, p: t / CYC - n }; };
const pouchFeed = (t: number) => { const { n, p } = cycle(t); return (n + mj(Math.min(1, p / 0.5))) * P + PHASE; };
const jaw = (t: number) => { const p = cycle(t).p; return p < 0.52 ? 0 : Math.sin(((p - 0.52) / 0.48) * PI); };
const CONV = 0.62, PIECES = 8, STACKER_X = KNIFE + 3.0, CONV_END = STACKER_X - 0.2;
const CUT_AT = 0.75;
const TRAVEL = (STACKER_X - KNIFE - P / 2) / CONV;

export function PouchArea() {
  const { kit } = useFilm();
  const m = kit.m;
  const heat = useMemo(() => m.heat.clone(), [m]);
  const jaws = useRef<THREE.Group>(null), knife = useRef<THREE.Mesh>(null), stack = useRef<THREE.Mesh>(null);
  const pieces = useRef<(THREE.Mesh | null)[]>([]);
  // the web reaches past the knife by the length indexed in this cycle, until it is cut
  const webPts = (t: number): V2[] => {
    const { p } = cycle(t), out = p < CUT_AT ? mj(Math.min(1, p / 0.5)) * P : 0;
    return [ROLL_TOP, [BED_START, 1.006], [KNIFE + out, 1.006]];
  };
  const stackH = (t: number) => {
    const delivered = Math.max(0, Math.floor((t - TRAVEL - CUT_AT * CYC) / CYC));
    return 0.006 + 0.003 * (delivered % 24);
  };

  useTick(t => {
    const d = jaw(t);
    jaws.current!.children.forEach((j, k) => { j.position.y = (k === 4 ? 1.03 : 1.06) + 0.2 * (1 - d); });
    heat.emissiveIntensity = 0.4 + 1.6 * d;
    const { n, p } = cycle(t);
    knife.current!.position.y = 1.21 + 0.19 * (p > 0.62 && p < 0.9 ? 1 - Math.sin(((p - 0.62) / 0.28) * PI) : 1);
    // cut pieces ride the conveyor and drop onto the stack
    const top = 0.88 + stackH(t);
    pieces.current.forEach((g, k) => {
      if (!g) return;
      const j = (p >= CUT_AT ? n : n - 1) - k, age = t - (j + CUT_AT) * CYC;
      const x = KNIFE + P / 2 + CONV * age;
      g.visible = age >= 0 && x < STACKER_X;
      const fall = clamp((x - CONV_END) / (STACKER_X - CONV_END));
      g.position.set(x, 1.008 + (top + 0.002 - 1.008) * fall * fall, 0);
      g.rotation.z = -0.25 * Math.sin(fall * PI);
    });
    const h = stackH(t);
    stack.current!.scale.y = h;
    stack.current!.position.y = 0.88 + h / 2;
  });

  const catcher = (t: number, b: Body) => {
    const a = act("pouch", t);
    b.pos.set(STACKER_X + 0.45, 0, 0.02); b.yaw = -PI / 2;
    // squares the growing stack every so often: a quick tap from both sides
    const k = (a % 1.1) / 1.1, tap = k < 0.3 ? Math.sin((k / 0.3) * PI) : 0;
    const top = 0.88 + stackH(t) + 0.02;
    reach(b, L, STACKER_X + 0.02, top + 0.02 * tap, 0.17 - 0.025 * tap, 1);
    reach(b, R, STACKER_X + 0.02, top + 0.02 * tap, -0.17 + 0.025 * tap, 1);
    b.lean = 0.22;
    lookAt(b, STACKER_X - 0.5 - 0.4 * Math.sin(a * 0.8), 1.0, 0, 1);
  };
  const operator = (t: number, b: Body) => {
    const a = act("pouch", t);
    b.pos.set(-4.55, 0, 1.72); b.yaw = PI;
    reach(b, R, -4.43, 1.15, 1.25, track([[0, 0.3], [0.6, 1], [1.2, 1], [1.5, 0]], a)[0]);
    lookAt(b, -2.4, 1.1, 0, 1);
  };

  return (
    <group>
      {/* unwind with the narrow printed roll */}
      {[-0.32, 0.32].map(z => <RB key={z} s={[0.4, 0.95, 0.1]} p={[-6.2, 0.48, z]} m={m.machine} />)}
      <Roll x={-6.2} y={0.85} r={0.26} len={WEB_ROW} side={m.rollSide} end={m.rollEnd} travel={pouchFeed} />
      {/* machine base and bed */}
      <RB s={[7.4, 0.84, 0.8]} p={[-2.0, 0.46, 0]} m={m.machine} rad={0.03} />
      {[-4.6, -3.0, -1.4, 0.2].map(x => <B key={x} s={[0.006, 0.7, 0.004]} p={[x, 0.46, 0.401]} m={m.machineDark} cast={false} />)}
      <RB s={[7.6, 0.12, 0.95]} p={[-2.0, 0.94, 0]} m={m.steelBright} rad={0.02} />
      <PathWeb pts={webPts} w={WEB_ROW} mats={m.laminate} feed={pouchFeed} rows={1} />
      {/* zipper spool and the zipper track laid along the top edge */}
      <Cyl p={[-4.6, 1.55, -0.32]} r={0.22} len={0.05} m={m.plastic} />
      <Cyl p={[-4.6, 1.55, -0.32]} r={0.05} len={0.09} m={m.steelBright} />
      <B s={[0.012, 0.56, 0.012]} p={[-4.5, 1.25, -0.115]} r={[0, 0, 0.35]} m={m.ink[3]} cast={false} />
      <B s={[KNIFE + 4.4, 0.004, 0.014]} p={[(KNIFE - 4.4) / 2, 1.009, -0.112]} m={m.ink[3]} cast={false} />
      {/* sealing portals: posts, beam, pneumatic cylinder; the heated jaws come down on every dwell */}
      {SEALS.map((x, k) => (
        <group key={x}>
          {[-0.5, 0.5].map(z => <RB key={z} s={[0.08, 0.95, 0.08]} p={[x, 1.45, z]} m={m.machineDark} rad={0.01} />)}
          <RB s={[0.24, 0.2, 1.12]} p={[x, 1.92, 0]} m={m.machine} rad={0.02} />
          <Cyl p={[x, 1.68, 0]} r={0.045} len={0.3} m={m.steelBright} axis="y" />
          <Cyl p={[x + 0.1, 1.95, 0.57]} r={0.018} len={0.02} m={k === 3 ? m.lampGreen : heat} cast={false} />
        </group>
      ))}
      <group ref={jaws}>
        {SEALS.map((x, k) => (
          <group key={x} position={[x, 1.26, 0]}>
            <mesh geometry={kit.rbox(0.07, 0.1, 0.42, 0.01)} material={k === 3 ? m.steelBright : heat} castShadow />
            <mesh geometry={kit.geo.cylLow} position={[0, 0.3, 0]} scale={[0.016, 0.5, 0.016]} material={m.chrome} />
          </group>
        ))}
        <group position={[-2.0, 1.23, -0.112]}>
          <mesh geometry={kit.rbox(0.9, 0.04, 0.03, 0.005)} material={heat} />
          {[-0.3, 0.3].map(x => <mesh key={x} geometry={kit.geo.cylLow} position={[x, 0.25, 0]} scale={[0.012, 0.46, 0.012]} material={m.chrome} />)}
        </group>
      </group>
      <RB s={[1.0, 0.1, 0.14]} p={[-2.0, 1.72, -0.112]} m={m.machine} rad={0.01} />
      {/* guillotine */}
      {[-0.32, 0.32].map(z => <RB key={z} s={[0.1, 0.7, 0.08]} p={[KNIFE, 1.3, z]} m={m.machineDark} rad={0.01} />)}
      <RB s={[0.2, 0.16, 0.8]} p={[KNIFE, 1.68, 0]} m={m.machine} rad={0.02} />
      <mesh ref={knife} geometry={kit.geo.box} scale={[0.015, 0.4, 0.5]} position={[KNIFE, 1.4, 0]} material={m.chrome} castShadow />
      {/* front guard */}
      <mesh geometry={kit.geo.plane} position={[-2.1, 1.4, 0.56]} scale={[5.0, 0.7, 1]} material={m.guard} />
      <B s={[5.0, 0.03, 0.03]} p={[-2.1, 1.76, 0.56]} m={m.safety} />
      <B s={[5.0, 0.03, 0.03]} p={[-2.1, 1.05, 0.56]} m={m.safety} />
      {/* output conveyor, stacker */}
      <RB s={[CONV_END - KNIFE, 0.05, 0.45]} p={[(KNIFE + CONV_END) / 2, 0.98, 0]} m={m.rubber} rad={0.02} />
      <RB s={[CONV_END - KNIFE, 0.12, 0.5]} p={[(KNIFE + CONV_END) / 2, 0.9, 0]} m={m.machineDark} rad={0.01} />
      {[KNIFE + 0.3, CONV_END - 0.2].map(x => <Cyl key={x} p={[x, 0.42, 0]} r={0.03} len={0.84} m={m.machineDark} axis="y" low />)}
      {Array.from({ length: PIECES }, (_, k) => (
        <mesh key={k} ref={el => { pieces.current[k] = el; }} geometry={kit.geo.box} scale={[0.2, 0.003, 0.3]} material={m.flat} castShadow receiveShadow />
      ))}
      <RB s={[0.5, 0.05, 0.6]} p={[STACKER_X + 0.05, 0.855, 0]} m={m.machine} rad={0.01} />
      {[-0.2, 0.2].flatMap(x => [-0.24, 0.24].map(z => <Cyl key={`${x}${z}`} p={[STACKER_X + 0.05 + x, 0.42, z]} r={0.02} len={0.84} m={m.steel} axis="y" low />))}
      <B s={[0.012, 0.16, 0.34]} p={[STACKER_X + 0.13, 0.96, 0]} m={m.steelBright} />
      <mesh ref={stack} geometry={kit.geo.box} position={[STACKER_X, 0.9, 0]} scale={[0.2, 0.02, 0.3]} material={m.flat} castShadow />
      <Motor p={[-3.0, 0.7, -0.6]} />
      <Console p={[-4.55, 0, 1.15]} screen={m.hmiLine} />
      <StackLight p={[-5.6, 0.98, 0.3]} />
      <Cabinet p={[-5.2, 0, -1.6]} />
      <Cabinet p={[-4.35, 0, -1.6]} />
      <Worker look={{ skin: 2, shirt: 0, wear: "vest", hat: "white", gloves: true, seed: 10.2 }} script={catcher} />
      <Worker look={{ skin: 4, shirt: 1, pants: 1, wear: "vest", hat: "yellow", seed: 11.7 }} script={operator} />
      <Racking x={2} bays={2} load="cartons" />
      <Extinguisher p={[-6.6, 0.4, -7.4]} />
    </group>
  );
}

/* ================================================================ quality check */

const TO_CHECK = [0.42, 0.62, 0.82, 1.02];
const PASSED = [-0.4, -0.6, -0.8];
const ROW_Z = 0.2;
/** the sample's base position and turn: picked up, held to the light, turned to check the back, set down with the passed ones */
const QC_KEYS = [
  [0, TO_CHECK[0], 0.925, ROW_Z, 0],
  [0.72, TO_CHECK[0], 0.925, ROW_Z, 0],
  [1.2, 0.02, 1.08, 0.24, 0],
  [1.5, 0.02, 1.08, 0.24, 0.2],
  [2.0, 0.02, 1.1, 0.24, PI - 0.25],
  [2.3, 0.02, 1.1, 0.24, PI - 0.25],
  [2.7, 0.02, 1.08, 0.24, 0],
  [3.1, 0.02, 1.08, 0.24, 0],
  [3.6, PASSED[0], 0.925, ROW_Z + 0.02, 0],
] as const;
const QO: number[] = [];

export function QcArea() {
  const { kit } = useFilm();
  const m = kit.m;
  const sample = useRef<THREE.Group>(null), tester = useRef<THREE.Group>(null);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const off = useMemo(() => new THREE.Vector3(), []);
  const Y = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  useTick(t => {
    const a = act("qc", t), o = track(QC_KEYS, a, QO);
    sample.current!.position.set(o[0], o[1], o[2]);
    sample.current!.rotation.y = o[3];
    tester.current!.position.y = 1.2 + 0.25 * ((t * 0.08) % 1);
  });

  /** a point on the sample in its own space (x across, y up from the base, z out of the front), in area space */
  const onSample = (a: number, x: number, y: number, z: number) => {
    const o = track(QC_KEYS, a, QO);
    off.set(x, y, z).applyAxisAngle(Y, o[3]);
    return off.add(tmp.set(o[0], o[1], o[2]));
  };

  const inspector = (t: number, b: Body) => {
    const a = act("qc", t);
    b.pos.set(0.05, 0, 0.58); b.yaw = PI;
    const held = track([[0, 0], [0.4, 0], [0.72, 1], [3.1, 1], [3.25, 0]], a)[0];
    const p = onSample(a, 0, 0.285, 0);
    reach(b, R, p.x, p.y, p.z, held);
    // second hand: steadies the base, lets go for the turn, runs along the zipper, then sets the pouch down
    const lw = track([[0, 0], [1.05, 0], [1.2, 1], [1.4, 1], [1.55, 0], [2.55, 0], [2.7, 1], [3.6, 1], [3.8, 0]], a)[0];
    const zx = -0.08 + 0.14 * seg(a, 2.7, 2.95) - 0.13 * seg(a, 2.95, 3.08);
    const q = a < 2 ? onSample(a, -0.08, 0.06, 0.01) : onSample(a, zx, 0.26, 0.03);
    reach(b, L, q.x, q.y, q.z, lw);
    b.lean = 0.1 + 0.14 * seg(a, 0.25, 0.6) * (1 - seg(a, 0.75, 1.1)) + 0.14 * seg(a, 3.15, 3.45);
    const c = onSample(a, 0, 0.16, 0);
    lookAt(b, c.x, c.y, c.z, 1);
  };
  const tech = (t: number, b: Body) => {
    b.pos.set(-2.3, 0, -0.6); b.yaw = headingTo(-2.3, -0.6, -2.43, -1.1);
    reach(b, R, -2.4, 1.2, -1.04, 1);
    lookAt(b, -2.85, 1.35 + 0.25 * ((t * 0.08) % 1), -1.3, 1);
  };

  return (
    <group>
      {/* inspection bench */}
      <RB s={[2.4, 0.05, 0.9]} p={[0, 0.9, 0]} m={m.desk} rad={0.01} />
      {[-1.12, 1.12].flatMap(x => [-0.4, 0.4].map(z => <Cyl key={`${x}${z}`} p={[x, 0.44, z]} r={0.022} len={0.88} m={m.steelBright} axis="y" low />))}
      <RB s={[2.3, 0.03, 0.8]} p={[0, 0.25, 0]} m={m.machine} rad={0.01} />
      {/* colour viewing booth with daylight tubes */}
      <group position={[-0.05, 0.925, -0.2]}>
        <RB s={[1.05, 0.66, 0.02]} p={[0, 0.33, -0.25]} m={m.boothGrey} rad={0.005} />
        {[-0.52, 0.52].map(x => <RB key={x} s={[0.02, 0.66, 0.52]} p={[x, 0.33, 0]} m={m.boothGrey} rad={0.005} />)}
        <RB s={[1.08, 0.06, 0.56]} p={[0, 0.68, 0]} m={m.machine} rad={0.01} />
        <mesh geometry={kit.geo.plane} rotation-x={PI / 2} position={[0, 0.648, 0]} scale={[1.0, 0.48, 1]} material={m.booth} />
        <mesh geometry={kit.geo.plane} rotation-x={-PI / 2} position={[0, 0.003, 0]} scale={[1.0, 0.5, 1]} material={m.boothGrey} />
      </group>
      {TO_CHECK.slice(1).map((x, j) => <StandPouch key={x} p={[x, 0.925, ROW_Z]} r={[0, 0.05 * (j - 1), 0]} />)}
      <group ref={sample}><StandPouch /></group>
      {PASSED.slice(1).map(x => <StandPouch key={x} p={[x, 0.925, ROW_Z + 0.02]} />)}
      {/* ruler, calipers, clipboard */}
      <B s={[0.3, 0.003, 0.03]} p={[0.32, 0.927, 0.38]} r={[0, 0.2, 0]} m={m.steelBright} cast={false} />
      <B s={[0.18, 0.008, 0.05]} p={[0.72, 0.93, 0.36]} r={[0, -0.3, 0]} m={m.steelBright} cast={false} />
      <RB s={[0.23, 0.01, 0.32]} p={[-0.75, 0.93, -0.12]} r={[0, 0.15, 0]} m={m.plastic} rad={0.004} />
      <mesh geometry={kit.geo.plane} rotation={[-PI / 2, 0, 0.15]} position={[-0.75, 0.936, -0.11]} scale={[0.21, 0.27, 1]} material={m.desk} />
      <Worker look={{ skin: 3, shirt: 3, wear: "coat", hat: "cap", seed: 12.3 }} script={inspector} />
      {/* seal-strength tester and its technician */}
      <group position={[-2.85, 0, -1.3]}>
        <RB s={[0.7, 0.9, 0.6]} p={[0, 0.45, 0]} m={m.machine} rad={0.02} />
        {[-0.22, 0.22].map(x => <Cyl key={x} p={[x, 1.4, 0]} r={0.03} len={1.1} m={m.chrome} axis="y" low />)}
        <RB s={[0.6, 0.1, 0.18]} p={[0, 1.98, 0]} m={m.machine} rad={0.01} />
        <group ref={tester}><RB s={[0.5, 0.08, 0.14]} p={[0, 0, 0]} m={m.accent} rad={0.01} /></group>
        <RB s={[0.3, 0.22, 0.04]} p={[0.42, 1.2, 0.2]} r={[0, -0.6, 0]} m={m.plastic} rad={0.01} />
      </group>
      <Worker look={{ skin: 1, shirt: 4, wear: "coat", hat: "cap", seed: 13.9 }} script={tech} />
      <Cabinet p={[2.6, 0, -1.4]} s={[1.0, 1.9, 0.5]} />
      <Racking x={-5} bays={2} load="cartons" />
    </group>
  );
}

/* ================================================================ counting and finishing */

const TOP = 0.88;
const SLAB = 0.015;
const PILE = { x: 0.4, z: -0.15 }, SCALE = { x: 0.1, z: -0.12 }, BANDER = { x: -0.22, z: -0.12 }, DONE = { x: -0.5, z: -0.15 };
const ON_SCALE = TOP + 0.038, IN_BANDER = TOP + 0.12, DONE_TOP = TOP + 2 * BUNDLE.h;

/** the bundle being made: bottom-centre position. On the scale, lifted into the bander, then onto the finished stack */
const BUNDLE_KEYS = [
  [0, SCALE.x, ON_SCALE, SCALE.z],
  [1.8, SCALE.x, ON_SCALE, SCALE.z],
  [2.05, SCALE.x - 0.12, IN_BANDER + 0.05, SCALE.z],
  [2.3, BANDER.x, IN_BANDER, BANDER.z],
  [2.65, BANDER.x, IN_BANDER, BANDER.z],
  [2.95, DONE.x, DONE_TOP + 0.08, DONE.z],
  [3.2, DONE.x, DONE_TOP, DONE.z],
] as const;
/** the packet of pouches taken from the loose pile and squared onto the bundle */
const SLAB_KEYS = [
  [0.42, PILE.x, TOP + 0.078, PILE.z],
  [0.62, PILE.x - 0.1, TOP + 0.16, (PILE.z + SCALE.z) / 2],
  [0.85, SCALE.x, TOP + 0.13, SCALE.z],
  [0.97, SCALE.x, ON_SCALE + 3 * SLAB + SLAB / 2, SCALE.z],
] as const;
const BO: number[] = [], SO: number[] = [];

export function CountArea() {
  const { kit } = useFilm();
  const m = kit.m;
  const bundle = useRef<THREE.Mesh>(null), slab = useRef<THREE.Mesh>(null), band = useRef<THREE.Mesh>(null);

  useTick(t => {
    const a = act("count", t);
    const h = (a < 0.97 ? 3 : 4) * SLAB;
    const o = track(BUNDLE_KEYS, a, BO);
    bundle.current!.scale.y = h;
    bundle.current!.position.set(o[0], o[1] + h / 2, o[2]);
    band.current!.visible = a >= 2.5;
    band.current!.position.set(o[0], o[1] + h / 2, o[2]);
    band.current!.scale.y = h + 0.003;
    const carry = a > 0.42 && a < 0.97;
    slab.current!.visible = carry;
    if (carry) {
      const s = track(SLAB_KEYS, a, SO);
      slab.current!.position.set(s[0], s[1], s[2]);
    }
  });

  const worker = (t: number, b: Body) => {
    const a = act("count", t);
    b.pos.set(-0.05, 0, -0.55); b.yaw = 0;
    b.lean = 0.24;
    const o = track(BUNDLE_KEYS, a, BO);
    const bx = o[0], by = o[1], bz = o[2];
    if (a < 1.0) {
      // left hand fetches a packet from the pile; right hand steadies the bundle on the scale
      const s = track(SLAB_KEYS, a, SO);
      const w = track([[0.1, 0], [0.42, 1], [0.97, 1], [1.05, 0.6]], a)[0];
      if (a < 0.42) reach(b, L, PILE.x + 0.1, TOP + 0.08, PILE.z, w);
      else reach(b, L, s[0] + 0.1, s[1] + 0.005, s[2], w);
      reach(b, R, SCALE.x - 0.12, ON_SCALE + 0.03, SCALE.z, 0.5);
      lookAt(b, a < 0.5 ? PILE.x : SCALE.x, TOP, -0.12, 1);
    } else if (a < 1.5) {
      // squares the stack with two taps
      const tap = Math.max(0, Math.sin(((a - 1.0) / 0.25) * PI));
      reach(b, L, bx + 0.12 - 0.02 * tap, by + 0.03, bz, 1);
      reach(b, R, bx - 0.12 + 0.02 * tap, by + 0.03, bz, 1);
      lookAt(b, bx, by, bz, 1);
    } else {
      const grip = track([[1.5, 1], [3.2, 1], [3.4, 0.2]], a)[0];
      reach(b, L, bx + 0.11, by + 0.03, bz, grip);
      reach(b, R, bx - 0.11, by + 0.03, bz, grip);
      lookAt(b, bx, by, bz, 1);
    }
  };

  return (
    <group>
      <RB s={[1.8, 0.04, 0.8]} p={[0, TOP - 0.02, 0]} m={m.desk} rad={0.01} />
      {[-0.86, 0.86].flatMap(x => [-0.36, 0.36].map(z => <Cyl key={`${x}${z}`} p={[x, (TOP - 0.04) / 2, z]} r={0.022} len={TOP - 0.04} m={m.steelBright} axis="y" low />))}
      <RB s={[1.7, 0.03, 0.7]} p={[0, 0.2, 0]} m={m.machine} rad={0.01} />
      {/* loose pouches in a tray */}
      <RB s={[0.28, 0.03, 0.36]} p={[PILE.x, TOP + 0.015, PILE.z]} m={m.accent} rad={0.008} />
      <mesh geometry={kit.geo.box} position={[PILE.x, TOP + 0.05, PILE.z]} scale={[0.2, 0.04, 0.3]} rotation-y={0.06} material={m.flat} castShadow />
      <mesh geometry={kit.geo.box} position={[PILE.x + 0.01, TOP + 0.078, PILE.z - 0.01]} scale={[0.2, 0.016, 0.3]} rotation-y={-0.08} material={m.flat} castShadow />
      <mesh ref={slab} geometry={kit.geo.box} scale={[0.2, SLAB, 0.3]} material={m.flat} castShadow />
      {/* counting scale */}
      <RB s={[0.3, 0.03, 0.34]} p={[SCALE.x, TOP + 0.015, SCALE.z]} m={m.machine} rad={0.01} />
      <RB s={[0.27, 0.008, 0.31]} p={[SCALE.x, TOP + 0.034, SCALE.z]} m={m.steelBright} rad={0.003} />
      <RB s={[0.2, 0.07, 0.05]} p={[SCALE.x, TOP + 0.04, SCALE.z + 0.22]} r={[-0.4, 0, 0]} m={m.machine} rad={0.01} />
      <Cyl p={[SCALE.x + 0.06, TOP + 0.06, SCALE.z + 0.235]} r={0.008} len={0.005} m={m.lampGreen} axis="z" low cast={false} />
      {/* banding machine: the arch wraps a paper band round each bundle */}
      <RB s={[0.3, 0.12, 0.42]} p={[BANDER.x, TOP + 0.06, BANDER.z]} m={m.machine} rad={0.02} />
      {[-0.2, 0.2].map(z => <RB key={z} s={[0.06, 0.24, 0.03]} p={[BANDER.x, IN_BANDER + 0.12, BANDER.z + z]} m={m.machine} rad={0.01} />)}
      <RB s={[0.06, 0.04, 0.43]} p={[BANDER.x, IN_BANDER + 0.25, BANDER.z]} m={m.machine} rad={0.01} />
      <mesh ref={bundle} geometry={kit.geo.box} scale={[BUNDLE.w, 0.06, BUNDLE.d]} material={m.bundle} castShadow receiveShadow />
      <mesh ref={band} geometry={kit.geo.box} scale={[0.04, 0.062, BUNDLE.d + 0.005]} material={m.band} />
      {/* finished, banded bundles stacked at the end of the bench */}
      {[0, 1].map(k => (
        <group key={k} position={[DONE.x, TOP + BUNDLE.h * (k + 0.5), DONE.z]} rotation-y={k * 0.03}>
          <mesh geometry={kit.geo.box} scale={[BUNDLE.w, BUNDLE.h, BUNDLE.d]} material={m.bundle} castShadow receiveShadow />
          <mesh geometry={kit.geo.box} scale={[0.04, BUNDLE.h + 0.002, BUNDLE.d + 0.005]} material={m.band} />
        </group>
      ))}
      <Worker look={{ skin: 1, shirt: 0, pants: 1, wear: "vest", hat: "cap", gloves: false, seed: 14.4 }} script={worker} />
      {/* totes of bundles waiting for packing */}
      {[1.5, 2.1].map(x => (
        <group key={x} position={[x, 0, -0.9]}>
          <RB s={[0.55, 0.32, 0.4]} p={[0, 0.66, 0]} m={m.accent} rad={0.02} />
          <RB s={[0.6, 0.5, 0.45]} p={[0, 0.25, 0]} m={m.steel} rad={0.01} />
        </group>
      ))}
      <Racking x={3} bays={2} load="cartons" />
    </group>
  );
}
