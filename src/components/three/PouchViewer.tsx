"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, OrbitControls } from "@react-three/drei";
import { useEffect, useImperativeHandle, useRef, type Ref, type RefObject } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import PouchModel, { type PouchModelProps } from "./PouchModel";
import Studio from "./Studio";
import { POUCH_H } from "./pouchGeometry";
import { Pouch2D, useWebGL } from "./webgl";
import { useContent } from "@/content/SiteProvider";
import { pageWheel } from "@/components/layout/SmoothScroll";

export type PouchViewerProps = PouchModelProps & {
  /** turn the pouch to this angle (radians) whenever the value changes, e.g. per configurator step */
  spin?: RefObject<number>;
  className?: string;
};

const HOME = { azimuth: 0.35, polar: Math.PI * 0.47, distance: 9 };
const NEAR = 5.5, FAR = 12;

type Goal = { azimuth?: number; polar?: number; distance?: number };
type RigHandle = { go: (g: Goal) => void; zoom: (factor: number) => void };

/** Orbit camera: drag to turn, pinch or the buttons to zoom. Button moves glide instead of jumping. */
function Rig({ ref, spin }: { ref: Ref<RigHandle>; spin?: RefObject<number> }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const goal = useRef<Goal | null>(null);
  const lastSpin = useRef<number | null>(null);
  const camera = useThree(s => s.camera);

  useImperativeHandle(ref, () => ({
    go: g => { goal.current = { ...g }; },
    zoom: factor => {
      const c = controls.current;
      if (c) goal.current = { ...goal.current, distance: Math.min(FAR, Math.max(NEAR, c.getDistance() * factor)) };
    },
  }), []);

  useFrame((_, delta) => {
    const c = controls.current;
    if (!c) return;
    if (spin && spin.current !== lastSpin.current) {
      if (lastSpin.current !== null) goal.current = { ...goal.current, azimuth: spin.current };
      lastSpin.current = spin.current;
    }
    const g = goal.current;
    if (!g) return;
    let done = true;
    // the controls' own damping carries the camera towards the angle we ask for
    if (g.azimuth !== undefined) {
      c.setAzimuthalAngle(g.azimuth);
      const d = Math.atan2(Math.sin(g.azimuth - c.getAzimuthalAngle()), Math.cos(g.azimuth - c.getAzimuthalAngle()));
      if (Math.abs(d) > 0.004) done = false;
    }
    if (g.polar !== undefined) {
      c.setPolarAngle(g.polar);
      if (Math.abs(g.polar - c.getPolarAngle()) > 0.004) done = false;
    }
    if (g.distance !== undefined) {
      const now = c.getDistance(), next = now + (g.distance - now) * (1 - Math.exp(-Math.min(delta, 0.05) * 7));
      camera.position.sub(c.target).setLength(next).add(c.target);
      if (Math.abs(g.distance - next) > 0.01) done = false;
    }
    if (done) goal.current = null;
  });

  return (
    <OrbitControls ref={controls} makeDefault enablePan={false} enableDamping dampingFactor={0.09} rotateSpeed={0.85} zoomSpeed={0.7}
      minDistance={NEAR} maxDistance={FAR} minPolarAngle={0.01} maxPolarAngle={Math.PI - 0.01}
      onStart={() => { goal.current = null; }} />
  );
}

const tool = "grid h-11 min-w-11 place-items-center rounded-full border-2 border-ink bg-white px-3 text-[12px] font-semibold transition-colors hover:bg-yellow active:translate-y-px";

/**
 * Interactive product preview with its own canvas: rotate, zoom, front, back and reset.
 * Used by the configurator. Marketing pages draw their pouches on the shared stage instead (PouchStage).
 */
export default function PouchViewer({ spin, className = "", ...model }: PouchViewerProps) {
  const webgl = useWebGL();
  const { designer: d } = useContent();
  const rig = useRef<RigHandle>(null);
  const wrap = useRef<HTMLDivElement>(null);

  // Wheel scrolls the page (the same smooth, slide-by-slide way as anywhere else), not the camera: zoom is on the buttons, on pinch, and on Ctrl + wheel.
  // Swipes on the preview turn the pouch every way, up and down too (the page scrolls from outside the preview).
  useEffect(() => {
    const el = wrap.current;
    if (!el || !webgl) return;
    const onWheel = (e: WheelEvent) => { if (!e.ctrlKey) { e.stopPropagation(); pageWheel(e); } };
    el.addEventListener("wheel", onWheel, { capture: true });
    const canvas = el.querySelector("canvas");
    const id = requestAnimationFrame(() => { if (canvas) canvas.style.touchAction = "none"; });
    return () => { el.removeEventListener("wheel", onWheel, { capture: true }); cancelAnimationFrame(id); };
  }, [webgl]);

  if (webgl === false) return <Pouch2D className={className} />;

  return (
    <div ref={wrap} className={`relative ${className}`}>
      <div className="h-full w-full cursor-grab active:cursor-grabbing" data-cursor="drag" data-lenis-prevent-touch
        role="img" aria-label={d.viewerLabel}>
        {webgl && (
          <Canvas flat dpr={[1, 1.75]} gl={{ antialias: true, alpha: true }}
            camera={{ fov: 32, position: [Math.sin(HOME.azimuth) * HOME.distance * Math.sin(HOME.polar), Math.cos(HOME.polar) * HOME.distance, Math.cos(HOME.azimuth) * HOME.distance * Math.sin(HOME.polar)] }}>
            <Studio />
            <group position={[0, -0.25, 0]}>
              <PouchModel {...model} grounded />
              <ContactShadows position={[0, -POUCH_H / 2 - 0.02, 0]} opacity={0.42} scale={9} blur={2.2} far={3} resolution={512} />
            </group>
            <Rig ref={rig} spin={spin} />
          </Canvas>
        )}
      </div>

      <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2" role="group" aria-label={d.controlsLabel}>
        <div className="flex gap-2">
          <button type="button" className={tool} onClick={() => rig.current?.go({ azimuth: 0, polar: HOME.polar })}>{d.viewFront}</button>
          <button type="button" className={tool} onClick={() => rig.current?.go({ azimuth: Math.PI, polar: HOME.polar })}>{d.viewBack}</button>
        </div>
        <div className="flex gap-2">
          <button type="button" className={tool} aria-label={d.zoomOut} onClick={() => rig.current?.zoom(1.25)}><Minus size={18} strokeWidth={2.6} aria-hidden /></button>
          <button type="button" className={tool} aria-label={d.zoomIn} onClick={() => rig.current?.zoom(0.8)}><Plus size={18} strokeWidth={2.6} aria-hidden /></button>
          <button type="button" className={tool} aria-label={d.resetView} onClick={() => rig.current?.go(HOME)}><RotateCcw size={18} strokeWidth={2.6} aria-hidden /></button>
        </div>
      </div>
    </div>
  );
}
