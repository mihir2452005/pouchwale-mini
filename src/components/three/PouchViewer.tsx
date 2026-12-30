"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, OrbitControls } from "@react-three/drei";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref, type RefObject } from "react";
import type { Group, PerspectiveCamera } from "three";
import { Minus, Plus, RotateCcw } from "lucide-react";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import PouchModel, { type PouchModelProps } from "./PouchModel";
import Studio from "./Studio";
import { BASE, POUCH_H, UNIT } from "./pouchGeometry";
import { Preview2D, useWebGL, watchContext } from "./webgl";
import { SIZES } from "@/lib/catalog";
import { useContent, useDims } from "@/content/SiteProvider";

export type PouchViewerProps = PouchModelProps & {
  /** turn the pouch to this angle (radians) whenever the value changes, e.g. per configurator step */
  spin?: RefObject<number>;
  className?: string;
};

const HOME = { azimuth: 0.35, polar: Math.PI * 0.47, distance: 9 };
const NEAR = 5.5, FAR = 12, FOV = 32;
/** room kept clear above the pouch (size badge), below it, and beside it (buttons), in px; less on a phone's short preview */
const roomIn = (height: number) => height < 240 ? { top: 42, bottom: 8, side: 68 } : { top: 56, bottom: 22, side: 76 };

/**
 * Puts the pouch in the middle of the space the badge and buttons leave free. The largest size fills that space;
 * smaller ones stay visibly smaller, but less than in life, so Small is still big enough to look at.
 */
function Fitted(model: PouchModelProps) {
  const dimsOf = useDims();
  const { width, height } = useThree(s => s.size);
  const camera = useThree(s => s.camera) as PerspectiveCamera;
  const pouch = useRef<Group>(null), shadow = useRef<Group>(null);
  const settled = useRef(false);

  // the camera still turns about the pouch's own centre; only the picture is moved down, clear of the badge
  useLayoutEffect(() => {
    const { top, bottom } = roomIn(height);
    camera.setViewOffset(width, height, 0, (bottom - top) / 2, width, height);
    return () => camera.clearViewOffset();
  }, [camera, width, height]);

  const room = roomIn(height);
  const { w, h } = dimsOf(model.size ?? "m");
  const tallest = Math.max(...SIZES.map(s => dimsOf(s.id).h));
  const worldPerPx = (2 * Math.tan((FOV * Math.PI) / 360) * HOME.distance) / height;
  const high = Math.max(40, height - room.top - room.bottom) * worldPerPx * Math.pow(h / tallest, 0.55);
  const wide = Math.max(40, width - room.side * 2) * worldPerPx;
  const fit = Math.min(high / (h * UNIT), wide / (w * UNIT)) * 0.96; // the near side of the pouch looks a little larger
  const floor = -(h / BASE.h) * (POUCH_H / 2) * fit - 0.02;

  useFrame((_, delta) => {
    if (!pouch.current || !shadow.current) return;
    const k = settled.current ? 1 - Math.exp(-Math.min(delta, 0.05) * 7) : 1;
    pouch.current.scale.setScalar(pouch.current.scale.x + (fit - pouch.current.scale.x) * k);
    shadow.current.position.y += (floor - shadow.current.position.y) * k;
    settled.current = true;
  });

  return (
    <>
      <group ref={pouch}><PouchModel {...model} backLit /></group>
      <group ref={shadow}><ContactShadows opacity={0.42} scale={9} blur={2.2} far={3} resolution={512} /></group>
    </>
  );
}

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

const tool = "grid h-9 min-w-9 sm:h-11 sm:min-w-11 place-items-center rounded-full border-2 border-ink bg-white px-3 text-[12px] font-semibold transition-colors hover:bg-yellow active:translate-y-px";

/**
 * Interactive product preview with its own canvas: rotate, zoom, front, back and reset.
 * Used by the configurator. Marketing pages draw their pouches on the shared stage instead (PouchStage).
 */
export default function PouchViewer({ spin, className = "", ...model }: PouchViewerProps) {
  const webgl = useWebGL();
  const { designer: d } = useContent();
  const rig = useRef<RigHandle>(null);
  const wrap = useRef<HTMLDivElement>(null);

  // The wheel scrolls the page as usual, not the camera: zoom is on the buttons, on pinch, and on Ctrl + wheel.
  // Swipes on the preview turn the pouch every way, up and down too (the page scrolls from outside the preview).
  useEffect(() => {
    const el = wrap.current;
    if (!el || !webgl) return;
    const onWheel = (e: WheelEvent) => { if (!e.ctrlKey) e.stopPropagation(); }; // never reaches the camera; the browser scrolls the page
    el.addEventListener("wheel", onWheel, { capture: true });
    const canvas = el.querySelector("canvas");
    const id = requestAnimationFrame(() => { if (canvas) canvas.style.touchAction = "none"; });
    return () => { el.removeEventListener("wheel", onWheel, { capture: true }); cancelAnimationFrame(id); };
  }, [webgl]);

  if (webgl === false) return <Preview2D size={model.size} front={model.artFront?.url} back={model.artBack?.url} className={className} />;

  return (
    <div ref={wrap} className={`relative ${className}`}>
      <div className="h-full w-full cursor-grab active:cursor-grabbing" data-cursor="drag"
        role="img" aria-label={d.viewerLabel}>
        {webgl && (
          <Canvas flat dpr={[1, 1.75]} gl={{ antialias: true, alpha: true }} onCreated={s => watchContext(s.gl.domElement)}
            camera={{ fov: FOV, position: [Math.sin(HOME.azimuth) * HOME.distance * Math.sin(HOME.polar), Math.cos(HOME.polar) * HOME.distance, Math.cos(HOME.azimuth) * HOME.distance * Math.sin(HOME.polar)] }}>
            <Studio />
            <Fitted {...model} />
            <Rig ref={rig} spin={spin} />
          </Canvas>
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-2 bottom-2 flex items-end justify-between gap-2 sm:inset-x-3 sm:bottom-3" role="group" aria-label={d.controlsLabel}>
        <div className="pointer-events-auto flex flex-col gap-1 sm:gap-2">
          <button type="button" className={tool} onClick={() => rig.current?.go({ azimuth: 0, polar: HOME.polar })}>{d.viewFront}</button>
          <button type="button" className={tool} onClick={() => rig.current?.go({ azimuth: Math.PI, polar: HOME.polar })}>{d.viewBack}</button>
        </div>
        {/* two across on a very small or sideways phone, so they stay clear of the size badge */}
        <div className="pointer-events-auto flex flex-col gap-1 sm:gap-2 max-[359px]:grid max-[359px]:grid-cols-2 side:grid side:grid-cols-2">
          <button type="button" className={tool} aria-label={d.zoomOut} onClick={() => rig.current?.zoom(1.25)}><Minus size={18} strokeWidth={2.6} aria-hidden /></button>
          <button type="button" className={tool} aria-label={d.zoomIn} onClick={() => rig.current?.zoom(0.8)}><Plus size={18} strokeWidth={2.6} aria-hidden /></button>
          <button type="button" className={`${tool} max-[359px]:col-start-2 side:col-start-2`} aria-label={d.resetView} onClick={() => rig.current?.go(HOME)}><RotateCcw size={18} strokeWidth={2.6} aria-hidden /></button>
        </div>
      </div>
    </div>
  );
}
