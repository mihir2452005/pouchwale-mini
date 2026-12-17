import * as THREE from "three";

/**
 * Low-detail pouch for the intro film only (it draws hundreds of them, six material slots each).
 * The site's product model lives in components/three/pouchGeometry.ts.
 */
const BASE = { w: 160, h: 240, g: 90 };
const UNIT = 3.1 / BASE.h;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const halfDepth = (u: number, v: number) => {
  const gusset = (BASE.g * UNIT) / 2;
  const profile = 0.025 + gusset * (1 - smooth(0.12, 0.9, v));
  const seal = v > 0.92 ? 0.012 : profile;
  const side = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(u), 6)));
  return Math.max(0.01, seal * (0.25 + 0.75 * side));
};

export function buildPouchGeometry() {
  const w = BASE.w * UNIT, h = BASE.h * UNIT;
  const g = new THREE.BoxGeometry(w, h, 1, 40, 60, 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const u = x / (w / 2), v = (y + h / 2) / h;
    p.setZ(i, Math.sign(z) * halfDepth(u, v) * (Math.abs(z) * 2));
  }
  g.computeVertexNormals();
  return g;
}
