"use client";
/* eslint-disable react-hooks/immutability -- three.js objects are mutated inside useFrame on purpose: that is how react-three-fiber animates without re-rendering React every frame. */

/**
 * The 9-day factory film, rendered live with three.js.
 * One factory floor, one area per production day, a camera that is cut like a promo film (see film/shots.ts).
 * Every moving part reads the same clock, so the film can be paused, skipped or handed to the 2D fallback at any second.
 * All geometry is built in code and all textures are drawn on canvas; the only download is the official logo file.
 */

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, N8AO, Noise, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { BlendFunction, ToneMappingMode } from "postprocessing";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { DispatchArea, TruckLights } from "./film/areasDispatch";
import { ArtworkArea, LaminateArea, PrepressArea, PrintArea } from "./film/areasEarly";
import { CountArea, PouchArea, QcArea, SlitArea } from "./film/areasMid";
import { FilmCtx, useFilm, type Film, type Quality } from "./film/context";
import { Area, AreaLights, Env, Factory } from "./film/factory";
import { createKit, type Kit } from "./film/kit";
import { cameraAt } from "./film/shots";

/* ---------------------------------------------------------------- quality tiers */

const TIER: Record<Quality, { dpr: number | [number, number]; shadow: number }> = {
  high: { dpr: [1, 1.5], shadow: 2048 },
  mid: { dpr: [1, 1.25], shadow: 1536 },
  low: { dpr: 1, shadow: 1024 },
};
const DOWN: Record<Quality, Quality | null> = { high: "mid", mid: "low", low: null };

function initialQuality(): Quality {
  if (typeof window === "undefined") return "mid";
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const coarse = matchMedia("(pointer: coarse)").matches;
  return small || coarse ? "mid" : "high";
}

/* ---------------------------------------------------------------- camera, key light, warm-up, frame-rate watch */

/** the key light sits high over the camera's subject, like sun through the roof lights */
const KEY_OFFSET = new THREE.Vector3(5, 12, 6);
const SHADOW_BOX = { x: 12, y: 10 };
const tmp = { p: new THREE.Vector3(), q: new THREE.Vector3(), s: new THREE.Vector3() };
// the light's own frame, fixed because its direction never changes; used to snap the shadow map to whole texels
const LIGHT_ROT = new THREE.Matrix4().lookAt(KEY_OFFSET, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
const LIGHT_INV = LIGHT_ROT.clone().invert();

function allTextures(kit: Kit) {
  const out: THREE.Texture[] = [];
  const add = (v: unknown) => {
    if (v instanceof THREE.Texture) out.push(v);
    else if (Array.isArray(v)) v.forEach(add);
  };
  Object.values(kit.tex).forEach(add);
  Object.values(kit.m).forEach(mat => {
    if (mat && "map" in mat) add((mat as THREE.MeshStandardMaterial).map);
    if (mat && "emissiveMap" in mat) add((mat as THREE.MeshStandardMaterial).emissiveMap);
  });
  return [...new Set(out)];
}

function Rig({ quality, adaptive, onReady, onSlow, onDegrade }: {
  quality: Quality; adaptive: boolean; onReady: () => void; onSlow: () => void; onDegrade: (q: Quality) => void;
}) {
  const { camera, gl, scene, size } = useThree();
  const { clock, kit } = useFilm();
  const key = useRef<THREE.DirectionalLight>(null);
  const watch = useRef({ n: 0, time: 0, settle: 0 });
  const portrait = size.width / size.height < 0.9;

  useEffect(() => {
    // upload every texture and compile every shader before the clock starts, so no area hitches the first time it is seen
    let live = true;
    allTextures(kit).forEach(t => gl.initTexture(t));
    const done = () => { if (live) onReady(); };
    gl.compileAsync(scene, camera).then(done, done);
    return () => { live = false; };
  }, [gl, scene, camera, kit, onReady]);

  useEffect(() => {
    // a new shadow-map size only takes effect once the old map is thrown away
    const k = key.current!;
    k.shadow.mapSize.set(TIER[quality].shadow, TIER[quality].shadow);
    k.shadow.map?.dispose();
    k.shadow.map = null;
    watch.current = { n: 0, time: 0, settle: 0.8 };
  }, [quality]);

  useFrame((_, dt) => {
    const t = clock.current;
    const cam = camera as THREE.PerspectiveCamera;
    const fov = cameraAt(t, tmp.p, tmp.q, portrait);
    if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.position.copy(tmp.p);
    cam.lookAt(tmp.q);

    // follow the subject, but only in whole shadow texels, so shadow edges never crawl while the camera drifts
    const k = key.current!, ms = TIER[quality].shadow;
    const s = tmp.s.copy(tmp.q).applyMatrix4(LIGHT_INV);
    const tx = (2 * SHADOW_BOX.x) / ms, ty = (2 * SHADOW_BOX.y) / ms;
    s.x = Math.round(s.x / tx) * tx; s.y = Math.round(s.y / ty) * ty;
    s.applyMatrix4(LIGHT_ROT);
    k.target.position.copy(s);
    k.position.copy(s).add(KEY_OFFSET);
    k.target.updateMatrixWorld();

    // frame-rate watch: step quality down first, and only hand over to the 2D film when the lowest tier cannot keep up
    if (!adaptive || t < 2) return;
    const w = watch.current;
    if (w.settle > 0) { w.settle -= dt; return; }
    w.n++; w.time += Math.min(dt, 0.25);
    if (w.time < 2) return;
    const fps = w.n / w.time;
    w.n = 0; w.time = 0;
    const next = DOWN[quality];
    if (fps < 26 && next) onDegrade(next);
    else if (fps < 20 && !next) onSlow();
  });

  return (
    <>
      <hemisphereLight args={["#dfe6f0", "#2a2622", 0.55]} />
      <directionalLight ref={key} intensity={2.4} color="#fff3e2" castShadow
        shadow-bias={-0.00035} shadow-normalBias={0.025}
        shadow-camera-left={-SHADOW_BOX.x} shadow-camera-right={SHADOW_BOX.x} shadow-camera-top={SHADOW_BOX.y} shadow-camera-bottom={-SHADOW_BOX.y}
        shadow-camera-near={1} shadow-camera-far={36} />
    </>
  );
}

/* ---------------------------------------------------------------- finishing: AO, glow, tone, lens */

function Finish({ quality }: { quality: Quality }) {
  // whole composers per tier: effect lists never change shape while mounted
  return quality === "high" ? (
    <EffectComposer multisampling={0}>
      <N8AO aoRadius={1.1} distanceFalloff={0.8} intensity={2.2} quality="medium" color="#14110e" />
      <Bloom luminanceThreshold={0.9} luminanceSmoothing={0.15} intensity={0.35} mipmapBlur />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <Vignette offset={0.25} darkness={0.55} />
      <Noise opacity={0.022} blendFunction={BlendFunction.OVERLAY} premultiply />
      <SMAA />
    </EffectComposer>
  ) : quality === "mid" ? (
    <EffectComposer multisampling={0}>
      <Bloom luminanceThreshold={0.9} luminanceSmoothing={0.15} intensity={0.3} mipmapBlur />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <Vignette offset={0.25} darkness={0.55} />
      <SMAA />
    </EffectComposer>
  ) : (
    <EffectComposer multisampling={0}>
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <Vignette offset={0.25} darkness={0.5} />
    </EffectComposer>
  );
}

/* ---------------------------------------------------------------- the film */

export default function IntroFilm({ clock, onReady, onSlow, adaptive = true, className = "" }: {
  clock: RefObject<number>; onReady: () => void; onSlow: () => void; adaptive?: boolean; className?: string;
}) {
  const kit = useMemo(() => createKit(), []);
  const [loaded, setLoaded] = useState(false);
  const [quality, setQuality] = useState<Quality>(initialQuality);
  const ctx = useMemo<Film>(() => ({ clock, kit, quality }), [clock, kit, quality]);

  useEffect(() => {
    // the logo decals are chosen at render time, so the scene mounts only once the logo file has loaded (or failed)
    let live = true;
    kit.ready.then(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, [kit]);

  return (
    <div className={className} aria-hidden>
      <Canvas shadows="percentage" dpr={TIER[quality].dpr} camera={{ fov: 38, near: 0.08, far: 140, position: [-7.5, 5.2, 10.5] }}
        gl={{ antialias: false, stencil: false, powerPreference: "high-performance" }}
        onCreated={({ gl }) => { gl.localClippingEnabled = true; }}>
        {loaded && (
          <FilmCtx.Provider value={ctx}>
            <Env />
            <Rig quality={quality} adaptive={adaptive} onReady={onReady} onSlow={onSlow} onDegrade={setQuality} />
            <AreaLights />
            <TruckLights />
            <Factory />
            <Area i={0}><ArtworkArea /></Area>
            <Area i={1}><PrepressArea /></Area>
            <Area i={2}><PrintArea /></Area>
            <Area i={3}><LaminateArea /></Area>
            <Area i={5}><SlitArea /></Area>
            <Area i={6}><PouchArea /></Area>
            <Area i={7}><QcArea /></Area>
            <Area i={8}><CountArea /></Area>
            <Area i={9}><DispatchArea /></Area>
            <Finish quality={quality} />
          </FilmCtx.Provider>
        )}
      </Canvas>
    </div>
  );
}
