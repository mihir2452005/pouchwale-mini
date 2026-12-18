import * as THREE from "three";

/**
 * Procedural stand-up pouch, built at the Medium size and scaled per size by the model.
 *
 * Two film panels (front, back) that are welded flat along the side seals and the top seal,
 * bulge between them, and open into a boat-shaped base closed by a tucked bottom gusset.
 * Material groups: 0 = front panel, 1 = back panel, 2 = bottom gusset (always plain white film).
 */
export const BASE = { w: 160, h: 240, g: 90 }; // mm
export const UNIT = 3.1 / BASE.h;               // medium pouch = 3.1 world units tall
export const POUCH_W = BASE.w * UNIT;
export const POUCH_H = BASE.h * UNIT;

/** seal widths as fractions of the half-width (side) and of the height (top) */
export const SEAL = { side: 0.085, top: 0.05, corner: 0.2 };
/** height of the zipper track, as a fraction of the pouch height */
export const ZIP_V = 0.855;

export const FILM = 0.006;                             // half thickness where the two films are welded together
const GUSSET = (BASE.g * UNIT) / 2;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** how far the side seal reaches in at height v: wider near the bottom corners, as on a doyen-style base */
const sealAt = (v: number) => SEAL.side + SEAL.corner * Math.pow(1 - smooth(0, 0.2, v), 2);

/** 0 at the seal, 1 on the centre line */
export function across(u: number, v: number) {
  const a = Math.abs(u) / (1 - sealAt(v));
  if (a >= 1) return 0;
  // round boat-shaped footprint at the base, a flatter face higher up that rolls off into the side seals
  const k = 2 + 1.6 * smooth(0, 0.35, v);
  return Math.pow(1 - Math.pow(a, k), 0.6);
}

/** half depth of the pouch at across-position u (-1..1) and height v (0 bottom..1 top) */
export function halfDepth(u: number, v: number, zipper: boolean) {
  const open = across(u, v);
  if (open === 0) return FILM;
  const closeTop = 1 - smooth(1 - SEAL.top - 0.1, 1 - SEAL.top, v);
  // side profile of a real stand-up pouch: the open gusset at the base, near-upright walls just above it,
  // then a gentle convex taper up to the flat top seal
  // the base opens to the full gusset, the body above holds an even, lightly filled thickness,
  // and the shoulders round off into the top seal (no cone, no balloon)
  const base = 0.66 + 0.34 * (1 - smooth(0, 0.24, v));
  const shoulder = Math.pow(1 - Math.pow(Math.min(v, 1), 3), 0.7);
  const body = (0.015 + GUSSET * base * shoulder) * closeTop;
  // soft film waviness, strongest where the pouch is fullest
  const wave = 0.008 * Math.sin(u * 5.3 + v * 7.1) * Math.sin(v * 11.7 - u * 2.9) * closeTop * (1 - v * 0.6);
  // press-to-close track: two raised ribs across the mouth
  const rib = (c: number) => Math.exp(-Math.pow((v - c) / 0.0055, 2));
  const zip = zipper ? 0.03 * (rib(ZIP_V - 0.011) + rib(ZIP_V + 0.011)) * Math.min(1, open * 3) : 0;
  return FILM + (body + wave) * open + zip;
}

type Point = [x: number, y: number, z: number];

function build(zipper: boolean) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const geo = new THREE.BufferGeometry();

  const grid = (nu: number, nv: number, at: (s: number, t: number) => { p: Point; uv: [number, number] }, flip: boolean, group: number) => {
    const first = pos.length / 3, start = idx.length;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const r = at(i / nu, j / nv);
      pos.push(...r.p); uv.push(...r.uv);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = first + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
    geo.addGroup(start, idx.length - start, group);
  };

  const NU = 56, NV = 150;
  const panel = (side: 1 | -1) => (s: number, t: number) => {
    const u = s * 2 - 1;
    return {
      p: [u * POUCH_W / 2, (t - 0.5) * POUCH_H, side * halfDepth(u, t, zipper)] as Point,
      uv: [side === 1 ? s : 1 - s, t] as [number, number],
    };
  };
  grid(NU, NV, panel(1), false, 0);
  grid(NU, NV, panel(-1), true, 1);
  // bottom gusset: spans front to back and tucks up along its centre fold
  grid(NU, 10, (s, t) => {
    const u = s * 2 - 1, k = t * 2 - 1;
    const tuck = 0.16 * (1 - k * k) * across(u, 0);
    return { p: [u * POUCH_W / 2, -POUCH_H / 2 + tuck, k * halfDepth(u, 0, false)], uv: [s, 0.004] };
  }, false, 2);

  geo.setIndex(idx);
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

const cache = new Map<boolean, THREE.BufferGeometry>();
/** Shared geometry: one for the plain pouch, one with the zipper track. Never dispose these. */
export function pouchGeometry(zipper: boolean) {
  let g = cache.get(zipper);
  if (!g) cache.set(zipper, (g = build(zipper)));
  return g;
}
