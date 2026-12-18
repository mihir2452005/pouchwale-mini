"use client";

/**
 * The intro's 3D scene: one flat printed film becomes a stand-up pouch.
 * The pouch is the same procedural shape the rest of the site uses (pouchGeometry), rebuilt here so every vertex can be
 * posed from the clock: laid flat, folded about the base, mouth open, zipped, filled out.
 * Nothing is downloaded: geometry is built in code and the artwork is drawn on canvas.
 */

import { Canvas, useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import * as THREE from "three";
import Studio from "@/components/three/Studio";
import { FILM, POUCH_H, POUCH_W, ZIP_V, across, halfDepth } from "@/components/three/pouchGeometry";
import { sampleBack, sampleFront, sealBump } from "@/components/three/pouchTextures";
import { poseAt, type Pose } from "./born";

const NU = 40, NV = 96, NG = 8;
const YB = -POUCH_H / 2;                       // the base: the line the film folds about
const ZIP_Y = (ZIP_V - 0.5) * POUCH_H;
const TEETH = 27;
export const CAM_FAR = 16;
const CAM_NEAR = 1.0;
export const VIEW_H = 2 * Math.tan((22 * Math.PI) / 360) * CAM_FAR; // world units the camera sees top to bottom at the pouch

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** how far the mouth can gape at (u, v): widest in the middle, shut at the side seals, only above the shoulders */
const gape = (u: number, v: number) => 0.2 * Math.pow(Math.max(0, 1 - u * u), 0.8) * smooth(0.72, 0.97, v);
/** the slider closes the mouth behind it */
const openAt = (u: number, p: Pose) => p.mouth * smooth(-0.12, 0.12, u - (-1.2 + 2.4 * p.zip));

type Film = { geo: THREE.BufferGeometry; pose: (p: Pose) => void };

function buildFilm(): Film {
  const perPanel = (NU + 1) * (NV + 1), perGusset = (NU + 1) * (NG + 1), n = perPanel * 2 + perGusset;
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const U = new Float32Array(n), V = new Float32Array(n), full = new Float32Array(n), mouth = new Float32Array(n), tuck = new Float32Array(n);
  const idx: number[] = [];
  const geo = new THREE.BufferGeometry();

  let at = 0;
  const grid = (nv: number, flip: boolean, group: number, each: (i: number, s: number, t: number) => void) => {
    const first = at, start = idx.length;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= NU; i++) each(at++, i / NU, j / nv);
    for (let j = 0; j < nv; j++) for (let i = 0; i < NU; i++) {
      const a = first + j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
      if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
    geo.addGroup(start, idx.length - start, group);
  };
  const panel = (side: 1 | -1) => (i: number, s: number, t: number) => {
    const u = s * 2 - 1;
    U[i] = u; V[i] = t; full[i] = halfDepth(u, t, true); mouth[i] = gape(u, t);
    uv[i * 2] = side === 1 ? s : 1 - s; uv[i * 2 + 1] = t;
  };
  grid(NV, false, 0, panel(1));
  grid(NV, true, 1, panel(-1));
  grid(NG, false, 0, (i, s, t) => {
    const u = s * 2 - 1, k = t * 2 - 1;
    U[i] = u; V[i] = k; full[i] = halfDepth(u, 0, false); tuck[i] = 0.16 * (1 - k * k) * across(u, 0);
    uv[i * 2] = s; uv[i * 2 + 1] = 0.004;
  });

  geo.setIndex(idx);
  const position = new THREE.BufferAttribute(pos, 3);
  position.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", position);
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));

  const pose = (p: Pose) => {
    const theta = Math.PI * (1 - p.fold), c = Math.cos(theta), s = Math.sin(theta);
    for (let i = 0; i < n; i++) {
      const x = (U[i] * POUCH_W) / 2;
      const d = FILM + (full[i] - FILM) * p.inflate;
      if (i >= perPanel * 2) {                 // gusset: nothing until the pouch fills, then it tucks up into the base
        pos[i * 3] = x; pos[i * 3 + 1] = YB + tuck[i] * p.inflate; pos[i * 3 + 2] = V[i] * d;
        continue;
      }
      const y = (V[i] - 0.5) * POUCH_H, z = d + mouth[i] * openAt(U[i], p);
      if (i < perPanel) {                      // front panel stays put
        pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      } else {                                 // back panel swings up behind it, hinged on the base
        const dy = y - YB;
        pos[i * 3] = x; pos[i * 3 + 1] = YB + dy * c - z * s; pos[i * 3 + 2] = -dy * s - z * c;
      }
    }
    position.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  };
  return { geo, pose };
}

const tmp = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), c: new THREE.Color() };
const INK = new THREE.Color("#111111"), PINK = new THREE.Color("#FE4587");

/**
 * The film that becomes a pouch, posed every frame from `pose()`. Used by the intro (driven by its clock)
 * and by the 9-day promise on the home page (driven by the chosen working day).
 */
export function PouchFilm({ pose, maxFit = 1.5, children }: {
  pose: () => Pose; maxFit?: number;
  /** extra props that move with the film, in the pouch's own coordinates */
  children?: ReactNode;
}) {
  const film = useMemo(() => buildFilm(), []);
  const maps = useMemo(() => ({ front: sampleFront(), back: sampleBack(), bump: sealBump() }), []);
  const rig = useRef<THREE.Group>(null), lift = useRef<THREE.Group>(null);
  const teeth = useRef<THREE.InstancedMesh>(null), slider = useRef<THREE.Mesh>(null);
  const jaws = useRef<(THREE.Mesh | null)[]>([]);

  useEffect(() => () => { film.geo.dispose(); maps.front.dispose(); maps.back.dispose(); maps.bump.dispose(); }, [film, maps]);

  useFrame(({ size }) => {
    const p = pose();
    film.pose(p);
    // as large as the screen allows: three quarters of the height on a wide screen, the full width less a margin on a phone
    // (the flat sheet is twice as long and lies at an angle, so it starts smaller and grows as it becomes a pouch)
    const fit = Math.min(maxFit, (VIEW_H * size.width) / size.height / (POUCH_W * 1.35)) * (0.7 + 0.3 * p.fold);

    // the sheet lies back on an unseen table, then stands as it becomes a pouch
    if (rig.current && lift.current) {
      rig.current.rotation.set(-1.12 + 0.6 * p.fold + 0.52 * p.stand, (-0.5 + 0.28 * p.fold + 0.52 * p.stand) * (1 - p.push) + (p.spin ?? 0), 0.1 * (1 - p.fold));
      rig.current.position.y = -((1 - p.enter) * 3.4 + (p.drop ?? 0)) * fit;
      rig.current.scale.setScalar(fit);
      lift.current.position.y = (1 - p.fold) * POUCH_H / 2;   // keeps the flat sheet centred; the fold line slides down to the base
    }

    // zipper: teeth ride on the front film, turn pink and click as the slider passes
    const sliderU = -1.2 + 2.4 * p.zip;
    const tm = teeth.current;
    if (tm) {
      tm.visible = p.mouth > 0.02;
      for (let i = 0; i < TEETH; i++) {
        const u = -0.8 + (1.6 * i) / (TEETH - 1);
        const z = FILM + (halfDepth(u, ZIP_V, true) - FILM) * p.inflate + gape(u, ZIP_V) * openAt(u, p);
        const click = Math.exp(-Math.pow((u - sliderU) / 0.13, 2));
        tmp.p.set((u * POUCH_W) / 2, ZIP_Y, z + 0.014);
        tmp.s.set(1, (1 + 1.3 * click) * Math.min(1, p.mouth * 1.5), 1);
        tm.setMatrixAt(i, tmp.m.compose(tmp.p, tmp.q, tmp.s));
        tm.setColorAt(i, tmp.c.copy(INK).lerp(PINK, smooth(-0.06, 0.06, sliderU - u)));
      }
      tm.instanceMatrix.needsUpdate = true;
      if (tm.instanceColor) tm.instanceColor.needsUpdate = true;
    }
    if (slider.current) {
      const k = Math.min(1, p.zip * 9, (1 - p.zip) * 9);
      slider.current.visible = k > 0.01;
      slider.current.position.set((sliderU * POUCH_W) / 2, ZIP_Y, 0);
      slider.current.scale.setScalar(Math.max(0.001, k));
    }

    // heat-seal jaws: two bars per side slide in, clamp the seal, and leave
    const j = Math.max(0, p.jaws);
    jaws.current.forEach((m, i) => {
      if (!m) return;
      const side = i < 2 ? -1 : 1, face = i % 2 ? -1 : 1;
      m.visible = j > 0.01;
      m.position.set(side * (POUCH_W / 2 - 0.06 + (1 - j) * 1.5), 0, face * (0.07 + (1 - j) * 0.3));
    });
  });

  return (
    <group ref={rig}>
      <group ref={lift}>
        <mesh geometry={film.geo} frustumCulled={false}>
          <meshPhysicalMaterial attach="material-0" map={maps.front} bumpMap={maps.bump} bumpScale={1.2} roughness={0.5} clearcoat={0.35} clearcoatRoughness={0.2} side={THREE.DoubleSide} />
          <meshPhysicalMaterial attach="material-1" map={maps.back} bumpMap={maps.bump} bumpScale={1.2} roughness={0.5} clearcoat={0.35} clearcoatRoughness={0.2} side={THREE.DoubleSide} />
        </mesh>
        <instancedMesh ref={teeth} args={[undefined, undefined, TEETH]} frustumCulled={false}>
          <boxGeometry args={[0.03, 0.075, 0.02]} />
          <meshStandardMaterial roughness={0.45} />
        </instancedMesh>
        <mesh ref={slider} visible={false}>
          <boxGeometry args={[0.11, 0.2, 0.56]} />
          <meshStandardMaterial color="#FE4587" emissive="#FE4587" emissiveIntensity={0.35} roughness={0.4} />
        </mesh>
        {[0, 1, 2, 3].map(i => (
          <mesh key={i} ref={m => { jaws.current[i] = m; }} visible={false}>
            <boxGeometry args={[0.16, POUCH_H * 1.04, 0.12]} />
            <meshStandardMaterial color="#2a2a2a" metalness={0.7} roughness={0.32} />
          </mesh>
        ))}
        {children}
      </group>
    </group>
  );
}

/** intro only: the camera's push into the yellow of the front panel, and the "first frames are drawn" signal */
function IntroRig({ clock, onReady }: { clock: RefObject<number>; onReady: () => void }) {
  const frames = useRef(0);
  useFrame(({ camera }) => {
    camera.position.z = CAM_FAR - (CAM_FAR - CAM_NEAR) * poseAt(clock.current).push;
    if (++frames.current === 2) onReady();
  });
  return null;
}

export default function BornScene({ clock, onReady, className = "" }: { clock: RefObject<number>; onReady: () => void; className?: string }) {
  return (
    <div aria-hidden className={className}>
      <Canvas flat dpr={[1, 1.5]} gl={{ antialias: true, alpha: true }} camera={{ fov: 22, position: [0, 0, CAM_FAR], near: 0.05, far: 60 }}>
        <Studio />
        <PouchFilm pose={() => poseAt(clock.current)} />
        <IntroRig clock={clock} onReady={onReady} />
      </Canvas>
    </div>
  );
}
