"use client";
/* eslint-disable react-hooks/immutability -- three.js objects are mutated inside useFrame on purpose: that is how react-three-fiber animates without re-rendering React every frame. */

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import { SPACING } from "../timeline";
import { AreaCtx, useFilm } from "./context";
import { B, Cyl, PI, Roll } from "./parts";
import { stationOn } from "./shots";

/** the loading door, in metres from the dispatch area's origin */
export const DOOR_X = 18;
const START = -20, END = 9 * SPACING + DOOR_X, LEN = END - START, MID = (START + END) / 2;
const BACK = -8, FRONT = 16, ROOF = 10;

/** one factory area: positioned on the floor, hidden (and skipping its per-frame work) while off screen */
export function Area({ i, children }: { i: number; children: ReactNode }) {
  const { clock } = useFilm();
  const g = useRef<THREE.Group>(null);
  useFrame(() => { g.current!.visible = stationOn(i, clock.current); });
  return (
    <AreaCtx.Provider value={i}>
      <group ref={g} position={[i * SPACING, 0, 0]}>{children}</group>
    </AreaCtx.Provider>
  );
}

/** many copies of one mesh, set up once */
function Instances({ geometry, material, items, cast = false }: { geometry: THREE.BufferGeometry; material: THREE.Material; items: { p: [number, number, number]; s: [number, number, number]; r?: [number, number, number] }[]; cast?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    items.forEach((it, k) => {
      o.position.set(...it.p); o.scale.set(...it.s); o.rotation.set(...(it.r ?? [0, 0, 0]));
      o.updateMatrix();
      ref.current!.setMatrixAt(k, o.matrix);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    ref.current!.computeBoundingSphere();
  }, [items]);
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} castShadow={cast} receiveShadow />;
}

export function Factory() {
  const { kit } = useFilm();
  const m = kit.m;
  const bays = useMemo(() => Array.from({ length: Math.floor(LEN / 8) + 1 }, (_, k) => START + k * 8), []);
  const lamps = useMemo(() => bays.flatMap(x => [-3.5, 3.5].map(z => ({ p: [x + 4, 8.3, z] as [number, number, number], s: [0.26, 0.05, 0.26] as [number, number, number] }))), [bays]);
  const lampBodies = useMemo(() => lamps.map(l => ({ p: [l.p[0], 8.45, l.p[2]] as [number, number, number], s: [0.3, 0.28, 0.3] as [number, number, number] })), [lamps]);
  const cols = useMemo(() => bays.map(x => ({ p: [x, ROOF / 2, BACK + 0.35] as [number, number, number], s: [0.36, ROOF, 0.36] as [number, number, number] })), [bays]);
  const trusses = useMemo(() => bays.map(x => ({ p: [x, ROOF - 0.5, (BACK + FRONT) / 2] as [number, number, number], s: [0.22, 0.5, FRONT - BACK] as [number, number, number] })), [bays]);
  const mullions = useMemo(() => Array.from({ length: Math.floor(LEN / 2) }, (_, k) => ({ p: [START + k * 2, 7.6, BACK + 0.2] as [number, number, number], s: [0.1, 2.0, 0.1] as [number, number, number] })), []);
  const purlins = useMemo(() => [-5, -1, 3, 7, 11].map(z => ({ p: [MID, ROOF - 0.28, z] as [number, number, number], s: [LEN, 0.12, 0.1] as [number, number, number] })), []);
  const shafts = useMemo(() => bays.filter((_, k) => k % 2 === 0).map(x => ({ p: [x + 2, 4.2, -3.2] as [number, number, number], s: [3.2, 11, 1] as [number, number, number], r: [-0.62, 0.18, 0] as [number, number, number] })), [bays]);

  return (
    <group>
      {/* epoxy floor and aisle markings */}
      <mesh rotation-x={-PI / 2} position={[MID, 0, (BACK + FRONT) / 2]} material={m.floor} receiveShadow>
        <planeGeometry args={[LEN, FRONT - BACK, 1, 1]} />
      </mesh>
      {[2.3, 4.5].map(z => <mesh key={z} rotation-x={-PI / 2} position={[MID, 0.003, z]} material={m.lineYellow} receiveShadow><planeGeometry args={[LEN, 0.1]} /></mesh>)}
      {[-2.6].map(z => <mesh key={z} rotation-x={-PI / 2} position={[MID, 0.003, z]} material={m.lineWhite} receiveShadow><planeGeometry args={[LEN, 0.08]} /></mesh>)}

      {/* back wall: painted dado, ribbed panels, clerestory windows */}
      <B s={[LEN, 2.4, 0.2]} p={[MID, 1.2, BACK]} m={m.dado} cast={false} />
      <mesh position={[MID, 4.2, BACK + 0.1]} material={m.wall} receiveShadow>
        <planeGeometry args={[LEN, 3.6]} />
      </mesh>
      <mesh position={[MID, 7.6, BACK + 0.05]} material={m.window}><planeGeometry args={[LEN, 2.0]} /></mesh>
      <mesh position={[MID, 9.3, BACK + 0.1]} material={m.wall}><planeGeometry args={[LEN, 1.4]} /></mesh>
      <Instances geometry={kit.geo.box} material={m.steel} items={mullions} />
      <B s={[LEN, 0.14, 0.3]} p={[MID, 6.55, BACK + 0.15]} m={m.steel} cast={false} />
      {/* front wall, rarely seen, so the building is closed in every direction */}
      <B s={[LEN, ROOF, 0.2]} p={[MID, ROOF / 2, FRONT]} m={m.wall} cast={false} />
      <B s={[0.2, ROOF, FRONT - BACK]} p={[START, ROOF / 2, (BACK + FRONT) / 2]} m={m.wall} cast={false} />

      {/* roof, trusses, skylights */}
      <mesh rotation-x={PI / 2} position={[MID, ROOF, (BACK + FRONT) / 2]} material={m.roof}><planeGeometry args={[LEN, FRONT - BACK]} /></mesh>
      {[-1, 7].map(z => <mesh key={z} rotation-x={PI / 2} position={[MID, ROOF - 0.02, z]} material={m.skylight}><planeGeometry args={[LEN, 1.2]} /></mesh>)}
      <Instances geometry={kit.geo.box} material={m.steel} items={cols} cast />
      <Instances geometry={kit.geo.box} material={m.steel} items={trusses} />
      <Instances geometry={kit.geo.box} material={m.steel} items={purlins} />
      {/* high-bay lights */}
      <Instances geometry={kit.geo.cylLow} material={m.machineDark} items={lampBodies} />
      <Instances geometry={kit.geo.cylLow} material={m.lamp} items={lamps} />
      {/* cable tray and a sprinkler main along the back wall */}
      <B s={[LEN, 0.08, 0.5]} p={[MID, 5.2, BACK + 0.5]} m={m.steelBright} cast={false} />
      <Cyl p={[MID, 9.0, 0]} r={0.06} len={LEN} m={m.red} axis="x" low cast={false} />
      {/* daylight falling from the high windows through the haze */}
      <Instances geometry={kit.geo.plane} material={m.shaft} items={shafts} />

      <ExitDoor />
    </group>
  );
}

/** the loading door at the end of the hall, open onto a sunlit yard */
function ExitDoor() {
  const { kit } = useFilm();
  const m = kit.m;
  const x = END;
  return (
    <group>
      <B s={[0.3, ROOF, 0 - BACK - 2.6]} p={[x, ROOF / 2, (BACK - 2.6) / 2]} m={m.wall} cast={false} />
      <B s={[0.3, ROOF, FRONT - 2.6]} p={[x, ROOF / 2, (FRONT + 2.6) / 2]} m={m.wall} cast={false} />
      <B s={[0.3, ROOF - 4.6, 5.2]} p={[x, (ROOF + 4.6) / 2, 0]} m={m.wall} cast={false} />
      {/* rolled-up shutter, guide rails, yellow-and-black frame */}
      <Cyl p={[x - 0.35, 4.95, 0]} r={0.32} len={5.6} m={m.steel} />
      {[-2.65, 2.65].map(z => <B key={z} s={[0.22, 4.6, 0.16]} p={[x - 0.2, 2.3, z]} m={m.safety} />)}
      <B s={[0.24, 0.18, 5.4]} p={[x - 0.2, 4.6, 0]} m={m.safety} />
      {/* outside: bright yard and sky, overexposed the way a camera sees daylight from inside */}
      <mesh rotation-x={-PI / 2} position={[x + 20, 0.004, 0]} material={m.daylight}><planeGeometry args={[40, 40]} /></mesh>
      <mesh position={[x + 32, 8, 0]} rotation-y={-PI / 2} material={m.yard}><planeGeometry args={[60, 24]} /></mesh>
      <mesh position={[x + 14, 8, -12]} material={m.yard}><planeGeometry args={[40, 24]} /></mesh>
      <mesh position={[x + 14, 8, 12]} rotation-y={PI} material={m.yard}><planeGeometry args={[40, 24]} /></mesh>
    </group>
  );
}

/* ---------------------------------------------------------------- props that make a hall look used */

/** pallet racking: blue uprights, orange beams, stock on the shelves */
export function Racking({ x, z = -6.7, bays = 2, load = "rolls" }: { x: number; z?: number; bays?: number; load?: "rolls" | "cartons" }) {
  const { kit } = useFilm();
  const m = kit.m;
  const W = 2.7, levels = [0.15, 1.6, 3.05];
  return (
    <group position={[x, 0, z]}>
      {Array.from({ length: bays + 1 }, (_, k) => (
        <group key={k}>
          {[-0.5, 0.5].map(dz => <B key={dz} s={[0.08, 4.4, 0.08]} p={[-((bays * W) / 2) + k * W, 2.2, dz]} m={m.accent} />)}
        </group>
      ))}
      {levels.slice(1).map(y => [-0.5, 0.5].map(dz => <B key={`${y}${dz}`} s={[bays * W, 0.12, 0.06]} p={[0, y, dz]} m={kit.m.safety} />))}
      {Array.from({ length: bays }, (_, k) => levels.map((y, j) => {
        const cx = -((bays * W) / 2) + W / 2 + k * W;
        return load === "rolls" ? (
          <group key={`${k}${j}`}>
            {[-0.65, 0.65].map(dx => (
              <Roll key={dx} x={cx + dx} y={y + 0.42} r={0.36} len={0.9} z={0} side={(k + j) % 2 ? kit.m.rollFoilSide : kit.m.rollSide} end={(k + j) % 2 ? kit.m.rollFoilEnd : kit.m.rollEnd} travel={() => 0} />
            ))}
          </group>
        ) : (
          <group key={`${k}${j}`}>
            <B s={[1.2, 0.14, 1.0]} p={[cx, y + 0.08, 0]} m={m.wood} cast={false} />
            {(k + j) % 3 !== 2 && <B s={[1.2, 1.05, 1.0]} p={[cx, y + 0.7, 0]} m={kit.m.carton} cast={false} />}
          </group>
        );
      }))}
    </group>
  );
}

export function Extinguisher({ p }: { p: [number, number, number] }) {
  const { kit } = useFilm();
  return (
    <group position={p}>
      <Cyl p={[0, 0.3, 0]} r={0.08} len={0.55} m={kit.m.red} axis="y" />
      <Cyl p={[0, 0.62, 0]} r={0.025} len={0.1} m={kit.m.plastic} axis="y" low />
      <B s={[0.24, 0.05, 0.12]} p={[0, 0.06, -0.04]} m={kit.m.machineDark} cast={false} />
    </group>
  );
}

export function Drum({ p, color }: { p: [number, number, number]; color: THREE.Material }) {
  return <Cyl p={[p[0], 0.45, p[2]]} r={0.29} len={0.9} m={color} axis="y" />;
}

/* ---------------------------------------------------------------- environment and light */

/** a factory-shaped reflection environment: rows of ceiling lights and a band of windows */
export function Env() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const room = new THREE.Scene();
    const box = new THREE.Mesh(new THREE.BoxGeometry(60, 12, 30), new THREE.MeshBasicMaterial({ color: "#3b3e42", side: THREE.BackSide }));
    box.position.y = 6;
    room.add(box);
    const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 6.8, 6.3) });
    for (let z = -10; z <= 10; z += 5) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(52, 0.1, 0.7), strip);
      s.position.set(0, 11.8, z);
      room.add(s);
    }
    const win = new THREE.Mesh(new THREE.PlaneGeometry(56, 2.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 3.7, 4.0) }));
    win.position.set(0, 8, -14.9);
    room.add(win);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), new THREE.MeshBasicMaterial({ color: "#2c2e30" }));
    floor.rotation.x = -PI / 2; floor.position.y = 0.02;
    room.add(floor);
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromScene(room, 0.03).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.75;
    scene.background = new THREE.Color("#3a3e43");
    scene.fog = new THREE.Fog("#4a4f55", 14, 78);
    return () => {
      env.dispose(); pm.dispose();
      room.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      scene.environment = null;
    };
  }, [gl, scene]);
  return null;
}

/** lights that belong to particular areas live here, so hiding an area never changes the light count (no shader recompiles) */
export function AreaLights() {
  return <pointLight position={[END - 1.2, 3.6, 0]} color="#fff4e0" distance={26} decay={1.1} intensity={70} />;
}
