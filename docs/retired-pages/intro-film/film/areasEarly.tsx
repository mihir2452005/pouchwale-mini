"use client";
/* eslint-disable react-hooks/immutability -- three.js objects are mutated inside useFrame on purpose: that is how react-three-fiber animates without re-rendering React every frame. */

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { clamp, seg } from "../timeline";
import { useFilm } from "./context";
import { Drum, Extinguisher, Racking } from "./factory";
import { L, R, Worker, headingTo, lookAt, reach, walkRoute, type Body } from "./human";
import { Path, track, trackV } from "./motion";
import { B, Cabinet, Console, Cyl, Duct, Motor, PI, PathWeb, RB, Roll, StackLight, StandPouch, useTick, type V2 } from "./parts";
import { act } from "./shots";

const V = () => new THREE.Vector3();

/* ================================================================ artwork approval */

/** the desk is built facing -z in its own space, then turned so the reviewer looks down the factory line */
const DESK = { x: -2, z: 1.0, ry: -PI / 2 };
const PROOF = { x: 0.42, z: 0.04, r: 0.06 };
const MARK = { x: 0.46, z: -0.03 };
const PAD = { x: 0.66, z: 0.17 };
const STAMP_H = 0.115; // rubber face to knob top

/** where the stamp's rubber face is, at action-second a: rests on the pad, lifted, pressed onto the proof, returned */
const STAMP_KEYS = [
  [0, PAD.x, 0.762, PAD.z],
  [2.95, PAD.x, 0.762, PAD.z],
  [3.22, MARK.x, 0.86, MARK.z],
  [3.36, MARK.x, 0.7525, MARK.z],
  [3.52, MARK.x, 0.7525, MARK.z],
  [3.8, MARK.x + 0.08, 0.86, MARK.z + 0.06],
  [4.1, PAD.x, 0.762, PAD.z],
] as const;
const STAMPED = 3.36;

export function ArtworkArea() {
  const { kit } = useFilm();
  const m = kit.m;
  const stamp = useRef<THREE.Group>(null), mouse = useRef<THREE.Mesh>(null);
  const sp = useMemo(() => V(), []);

  useTick(t => {
    const a = act("artwork", t);
    trackV(STAMP_KEYS, a, sp);
    stamp.current!.position.copy(sp);
    stamp.current!.rotation.z = a > 3.6 && a < 4.1 ? -0.12 * Math.sin(((a - 3.6) / 0.5) * PI) : 0;
    m.mark.opacity = a >= STAMPED ? 0.92 : 0;
    const checked = a < 1.9 ? 0 : Math.min(4, 1 + Math.floor((a - 1.9) / 0.22));
    kit.review.draw(checked, a >= STAMPED);
    mouse.current!.position.x = 0.25 + (a < 2.7 ? 0.015 * Math.sin(a * 3.1) : 0);
  });

  const reviewer = (t: number, b: Body) => {
    const a = act("artwork", t);
    b.pos.set(-0.03, 0, 0.66); b.yaw = PI;
    b.sit = 1; b.seatH = 0.5; b.feetFwd = 0.4;
    trackV(STAMP_KEYS, a, sp);
    const onStamp = clamp(seg(a, 2.6, 2.95)) * (1 - clamp(seg(a, 4.1, 4.35)));
    // right hand: mouse, then the stamp knob, then back to the mouse
    if (onStamp > 0) reach(b, R, sp.x, sp.y + STAMP_H, sp.z, 1);
    else reach(b, R, 0.25 + (a < 2.7 ? 0.015 * Math.sin(a * 3.1) : 0), 0.79, 0.14, 1);
    if (a > 2.6 && a < 2.95) { const k = seg(a, 2.6, 2.95), o = track([[0, 0.25, 0.79, 0.14], [1, PAD.x, 0.762 + STAMP_H, PAD.z]], k); reach(b, R, o[0], o[1], o[2], 1); }
    if (a > 4.1 && a < 4.35) { const k = seg(a, 4.1, 4.35), o = track([[0, PAD.x, 0.762 + STAMP_H, PAD.z], [1, 0.25, 0.79, 0.14]], k); reach(b, R, o[0], o[1], o[2], 1); }
    // left hand: keyboard, then steadies the proof while it is stamped
    const hold = track([[0, 0], [2.75, 0], [3.05, 1], [3.7, 1], [3.95, 0]], a)[0];
    reach(b, L, -0.18 + 0.47 * hold, 0.775 - 0.02 * hold, 0.16 - 0.04 * hold, 1);
    b.lean = 0.08 + 0.14 * track([[0, 0], [2.7, 0], [3.1, 1], [3.6, 1], [4.0, 0]], a)[0];
    // eyes: screen, proof while stamping, screen again for the green tick
    const onProof = track([[0, 0], [2.45, 0], [2.7, 1], [3.75, 1], [3.95, 0]], a)[0];
    lookAt(b, -0.15 + 0.6 * onProof, 1.08 - 0.33 * onProof, -0.25 + 0.25 * onProof, 1);
  };

  return (
    <group position={[DESK.x, 0, DESK.z]} rotation-y={DESK.ry}>
      {/* desk */}
      <RB s={[1.6, 0.035, 0.8]} p={[0, 0.733, 0]} m={m.desk} rad={0.01} />
      {[-0.76, 0.76].map(x => <RB key={x} s={[0.04, 0.715, 0.72]} p={[x, 0.357, 0]} m={m.machineDark} rad={0.01} />)}
      <RB s={[1.48, 0.3, 0.02]} p={[0, 0.55, -0.36]} m={m.machineDark} rad={0.005} />
      {/* monitor */}
      <RB s={[0.24, 0.015, 0.18]} p={[-0.15, 0.758, -0.25]} m={m.plastic} rad={0.006} />
      <Cyl p={[-0.15, 0.86, -0.29]} r={0.018} len={0.2} m={m.steelBright} axis="y" low />
      <RB s={[0.64, 0.38, 0.03]} p={[-0.15, 1.08, -0.27]} m={m.plastic} rad={0.008} />
      <mesh geometry={kit.geo.plane} position={[-0.15, 1.085, -0.2545]} scale={[0.6, 0.34, 1]} material={m.review} />
      {/* keyboard, mouse, mug, samples */}
      <RB s={[0.44, 0.018, 0.14]} p={[-0.15, 0.76, 0.08]} m={m.plastic} rad={0.006} />
      <mesh ref={mouse} geometry={kit.rbox(0.06, 0.03, 0.1, 0.014)} position={[0.25, 0.765, 0.14]} material={m.plastic} castShadow />
      <Cyl p={[-0.6, 0.8, 0.16]} r={0.04} len={0.1} m={m.desk} axis="y" />
      <StandPouch p={[-0.6, 0.751, -0.22]} r={[0, 0.35, 0]} />
      <StandPouch p={[-0.42, 0.751, -0.26]} r={[0, -0.2, 0]} />
      {/* proof, ink pad, stamp */}
      <group position={[PROOF.x, 0.7515, PROOF.z]} rotation={[-PI / 2, 0, PROOF.r]}>
        <mesh geometry={kit.geo.plane} scale={[0.297, 0.42, 1]} material={m.proof} receiveShadow />
      </group>
      <mesh geometry={kit.geo.plane} position={[MARK.x, 0.7522, MARK.z]} rotation={[-PI / 2, 0, PROOF.r + 0.1]} scale={[0.11, 0.041, 1]} material={m.mark} />
      <RB s={[0.13, 0.012, 0.09]} p={[PAD.x, 0.756, PAD.z]} m={m.plastic} rad={0.004} />
      <group ref={stamp}>
        <B s={[0.1, 0.008, 0.038]} p={[0, 0.004, 0]} m={m.tape} cast={false} />
        <RB s={[0.106, 0.022, 0.044]} p={[0, 0.019, 0]} m={m.wood} rad={0.004} />
        <Cyl p={[0, 0.06, 0]} r={0.011} len={0.07} m={m.wood} axis="y" low />
        <mesh geometry={kit.geo.sphere} position={[0, 0.1, 0]} scale={0.022} material={m.wood} castShadow />
      </group>
      {/* chair */}
      <group position={[0, 0, 0.7]}>
        <RB s={[0.48, 0.08, 0.46]} p={[0, 0.46, 0]} m={m.fabric} rad={0.03} />
        <RB s={[0.44, 0.52, 0.06]} p={[0, 0.82, 0.26]} m={m.fabric} rad={0.03} />
        <Cyl p={[0, 0.27, 0]} r={0.025} len={0.36} m={m.steelBright} axis="y" low />
        {[0, 1, 2, 3, 4].map(k => <B key={k} s={[0.3, 0.03, 0.04]} p={[Math.cos((k / 5) * PI * 2) * 0.15, 0.06, Math.sin((k / 5) * PI * 2) * 0.15]} r={[0, -(k / 5) * PI * 2, 0]} m={m.plastic} />)}
      </group>
      <Worker look={{ skin: 1, shirt: 3, wear: "shirt", hat: "none", glasses: false, seed: 1.3 }} script={reviewer} />
      {/* glass partition and a filing cabinet: the prepress office corner */}
      <group position={[0, 0, -1.3]}>
        {[-0.8, 0.8].map(x => <B key={x} s={[0.05, 2.2, 0.05]} p={[x * 1.5, 1.1, 0]} m={m.steelBright} />)}
        <B s={[2.45, 0.05, 0.05]} p={[0, 2.2, 0]} m={m.steelBright} />
        <B s={[2.45, 0.9, 0.04]} p={[0, 0.45, 0]} m={m.machine} />
        <mesh position={[0, 1.55, 0]} geometry={kit.geo.plane} scale={[2.4, 1.3, 1]} material={m.guard} />
      </group>
      <Cabinet p={[1.15, 0, -0.1]} s={[0.5, 1.3, 0.6]} ry={-PI / 2} />
    </group>
  );
}

/* ================================================================ pre-press: cylinder engraving */

const ENG = { y: 1.12, z: -0.5, r: 0.14, len: 1.2 };
const headX = (a: number) => -0.62 + 1.24 * clamp(a / 3.2);

export function PrepressArea() {
  const { kit } = useFilm();
  const m = kit.m;
  const cyl = useRef<THREE.Group>(null), head = useRef<THREE.Group>(null), trolley = useRef<THREE.Group>(null);
  const clip = useMemo(() => new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0), []);
  const engraved = useMemo(() => {
    const mm = m.engraved.clone();
    mm.clippingPlanes = [clip];
    return mm;
  }, [m, clip]);
  useTick(t => {
    const a = act("prepress", t);
    cyl.current!.rotation.x = t * 7;
    const hx = headX(a);
    head.current!.position.x = hx;
    // the clipping plane is in world space; this area sits at x = 16
    clip.constant = 16 + hx;
    const r = clamp((a + 0.4) / 3.6);
    trolley.current!.position.x = 3.4 - 4.6 * r - 0.75;
  });

  const operator = (t: number, b: Body) => {
    const a = act("prepress", t);
    b.pos.set(-1.85, 0, 0.75); b.yaw = -PI / 2;
    // taps on the touch panel, then watches the cylinder with a hand on the console
    const tap = a < 1.3 ? Math.max(0, Math.sin(a * 9)) : 0;
    const toPanel = track([[0, 1], [1.3, 1], [1.6, 0.35]], a)[0];
    reach(b, R, -2.27 + 0.05 * tap, 1.14, 0.66, toPanel);
    reach(b, L, -2.15, 1.04, 0.92, track([[0, 0], [1.4, 0], [1.8, 1]], a)[0]);
    const watch = track([[0, 0], [1.2, 0], [1.6, 1]], a)[0];
    lookAt(b, -2.3 + 2.3 * watch, 1.14, 0.68 - 1.2 * watch, 1);
    b.twist = 0.35 * watch;
  };
  const pusher = (t: number, b: Body) => {
    const a = act("prepress", t);
    const r = clamp((a + 0.4) / 3.6);
    b.pos.set(3.4 - 4.6 * r + 0.1, 0, -2.3);
    b.yaw = -PI / 2;
    b.walk = 4.6 * r;
    b.gait = 0.85;
    const hx = 3.4 - 4.6 * r - 0.75 + 0.42;
    reach(b, L, hx, 0.98, -2.05, 1); reach(b, R, hx, 0.98, -2.55, 1);
    lookAt(b, hx - 1.5, 0.8, -2.3, 0.6);
  };

  return (
    <group>
      {/* engraving machine: plinth, bed, headstock, tailstock */}
      <RB s={[3.6, 0.12, 1.4]} p={[0, 0.06, ENG.z]} m={m.machineDark} />
      <RB s={[3.4, 0.74, 1.2]} p={[0, 0.49, ENG.z]} m={m.machine} rad={0.04} />
      <B s={[3.2, 0.006, 0.004]} p={[0, 0.6, ENG.z + 0.601]} m={m.machineDark} cast={false} />
      <RB s={[0.62, 0.95, 1.1]} p={[-1.35, 1.32, ENG.z]} m={m.machine} rad={0.04} />
      <RB s={[0.46, 0.62, 0.9]} p={[1.3, 1.17, ENG.z]} m={m.machine} rad={0.04} />
      <Motor p={[-1.35, 1.95, ENG.z - 0.1]} s={1.1} />
      <StackLight p={[-1.5, 1.8, ENG.z + 0.4]} />
      <Cyl p={[0, ENG.y, ENG.z]} r={0.04} len={2.4} m={m.chrome} axis="x" />
      <group position={[0, ENG.y, ENG.z]} ref={cyl}>
        <Cyl p={[0, 0, 0]} r={ENG.r} len={ENG.len} m={m.copper} axis="x" />
        <mesh geometry={kit.geo.cylOpen} rotation-z={PI / 2} scale={[ENG.r + 0.0015, ENG.len, ENG.r + 0.0015]} material={engraved} />
      </group>
      {/* carriage rail and the engraving head with its diamond stylus */}
      <Cyl p={[0, ENG.y - 0.08, ENG.z + 0.33]} r={0.025} len={2.5} m={m.chrome} axis="x" />
      <B s={[2.5, 0.06, 0.12]} p={[0, ENG.y - 0.16, ENG.z + 0.33]} m={m.machineDark} />
      <group ref={head} position={[0, ENG.y, ENG.z + 0.3]}>
        <RB s={[0.2, 0.24, 0.22]} p={[0, 0, 0.02]} m={m.machine} rad={0.02} />
        <B s={[0.2, 0.03, 0.222]} p={[0, 0.06, 0.02]} m={m.accent} cast={false} />
        <mesh position={[0, 0, -0.13]} rotation-x={-PI / 2} material={m.steelBright} geometry={kit.geo.cylLow} scale={[0.02, 0.07, 0.02]} />
        <Cyl p={[0, 0.16, 0.05]} r={0.012} len={0.12} m={m.plastic} axis="y" low />
      </group>
      {/* polycarbonate hood over the cylinder, with its frame */}
      <mesh geometry={kit.rbox(2.2, 0.62, 0.95, 0.03)} position={[0, 1.35, ENG.z]} material={m.guard} />
      {[-1.1, 1.1].map(x => <B key={x} s={[0.04, 0.62, 0.04]} p={[x, 1.35, ENG.z + 0.475]} m={m.machineDark} />)}
      <B s={[2.24, 0.04, 0.04]} p={[0, 1.66, ENG.z + 0.475]} m={m.machineDark} />
      <Console p={[-2.4, 0, 0.75]} ry={PI / 2} screen={m.hmiEngrave} />
      <Cabinet p={[-3.2, 0, -1.6]} />
      <Cabinet p={[-2.35, 0, -1.6]} />
      {/* finished chrome cylinders waiting on the rack, copper blanks below */}
      <group position={[3.6, 0, -3.4]}>
        {[-0.75, 0.75].map(x => <B key={x} s={[0.08, 1.5, 0.6]} p={[x, 0.75, 0]} m={m.accent} />)}
        {[0.45, 1.0, 1.45].map((y, j) => [-0.18, 0.18].map(z => <Cyl key={`${y}${z}`} p={[0, y, z]} r={0.13} len={1.3} m={j === 0 ? m.copper : m.chrome} axis="x" />))}
      </group>
      {/* a colleague bringing the next copper cylinder */}
      <group ref={trolley} position={[2.65, 0, -2.3]}>
        <RB s={[0.9, 0.05, 0.6]} p={[0, 0.35, 0]} m={m.accent} rad={0.01} />
        {[-0.32, 0.32].flatMap(x => [-0.24, 0.24].map(z => <Cyl key={`${x}${z}`} p={[x, 0.07, z]} r={0.07} len={0.04} m={m.rubber} low />))}
        {[-0.32, 0.32].map(x => <B key={x} s={[0.05, 0.16, 0.5]} p={[x, 0.45, 0]} m={m.machineDark} />)}
        <Cyl p={[0, 0.6, 0]} r={0.13} len={1.1} m={m.copper} axis="x" />
        <Cyl p={[0.42, 0.98, 0]} r={0.018} len={0.6} m={m.steelBright} axis="z" low />
        {[-0.25, 0.25].map(z => <Cyl key={z} p={[0.42, 0.67, z]} r={0.016} len={0.62} m={m.steelBright} axis="y" low />)}
      </group>
      <Worker look={{ skin: 0, shirt: 0, wear: "vest", hat: "white", seed: 2.1 }} script={operator} />
      <Worker look={{ skin: 2, shirt: 2, pants: 1, wear: "lime", hat: "yellow", seed: 4.7 }} script={pusher} />
      <Extinguisher p={[-4.2, 0.4, -7.4]} />
      <Racking x={-4} bays={2} />
    </group>
  );
}

/* ================================================================ rotogravure printing */

const UNITS = [-3.6, -1.2, 1.2, 3.6];
const NIP = 1.02, LOW = 0.97, HOOD = 1.92;
const PRINT_SPEED = 1.3;
/** web route: unwind, then through each unit's nip, up through its dryer and down to the next, then to the rewind */
function pressPath(rewindR: number): V2[] {
  const p: V2[] = [[-5.8, 1.0 + 0.46], [-5.0, 1.62], [-4.5, LOW]];
  UNITS.forEach((x, k) => {
    p.push([x, NIP], [x + 0.22, HOOD], [x + 0.78, HOOD], [x + 1.25, LOW]);
    if (k < 3) p.push([x + 1.5, LOW]);
  });
  p.push([5.25, 1.5], [5.8, 0.85 + rewindR]);
  return p;
}
const rewindR = (a: number) => 0.2 + 0.15 * clamp(a / 4);

export function PrintArea() {
  const { kit } = useFilm();
  const m = kit.m;
  const feed = (t: number) => t * PRINT_SPEED;
  const travel = feed;
  // material per segment: clear film until the first nip, then the print builds up one colour at a time
  const mats = useMemo(() => {
    const list: THREE.Material[] = [m.clearFilm, m.clearFilm, m.clearFilm];
    UNITS.forEach((_, k) => {
      const printed = m.web[k];
      list.push(printed, printed, printed, printed);
      if (k < 3) list.push(printed);
    });
    list.push(m.web[3], m.web[3]);
    return list;
  }, [m]);
  const pts = (t: number) => pressPath(rewindR(act("print", t)));
  const route = useMemo(() => new Path([[-4.6, 1.75], [1.2, 1.75], [2.4, 1.6]]), []);

  const walker = (t: number, b: Body) => {
    const a = act("print", t);
    walkRoute(b, route, t, t - a - 0.2, t - a + 4.2);
    const lx = b.pos.x + 0.8;
    lookAt(b, lx, 1.2, 0, 1);
  };
  const inspector = (t: number, b: Body) => {
    const a = act("print", t);
    b.pos.set(4.75, 0, 1.15); b.yaw = headingTo(4.75, 1.15, 5.1, 0.3);
    b.lean = 0.12;
    // studies the print on the web-viewing screen, points at a detail, then checks the running web itself
    const point = track([[0, 0], [2.2, 0], [2.5, 1], [3.0, 1], [3.3, 0]], a)[0];
    reach(b, R, 5.0, 1.62, 0.78, point);
    reach(b, L, 4.55, 1.04, 0.95, 1);
    const atWeb = track([[0, 0], [3.0, 0], [3.3, 1]], a)[0];
    lookAt(b, 5.02 + 0.2 * atWeb, 1.65 - 0.5 * atWeb, 0.82 - 0.5 * atWeb, 1);
  };

  return (
    <group>
      <RB s={[13.2, 0.1, 2.2]} p={[0, 0.05, 0]} m={m.machineDark} rad={0.02} />
      {/* unwind stand with the clear film roll */}
      {[-0.68, 0.68].map(z => <RB key={z} s={[0.5, 1.2, 0.12]} p={[-5.8, 0.6, z]} m={m.machine} />)}
      <Roll x={-5.8} y={1.0} r={0.46} len={1.12} side={m.rollClearSide} end={m.rollFoilEnd} travel={travel} />
      <Roll x={-5.0} y={1.55} r={0.06} len={1.15} side={m.chrome} travel={travel} core={false} />
      {UNITS.map((x, k) => (
        <group key={x}>
          {/* side frames: low on the operator side so the cylinder stays in view */}
          <RB s={[1.7, 0.85, 0.14]} p={[x + 0.2, 0.48, 0.66]} m={m.machine} rad={0.03} />
          <RB s={[1.7, 2.2, 0.14]} p={[x + 0.2, 1.15, -0.66]} m={m.machine} rad={0.03} />
          {/* ink tray, gravure cylinder in ink, doctor blade, impression roller */}
          <RB s={[0.5, 0.2, 1.16]} p={[x, 0.68, 0]} m={m.machineDark} rad={0.02} />
          <mesh geometry={kit.geo.plane} rotation-x={-PI / 2} position={[x, 0.781, 0]} scale={[0.44, 1.1, 1]} material={m.ink[k]} />
          <Roll x={x} y={0.86} r={0.15} len={1.12} side={m.ink[k]} end={m.chrome} travel={travel} dir={-1} core={false} />
          <B s={[0.012, 0.16, 1.12]} p={[x + 0.17, 0.92, 0]} r={[0, 0, 0.7]} m={m.steelBright} cast={false} />
          <Roll x={x} y={1.12} r={0.09} len={1.14} side={m.rubber} travel={travel} core={false} />
          <Cyl p={[x, 1.12, 0]} r={0.025} len={1.4} m={m.steelBright} />
          {/* dryer hood with exhaust duct to the roof */}
          <RB s={[1.4, 0.75, 1.5]} p={[x + 0.5, HOOD + 0.25, 0]} m={m.machine} rad={0.04} />
          <B s={[1.2, 0.04, 0.01]} p={[x + 0.5, HOOD + 0.5, 0.751]} m={m.machineDark} cast={false} />
          {[-0.6, 0.6].map(z => <B key={z} s={[0.08, 0.1, 0.08]} p={[x - 0.1, HOOD - 0.15, z]} m={m.machineDark} />)}
          <Duct a={[x + 0.5, HOOD + 0.6, -0.3]} b={[x + 0.5, 8.8, -0.3]} r={0.17} />
          <Roll x={x + 1.25} y={LOW - 0.06} r={0.055} len={1.15} side={m.chrome} travel={travel} core={false} />
          <Motor p={[x + 0.2, 1.0, -0.98]} />
          <Drum p={[x + 0.7, 0, -1.6]} color={k % 2 ? m.accent : m.red} />
        </group>
      ))}
      <PathWeb pts={pts} w={1.0} mats={mats} feed={feed} />
      {/* rewind: the printed roll grows */}
      {[-0.68, 0.68].map(z => <RB key={z} s={[0.5, 1.0, 0.12]} p={[5.8, 0.5, z]} m={m.machine} />)}
      <Roll x={5.25} y={1.45} r={0.055} len={1.15} side={m.chrome} travel={travel} core={false} />
      <Roll x={5.8} y={0.85} r={t => rewindR(act("print", t))} len={1.0} side={m.rollSide} end={m.rollEnd} travel={travel} />
      {/* web-viewing screen on a swing arm */}
      <Cyl p={[4.95, 1.3, 0.62]} r={0.025} len={1.2} m={m.machineDark} axis="y" low />
      <group position={[5.0, 1.68, 0.72]} rotation-y={-0.5}>
        <RB s={[0.5, 0.32, 0.05]} p={[0, 0, 0]} m={m.plastic} rad={0.01} />
        <mesh geometry={kit.geo.plane} position={[0, 0, 0.026]} scale={[0.46, 0.28, 1]} material={m.hmiPress} />
      </group>
      <Console p={[-5.0, 0, 1.35]} screen={m.hmiPress} />
      <StackLight p={[-3.1, HOOD + 0.62, 0.5]} />
      <Worker look={{ skin: 3, shirt: 1, wear: "vest", hat: "white", seed: 3.3 }} script={walker} />
      <Worker look={{ skin: 4, shirt: 0, pants: 2, wear: "vest", hat: "yellow", seed: 6.2 }} script={inspector} />
      <Extinguisher p={[0, 0.4, -7.4]} />
      <Racking x={5} bays={2} />
    </group>
  );
}

/* ================================================================ lamination */

const LAM_SPEED = 1.1;
const lamR = (a: number) => 0.2 + 0.14 * clamp(a / 3.5);

export function LaminateArea() {
  const { kit } = useFilm();
  const m = kit.m;
  const feed = (t: number) => t * LAM_SPEED;
  const printed: V2[] = [[-4.2, 2.26], [-2.5, 2.3], [-0.15, 1.33]];
  const foil: V2[] = [[-4.2, 0.98], [-2.85, 1.3], [-2.4, 1.42], [-0.15, 1.2]];
  const out = (t: number): V2[] => [[0.15, 1.2], [1.65, 1.2], [3.2, 0.82 + lamR(act("laminate", t))]];
  const route = useMemo(() => new Path([[4.5, -2.5], [-3.5, -2.5]]), []);

  const operator = (t: number, b: Body) => {
    const a = act("laminate", t);
    b.pos.set(1.05, 0, 1.2); b.yaw = headingTo(1.05, 1.2, 0.6, 0.1);
    reach(b, R, 0.72, 1.06, 0.78, 1);
    // runs a gloved hand along the edge of the finished laminate, then steps back to watch the nip
    const feel = track([[0, 0], [1.7, 0], [2.0, 1], [2.6, 1], [2.85, 0]], a)[0];
    reach(b, L, 1.25 + 0.2 * Math.sin(a * 3), 1.22, 0.5, feel);
    b.lean = 0.1 + 0.15 * feel;
    lookAt(b, 0.4 + 0.8 * feel, 1.2, 0.2, 1);
  };
  const passer = (t: number, b: Body) => {
    const a = act("laminate", t);
    walkRoute(b, route, t, t - a, t - a + 6.4);
    lookAt(b, 0, 1.4, 0, 0.3);
  };

  return (
    <group>
      <RB s={[9.2, 0.1, 2.2]} p={[-0.4, 0.05, 0]} m={m.machineDark} rad={0.02} />
      {/* two unwinds on one stand: printed film above, barrier foil below */}
      {[-0.7, 0.7].map(z => <RB key={z} s={[0.55, 2.4, 0.14]} p={[-4.2, 1.2, z]} m={m.machine} rad={0.03} />)}
      <Roll x={-4.2} y={1.9} r={0.36} len={1.02} side={m.rollSide} end={m.rollEnd} travel={feed} />
      <Roll x={-4.2} y={0.62} r={0.36} len={1.02} side={m.rollFoilSide} end={m.rollFoilEnd} travel={feed} />
      {/* adhesive coater */}
      <RB s={[1.1, 1.15, 1.5]} p={[-2.55, 0.68, 0]} m={m.machine} rad={0.04} />
      <B s={[0.9, 0.01, 0.006]} p={[-2.55, 0.9, 0.753]} m={m.machineDark} cast={false} />
      <Roll x={-2.85} y={1.3} r={0.075} len={1.15} side={m.chrome} travel={feed} core={false} />
      <Roll x={-2.4} y={1.36} r={0.06} len={1.15} side={m.rubber} travel={feed} core={false} />
      <mesh geometry={kit.geo.plane} rotation-x={-PI / 2} position={[-2.62, 1.262, 0]} scale={[0.22, 1.05, 1]} material={m.ink[0]} />
      <Roll x={-2.5} y={2.24} r={0.06} len={1.15} side={m.chrome} travel={feed} core={false} />
      {/* laminating nip: heated chrome roll below, rubber roll above, housing on top */}
      {[-0.7, 0.7].map(z => <RB key={z} s={[1.0, 1.7, 0.14]} p={[0, 0.85, z]} m={m.machine} rad={0.03} />)}
      <Roll x={0} y={1.04} r={0.16} len={1.15} side={m.chrome} travel={feed} dir={-1} core={false} />
      <Roll x={0} y={1.33} r={0.13} len={1.15} side={m.rubber} travel={feed} core={false} />
      <RB s={[1.0, 0.36, 1.54]} p={[0, 1.88, 0]} m={m.machine} rad={0.04} />
      <B s={[0.8, 0.05, 0.01]} p={[0, 1.88, 0.775]} m={m.accent} cast={false} />
      <Motor p={[0, 1.04, -1.0]} />
      <PathWeb pts={printed} w={1.0} mats={m.web[3]} feed={feed} />
      <PathWeb pts={foil} w={1.0} mats={m.foil} feed={feed} rows={1} />
      <PathWeb pts={out} w={1.0} mats={m.laminate} feed={feed} />
      <Roll x={1.65} y={1.15} r={0.05} len={1.15} side={m.chrome} travel={feed} core={false} />
      {/* rewind */}
      {[-0.68, 0.68].map(z => <RB key={z} s={[0.5, 0.95, 0.12]} p={[3.2, 0.48, z]} m={m.machine} />)}
      <Roll x={3.2} y={0.82} r={t => lamR(act("laminate", t))} len={1.0} side={m.rollSide} end={m.rollEnd} travel={feed} />
      <RB s={[3.4, 0.05, 0.05]} p={[1.5, 1.05, 0.8]} m={m.safety} rad={0.02} />
      <Console p={[-1.4, 0, 1.4]} screen={m.hmiLine} />
      <StackLight p={[0, 2.06, 0.55]} />
      <Cabinet p={[-4.6, 0, -1.7]} />
      <Worker look={{ skin: 1, shirt: 4, wear: "vest", hat: "white", gloves: true, seed: 5.5 }} script={operator} />
      <Worker look={{ skin: 2, shirt: 1, pants: 1, wear: "lime", hat: "white", seed: 7.9 }} script={passer} />
      <Racking x={-1} bays={3} />
      <Drum p={[3.4, 0, -2.0]} color={m.accent} />
      <Drum p={[4.0, 0, -2.2]} color={m.accent} />
    </group>
  );
}

