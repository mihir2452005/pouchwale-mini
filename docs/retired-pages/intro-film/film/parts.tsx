"use client";
/* eslint-disable react-hooks/immutability -- three.js objects are mutated inside useFrame on purpose: that is how react-three-fiber animates without re-rendering React every frame. */

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useArea, useFilm } from "./context";
import { POUCH } from "./kit";
import { stationOn } from "./shots";

export type V3 = [number, number, number];
export type V2 = readonly [number, number];
export type Fn<T> = T | ((t: number) => T);
export const val = <T,>(v: Fn<T>, t: number): T => (typeof v === "function" ? (v as (t: number) => T)(t) : v);
export const PI = Math.PI;

/** per-frame work that only runs while this factory area is on screen */
export function useTick(fn: (t: number) => void, always = false) {
  const { clock } = useFilm();
  const area = useArea();
  useFrame(() => {
    const t = clock.current;
    if (!always && !stationOn(area, t)) return;
    fn(t);
  });
}

type Mat = THREE.Material | THREE.Material[];

/** rounded box: every housing, cabinet and guard edge catches a highlight, like real fabricated steel */
export function RB({ s, p, r, m, rad = 0.025, cast = true, receive = true }: { s: V3; p: V3; r?: V3; m: Mat; rad?: number; cast?: boolean; receive?: boolean }) {
  const { kit } = useFilm();
  return <mesh geometry={kit.rbox(s[0], s[1], s[2], rad)} position={p} rotation={r} material={m} castShadow={cast} receiveShadow={receive} />;
}
/** sharp box */
export function B({ s, p, r, m, cast = true }: { s: V3; p: V3; r?: V3; m: Mat; cast?: boolean }) {
  const { kit } = useFilm();
  return <mesh geometry={kit.geo.box} scale={s} position={p} rotation={r} material={m} castShadow={cast} receiveShadow />;
}
/** cylinder along an axis */
export function Cyl({ p, r, len, m, axis = "z", low = false, cast = true }: { p: V3; r: number; len: number; m: Mat; axis?: "x" | "y" | "z"; low?: boolean; cast?: boolean }) {
  const { kit } = useFilm();
  const rot: V3 = axis === "z" ? [PI / 2, 0, 0] : axis === "x" ? [0, 0, PI / 2] : [0, 0, 0];
  return <mesh geometry={low ? kit.geo.cylLow : kit.geo.cyl} position={p} rotation={rot} scale={[r, len, r]} material={m} castShadow={cast} receiveShadow />;
}

/**
 * A roller or a roll of film, axis along z, turning with the web.
 * `travel(t)` is the length of web that has passed (metres); the roll turns travel / radius.
 */
export function Roll({ x, y, r, len = 1.1, z = 0, side, end, travel, dir = 1, core = true }: {
  x: number; y: Fn<number>; r: Fn<number>; len?: number; z?: number; side: THREE.Material; end?: THREE.Material;
  travel: (t: number) => number; dir?: number; core?: boolean;
}) {
  const { kit } = useFilm();
  const outer = useRef<THREE.Group>(null), inner = useRef<THREE.Group>(null);
  const mats = useMemo(() => [side, end ?? side, end ?? side], [side, end]);
  useTick(t => {
    const rr = val(r, t);
    outer.current!.position.set(x, val(y, t), z);
    inner.current!.scale.set(rr, 1, rr);
    inner.current!.rotation.y = (-dir * travel(t)) / Math.max(rr, 0.02);
  });
  return (
    <group ref={outer} position={[x, val(y, 0), z]}>
      <group rotation-x={PI / 2}>
        <group ref={inner}>
          <mesh geometry={kit.geo.cyl} scale={[1, len, 1]} material={mats} castShadow receiveShadow />
        </group>
        {core && (
          <>
            <mesh geometry={kit.geo.cylLow} scale={[0.048, len + 0.012, 0.048]} material={kit.m.core} />
            <mesh geometry={kit.geo.cylLow} scale={[0.03, len + 0.5, 0.03]} material={kit.m.steelBright} castShadow />
          </>
        )}
      </group>
    </group>
  );
}

/** metres of web per texture repeat along the run, and per printed pouch across it */
export const WEB_TILE = 0.883;
export const WEB_ROW = 0.331;

/**
 * A running web of film through a series of points (x, y), width along z.
 * Each segment's texture coordinates are rewritten every frame from the distance travelled,
 * so the print moves at exactly the web speed through every bend, with no stretching.
 */
export function PathWeb({ pts, w, mats, feed, z = 0, rows }: {
  pts: Fn<readonly V2[]>; w: number; mats: THREE.Material | THREE.Material[]; feed: (t: number) => number; z?: number; rows?: number;
}) {
  const first = val(pts, 0);
  const n = first.length - 1;
  const segs = useRef<(THREE.Group | null)[]>([]);
  const geos = useMemo(() => Array.from({ length: n }, () => new THREE.PlaneGeometry(1, 1)), [n]);
  const across = rows ?? w / WEB_ROW;
  useTick(t => {
    const P = val(pts, t), f = feed(t);
    let s = 0;
    for (let k = 0; k < n; k++) {
      const a = P[k], b = P[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
      const g = segs.current[k];
      if (g) {
        g.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z);
        g.rotation.z = Math.atan2(dy, dx);
        g.scale.x = Math.max(L, 1e-4);
        const uv = geos[k].attributes.uv as THREE.BufferAttribute;
        const u0 = (s - f) / WEB_TILE, u1 = (s + L - f) / WEB_TILE;
        uv.setXY(0, u0, across); uv.setXY(1, u1, across); uv.setXY(2, u0, 0); uv.setXY(3, u1, 0);
        uv.needsUpdate = true;
      }
      s += L;
    }
  });
  return (
    <>
      {geos.map((g, k) => (
        <group key={k} ref={el => { segs.current[k] = el; }}>
          <mesh geometry={g} rotation-x={-PI / 2} scale={[1, w, 1]} material={Array.isArray(mats) ? mats[Math.min(k, mats.length - 1)] : mats} castShadow receiveShadow />
        </group>
      ))}
    </>
  );
}

/** finished pouch as it leaves the machine: flat, printed, sealed, zipper at the top (+z = top of artwork) */
export function FlatPouch({ p, r }: { p?: V3; r?: V3 }) {
  const { kit } = useFilm();
  return <mesh geometry={kit.geo.box} scale={[POUCH.w, 0.003, POUCH.h]} position={p} rotation={r} material={kit.m.flat} castShadow receiveShadow />;
}
/** opened stand-up pouch, standing on its gusset; origin at the base */
export function StandPouch({ p, r }: { p?: V3; r?: V3 }) {
  const { kit } = useFilm();
  return (
    <group position={p} rotation={r}>
      <mesh geometry={kit.geo.pouch} position={[0, POUCH.h / 2, 0]} scale={POUCH.scale} material={kit.m.pouch} castShadow receiveShadow />
    </group>
  );
}

/** stack light: the red/amber/green tower every production machine carries */
export function StackLight({ p, amber = false }: { p: V3; amber?: boolean }) {
  const { kit } = useFilm();
  return (
    <group position={p}>
      <Cyl p={[0, 0.12, 0]} r={0.012} len={0.24} m={kit.m.steelBright} axis="y" low cast={false} />
      <Cyl p={[0, 0.27, 0]} r={0.032} len={0.06} m={kit.m.lampGreen} axis="y" low cast={false} />
      <Cyl p={[0, 0.335, 0]} r={0.032} len={0.06} m={amber ? kit.m.lampAmber : kit.m.plastic} axis="y" low cast={false} />
      <Cyl p={[0, 0.4, 0]} r={0.032} len={0.06} m={kit.m.plastic} axis="y" low cast={false} />
      <Cyl p={[0, 0.44, 0]} r={0.03} len={0.02} m={kit.m.plastic} axis="y" low cast={false} />
    </group>
  );
}

/** operator console on a pedestal: angled touch panel, push buttons, emergency stop */
export function Console({ p, ry = 0, screen }: { p: V3; ry?: number; screen: THREE.Material }) {
  const { kit } = useFilm();
  return (
    <group position={p} rotation-y={ry}>
      <RB s={[0.12, 1.0, 0.12]} p={[0, 0.5, -0.05]} m={kit.m.machineDark} rad={0.01} />
      <RB s={[0.7, 0.04, 0.4]} p={[0, 0.02, -0.05]} m={kit.m.machineDark} rad={0.01} />
      <group position={[0, 1.12, 0]} rotation-x={-0.55}>
        <RB s={[0.62, 0.44, 0.09]} p={[0, 0, 0]} m={kit.m.machine} rad={0.02} />
        <mesh geometry={kit.geo.plane} position={[0, 0.03, 0.047]} scale={[0.5, 0.31, 1]} material={screen} />
        {[-0.2, -0.13, -0.06].map((x, j) => (
          <Cyl key={x} p={[x, -0.175, 0.05]} r={0.016} len={0.02} m={j === 0 ? kit.m.lampGreen : kit.m.plastic} low cast={false} />
        ))}
        <Cyl p={[0.2, -0.17, 0.055]} r={0.028} len={0.03} m={kit.m.red} low cast={false} />
        <Cyl p={[0.2, -0.17, 0.043]} r={0.036} len={0.012} m={kit.m.safety} low cast={false} />
      </group>
    </group>
  );
}

/** electrical cabinet with a door seam, handle and a vent */
export function Cabinet({ p, s = [0.8, 1.9, 0.45], ry = 0 }: { p: V3; s?: V3; ry?: number }) {
  const { kit } = useFilm();
  return (
    <group position={p} rotation-y={ry}>
      <RB s={s} p={[0, s[1] / 2 + 0.08, 0]} m={kit.m.machine} rad={0.015} />
      <B s={[s[0] + 0.02, 0.08, s[2] - 0.04]} p={[0, 0.04, 0]} m={kit.m.machineDark} />
      <B s={[0.006, s[1] - 0.08, 0.004]} p={[0, s[1] / 2 + 0.08, s[2] / 2 + 0.001]} m={kit.m.machineDark} cast={false} />
      <B s={[0.025, 0.16, 0.03]} p={[-0.06, s[1] / 2 + 0.1, s[2] / 2 + 0.015]} m={kit.m.plastic} cast={false} />
      <B s={[0.22, 0.14, 0.006]} p={[s[0] / 4, 0.4, s[2] / 2 + 0.003]} m={kit.m.machineDark} cast={false} />
    </group>
  );
}

/** guard rail in safety yellow */
export function Rail({ from, to, h = 1.05, z }: { from: number; to: number; h?: number; z: number }) {
  const { kit } = useFilm();
  const posts = useMemo(() => {
    const n = Math.max(2, Math.round((to - from) / 1.4) + 1);
    return Array.from({ length: n }, (_, k) => from + ((to - from) * k) / (n - 1));
  }, [from, to]);
  return (
    <group>
      {posts.map(x => <Cyl key={x} p={[x, h / 2, z]} r={0.024} len={h} m={kit.m.safety} axis="y" low />)}
      <Cyl p={[(from + to) / 2, h, z]} r={0.024} len={to - from} m={kit.m.safety} axis="x" low />
      <Cyl p={[(from + to) / 2, h * 0.5, z]} r={0.02} len={to - from} m={kit.m.safety} axis="x" low />
    </group>
  );
}

/** geared motor: finned body, terminal box, shaft coupling (axis along z) */
export function Motor({ p, s = 1 }: { p: V3; s?: number }) {
  const { kit } = useFilm();
  return (
    <group position={p} scale={s}>
      <Cyl p={[0, 0, 0]} r={0.11} len={0.32} m={kit.m.motor} />
      {Array.from({ length: 8 }, (_, k) => (
        <B key={k} s={[0.012, 0.25, 0.3]} p={[Math.cos((k / 8) * PI * 2) * 0.115, Math.sin((k / 8) * PI * 2) * 0.115, 0]} r={[0, 0, (k / 8) * PI * 2]} m={kit.m.motor} cast={false} />
      ))}
      <RB s={[0.1, 0.07, 0.12]} p={[0, 0.14, 0.02]} m={kit.m.motor} rad={0.01} />
      <Cyl p={[0, 0, -0.2]} r={0.05} len={0.08} m={kit.m.steelBright} />
    </group>
  );
}

/** a short length of round duct between two points (x, y, z) */
export function Duct({ a, b, r = 0.16 }: { a: V3; b: V3; r?: number }) {
  const { kit } = useFilm();
  const { pos, quat, len } = useMemo(() => {
    const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), d = Bv.clone().sub(A);
    return {
      pos: A.clone().add(Bv).multiplyScalar(0.5).toArray() as V3,
      quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()),
      len: d.length(),
    };
  }, [a, b]);
  return <mesh geometry={kit.geo.cyl} position={pos} quaternion={quat} scale={[r, len, r]} material={kit.m.duct} castShadow receiveShadow />;
}
