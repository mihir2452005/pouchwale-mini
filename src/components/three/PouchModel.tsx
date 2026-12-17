"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { FinishId, SizeId } from "@/lib/catalog";
import { useCatalog } from "@/content/SiteProvider";
import { BASE, POUCH_H, pouchGeometry } from "./pouchGeometry";
import { plainBack, sampleBack, sampleFront, sealBump } from "./pouchTextures";

export type PouchModelProps = {
  zipper?: boolean;
  finish?: FinishId;
  size?: SizeId;
  /** customer artwork for the front panel (object URL); the sample design is used without it */
  artworkUrl?: string | null;
  /** keep the base on the floor while the size changes, instead of scaling about the centre */
  grounded?: boolean;
};

/** Surface targets per finish. Illustrative only: real print finish depends on film and inks. */
const FINISH = {
  matte: { roughness: 0.72, clearcoat: 0, env: 0.55 },
  gloss: { roughness: 0.16, clearcoat: 1, env: 1.25 },
} as const;

type Maps = { front: THREE.Texture; back: THREE.Texture; bump: THREE.Texture };

/** The pouch itself: geometry, print, finish. Centred on the origin, 3.1 units tall at Medium. */
export default function PouchModel({ zipper = false, finish = "matte", size = "m", artworkUrl, grounded = false }: PouchModelProps) {
  const body = useRef<THREE.Group>(null);
  const front = useRef<THREE.MeshPhysicalMaterial>(null);
  const back = useRef<THREE.MeshPhysicalMaterial>(null);
  const settled = useRef(false);
  const [maps, setMaps] = useState<Maps | null>(null);

  useEffect(() => {
    let alive = true, made: Maps | null = null;
    const use = (f: THREE.Texture, b: THREE.Texture) => {
      if (!alive) { f.dispose(); b.dispose(); return; }
      made = { front: f, back: b, bump: sealBump() };
      setMaps(made);
    };
    if (artworkUrl) {
      new THREE.TextureLoader().load(artworkUrl, t => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        use(t, plainBack());
      });
    } else {
      // the sample design is drawn with the brand fonts, so wait for them
      (document.fonts?.ready ?? Promise.resolve()).then(() => use(sampleFront(), sampleBack()));
    }
    return () => { alive = false; made?.front.dispose(); made?.back.dispose(); made?.bump.dispose(); };
  }, [artworkUrl]);

  const dims = useCatalog().sizeOf(size).dims;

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
    for (const m of [front.current, back.current]) {
      if (!m) continue;
      m.roughness += (to.roughness - m.roughness) * k;
      m.clearcoat += (to.clearcoat - m.clearcoat) * k;
      m.envMapIntensity += (to.env - m.envMapIntensity) * k;
    }
    settled.current = true;
  });

  return (
    <group ref={body}>
      <mesh geometry={pouchGeometry(zipper)} visible={!!maps}>
        <meshPhysicalMaterial ref={front} attach="material-0" map={maps?.front ?? null} bumpMap={maps?.bump ?? null} bumpScale={1.2}
          clearcoatRoughness={0.12} metalness={0} side={THREE.DoubleSide} />
        <meshPhysicalMaterial ref={back} attach="material-1" map={maps?.back ?? null} bumpMap={maps?.bump ?? null} bumpScale={1.2}
          clearcoatRoughness={0.12} metalness={0} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}
