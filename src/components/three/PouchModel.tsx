"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { type FinishId, type SizeId } from "@/lib/catalog";
import { useContent, useDims, useFill } from "@/content/SiteProvider";
import { BASE, POUCH_H, pouchGeometry } from "./pouchGeometry";
import { artCanvas, drawArt, plainBack, sampleBack, sampleFront, sealBump, type ArtLayout } from "./pouchTextures";

export type PouchModelProps = {
  zipper?: boolean;
  finish?: FinishId;
  size?: SizeId;
  /** customer artwork for each panel; the sample design is used until either is given */
  artFront?: ArtLayout | null;
  artBack?: ArtLayout | null;
  /** keep the base on the floor while the size changes, instead of scaling about the centre */
  grounded?: boolean;
  /** light the back exactly like the front, for viewers where the camera walks round to it instead of the pouch turning */
  backLit?: boolean;
};

/** Surface targets per finish. Illustrative only: real print finish depends on film and inks. */
const FINISH = {
  matte: { roughness: 0.72, clearcoat: 0, env: 0.55 },
  gloss: { roughness: 0.16, clearcoat: 1, env: 1.25 },
} as const;

/**
 * The studio lights stand in front of the pouch, so a camera behind it sees the back in shadow. This turns the lighting
 * half a turn about the upright axis for one material only; the front and the gusset are not touched.
 */
const turnLights = (shader: { fragmentShader: string }) => {
  const split = "#ifdef USE_IRIDESCENCE";
  const chunk = THREE.ShaderChunk.lights_fragment_begin.replace(split, `
    vec3 pouchUp = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
    geometryNormal = 2.0 * dot( pouchUp, geometryNormal ) * pouchUp - geometryNormal;
    geometryViewDir = 2.0 * dot( pouchUp, geometryViewDir ) * pouchUp - geometryViewDir;
    geometryClearcoatNormal = 2.0 * dot( pouchUp, geometryClearcoatNormal ) * pouchUp - geometryClearcoatNormal;
    ${split}`);
  shader.fragmentShader = shader.fragmentShader.replace("#include <lights_fragment_begin>", chunk);
};
const asIs = () => {};

type Maps = { front: THREE.Texture; back: THREE.Texture; bump: THREE.Texture };

/** One panel's customer artwork as a texture that redraws when the layout changes; null until the image has loaded. */
function useArtTexture(art?: ArtLayout | null) {
  const tex = useMemo(() => artCanvas(), []);
  const [img, setImg] = useState<{ url: string; el: HTMLImageElement } | null>(null);
  useEffect(() => () => tex.dispose(), [tex]);
  useEffect(() => {
    const url = art?.url;
    if (!url) return;
    let alive = true;
    const el = new Image();
    el.onload = () => { if (alive) setImg({ url, el }); };
    el.src = url;
    return () => { alive = false; };
  }, [art?.url]);
  const ready = !!art?.url && img?.url === art.url;
  useEffect(() => { if (ready && art) drawArt(tex, img!.el, art); }, [ready, img, art, tex]);
  return ready ? tex : null;
}

/** The pouch itself: geometry, print, finish. Centred on the origin, 3.1 units tall at Medium. */
export default function PouchModel({ zipper = false, finish = "matte", size = "m", artFront, artBack, grounded = false, backLit = false }: PouchModelProps) {
  const body = useRef<THREE.Group>(null);
  const front = useRef<THREE.MeshPhysicalMaterial>(null);
  const back = useRef<THREE.MeshPhysicalMaterial>(null);
  const gusset = useRef<THREE.MeshPhysicalMaterial>(null);
  const settled = useRef(false);
  const [sample, setSample] = useState<Maps | null>(null);
  const plain = useMemo(() => plainBack(), []);
  // the sample design's words (Admin → Website content → 3D pouch words); redrawn when they change
  const { pouch3d: p } = useContent();
  const fill = useFill();
  const words = JSON.stringify({ your: fill(p.your), brand: fill(p.brand), ribbon: fill(p.ribbon),
    line: fill(p.line), back: fill(p.back) });
  const customFront = useArtTexture(artFront), customBack = useArtTexture(artBack);

  useEffect(() => {
    let alive = true, made: Maps | null = null;
    // the sample design is drawn with the brand fonts, so wait for them
    (document.fonts?.ready ?? Promise.resolve()).then(() => {
      if (!alive) return;
      made = { front: sampleFront(JSON.parse(words)), back: sampleBack(JSON.parse(words)), bump: sealBump() };
      setSample(made);
    });
    return () => { alive = false; made?.front.dispose(); made?.back.dispose(); made?.bump.dispose(); plain.dispose(); };
  }, [plain, words]);

  // once the customer has uploaded anything, a side without artwork shows plain white film instead of the sample
  const custom = !!(artFront || artBack);
  const frontMap = customFront ?? (custom ? plain : sample?.front ?? null);
  const backMap = customBack ?? (custom ? plain : sample?.back ?? null);

  const dims = useDims()(size);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const g = body.current;
    if (g) {
      const k = settled.current ? 1 - Math.exp(-dt * 7) : 1;
      g.scale.x += (dims.w / BASE.w - g.scale.x) * k;
      g.scale.y += (dims.h / BASE.h - g.scale.y) * k;
      g.scale.z += (dims.g / BASE.g - g.scale.z) * k;
      g.position.y = grounded ? (g.scale.y - 1) * POUCH_H / 2 : 0;
    }
    // finish change: the surface eases from one finish to the other instead of snapping
    const to = FINISH[finish], k = settled.current ? 1 - Math.exp(-dt * 5) : 1;
    for (const m of [front.current, back.current, gusset.current]) {
      if (!m) continue;
      m.roughness += (to.roughness - m.roughness) * k;
      m.clearcoat += (to.clearcoat - m.clearcoat) * k;
      m.envMapIntensity += (to.env - m.envMapIntensity) * k;
    }
    settled.current = true;
  });

  return (
    <group ref={body}>
      <mesh geometry={pouchGeometry(zipper)} visible={!!sample}>
        <meshPhysicalMaterial ref={front} attach="material-0" map={frontMap} bumpMap={sample?.bump ?? null} bumpScale={1.2}
          clearcoatRoughness={0.12} metalness={0} side={THREE.DoubleSide} />
        <meshPhysicalMaterial ref={back} attach="material-1" onBeforeCompile={backLit ? turnLights : asIs} map={backMap} bumpMap={sample?.bump ?? null} bumpScale={1.2}
          clearcoatRoughness={0.12} metalness={0} side={THREE.DoubleSide} />
        {/* bottom gusset: plain white film, never printed */}
        <meshPhysicalMaterial ref={gusset} attach="material-2" color="#ffffff" emissive="#ffffff" emissiveIntensity={0.35} clearcoatRoughness={0.12} metalness={0} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}
