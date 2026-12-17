"use client";

/**
 * The 9-day promise, acted out by one pouch. The chosen working day is the only input; the scene eases towards it,
 * so stepping forwards or backwards always plays the work in between:
 *   0     approved artwork, printed film lying flat
 *   1–2   a print head passes over the film
 *   3–6   fold, side seals, zipper, base out and standing
 *   7–8   quality check: the pouch turns under a scan line
 *   9     it drops into a carton
 * Illustrative only. It reuses the intro's film (PouchFilm), so nothing new is downloaded.
 */

import { Canvas, useFrame } from "@react-three/fiber";
import { useRef, type RefObject } from "react";
import * as THREE from "three";
import Studio from "@/components/three/Studio";
import { POUCH_H, POUCH_W } from "@/components/three/pouchGeometry";
import { CAM_FAR, PouchFilm, VIEW_H } from "@/components/intro/BornScene";
import type { Pose } from "@/components/intro/born";

const MAX_FIT = 1.25;
const YB = -POUCH_H / 2;
const BOX = { w: POUCH_W * 1.4, h: POUCH_H * 0.7, d: 1.3 };
const SINK = 0.35;                                   // how far the pouch drops into the carton, in pouch units

const seg = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const span = (d: number, a: number, b: number) => ease(seg(d, a, b));

function Stage({ day }: { day: RefObject<number> }) {
  const at = useRef(day.current);                    // the day the scene is showing right now (eases towards `day`)
  const time = useRef(0);
  const pose = useRef<Pose>({ enter: 1, fold: 0, mouth: 0, jaws: 0, zip: 0, inflate: 0, stand: 0, push: 0, spin: 0, drop: 0 });
  const head = useRef<THREE.Group>(null), scan = useRef<THREE.Mesh>(null), carton = useRef<THREE.Group>(null);

  // PouchFilm reads this pose in its own frame callback; being a frame behind at most does not show
  useFrame(({ size }, delta) => {
    const dt = Math.min(delta, 0.05);
    time.current += dt;
    at.current += (day.current - at.current) * (1 - Math.exp(-dt * 2.6));
    const d = at.current, t = time.current, p = pose.current;

    const printing = span(d, 0.45, 1) - span(d, 2.05, 2.5);
    const checking = span(d, 6.3, 7) - span(d, 8.15, 8.7);
    const packing = span(d, 8.3, 9);

    p.fold = span(d, 2.2, 3.2);
    p.mouth = span(d, 3.0, 3.6);
    p.jaws = span(d, 3.4, 4) - span(d, 4.25, 4.75);
    p.zip = span(d, 4.6, 5.4);
    p.inflate = span(d, 5.2, 6);
    p.stand = span(d, 4.9, 6);
    p.spin = checking * 0.8 * Math.sin(t * 1.1) + p.stand * 0.05 * Math.sin(t * 0.7);
    p.drop = packing * SINK + p.stand * (1 - packing) * 0.03 * Math.sin(t * 1.3);

    const fit = Math.min(MAX_FIT, (VIEW_H * size.width) / size.height / (POUCH_W * 1.35)) * (0.7 + 0.3 * p.fold);

    // print head: a bar sweeping the length of the flat film
    if (head.current) {
      head.current.visible = printing > 0.01;
      head.current.position.set(0, YB + Math.sin(t * 1.7) * POUCH_H * 0.94, 0.16 + (1 - printing) * 1.2);
    }
    // quality check: a line of light travelling up and down the standing pouch
    if (scan.current) {
      scan.current.visible = checking > 0.01;
      scan.current.position.y = Math.sin(t * 1.9) * POUCH_H * 0.45 * fit;
      scan.current.scale.set(fit * checking, 1, fit);
      (scan.current.material as THREE.MeshBasicMaterial).opacity = 0.55 * checking;
    }
    // dispatch: the carton comes up around the pouch as it drops in
    if (carton.current) {
      const rest = (YB - SINK - 0.1 + BOX.h / 2) * fit;
      carton.current.visible = packing > 0.005;
      carton.current.position.y = rest - (1 - packing) * 4.5;
      carton.current.rotation.y = 0.3;
      carton.current.scale.setScalar(fit);
    }
  });

  return (
    <>
      <PouchFilm pose={() => pose.current} maxFit={MAX_FIT}>
        <group ref={head} visible={false}>
          <mesh>
            <boxGeometry args={[POUCH_W * 1.2, 0.2, 0.16]} />
            <meshStandardMaterial color="#2a2a2a" metalness={0.7} roughness={0.32} />
          </mesh>
          <mesh position={[0, 0, -0.1]}>
            <boxGeometry args={[POUCH_W * 1.02, 0.035, 0.03]} />
            <meshBasicMaterial color="#FE4587" />
          </mesh>
        </group>
      </PouchFilm>
      <mesh ref={scan} visible={false}>
        <boxGeometry args={[POUCH_W * 1.16, 0.02, 0.8]} />
        <meshBasicMaterial color="#FE4587" transparent opacity={0} depthWrite={false} />
      </mesh>
      <group ref={carton} visible={false}>
        <mesh>
          <boxGeometry args={[BOX.w, BOX.h, BOX.d]} />
          <meshStandardMaterial color="#C9A26B" roughness={0.9} />
        </mesh>
        <mesh>
          <boxGeometry args={[0.24, BOX.h + 0.012, BOX.d + 0.012]} />
          <meshStandardMaterial color="#F3E33F" roughness={0.6} />
        </mesh>
      </group>
    </>
  );
}

export default function PromiseScene({ day, active, className = "" }: {
  /** the chosen working day, 0–9 */
  day: RefObject<number>;
  /** draw frames only while the section is on screen */
  active: boolean;
  className?: string;
}) {
  return (
    <div aria-hidden className={className}>
      <Canvas flat frameloop={active ? "always" : "never"} dpr={[1, 1.5]} gl={{ antialias: true, alpha: true }}
        camera={{ fov: 22, position: [0, 0, CAM_FAR], near: 0.05, far: 60 }}>
        <Studio />
        <Stage day={day} />
      </Canvas>
    </div>
  );
}
