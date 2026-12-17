import * as THREE from "three";
import { SEAL } from "./pouchGeometry";

const W = 640, H = 960;
/** the site's sans family, read from the CSS variable next/font sets */
const sans = () => getComputedStyle(document.documentElement).getPropertyValue("--font-mulish").trim() || "sans-serif";

function canvas(draw: (x: CanvasRenderingContext2D) => void, colour = true) {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Sample artwork shown until the customer uploads their own. */
export const sampleFront = () => canvas(x => {
  x.fillStyle = "#F3E33F"; x.fillRect(0, 0, W, H);
  x.fillStyle = "#FE4587"; x.fillRect(0, 560, W, 220);
  x.fillStyle = "#111111"; x.textAlign = "center";
  x.font = `800 108px ${sans()}`;
  x.fillText("YOUR", 320, 300); x.fillText("BRAND", 320, 410);
  x.fillStyle = "#FFFFFF"; x.font = `800 38px ${sans()}`;
  x.fillText("YOUR ARTWORK HERE", 320, 685);
  x.fillStyle = "#111111"; x.font = `800 24px ${sans()}`;
  x.fillText("ILLUSTRATIVE PREVIEW", 320, 860);
});

/** Back of the sample pouch: a plain colour field with the kind of blocks a real back panel carries. */
export const sampleBack = () => canvas(x => {
  x.fillStyle = "#FE4587"; x.fillRect(0, 0, W, H);
  x.fillStyle = "#FFFFFF"; x.fillRect(110, 250, 420, 330);
  x.fillStyle = "#111111"; x.textAlign = "left";
  x.font = `800 32px ${sans()}`;
  x.fillText("YOUR DETAILS", 140, 310);
  for (let i = 0; i < 6; i++) x.fillRect(140, 340 + i * 34, i % 3 === 2 ? 240 : 360, 10);
  x.fillStyle = "#F3E33F"; x.fillRect(110, 640, 190, 110);
  x.fillStyle = "#111111";
  for (let i = 0; i < 22; i++) x.fillRect(126 + i * 7.4, 656, i % 3 ? 3 : 5, 78);
});

export const plainBack = () => canvas(x => { x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, W, H); });

/** Heat-seal ribbing along the welded edges, as a bump map shared by both panels. */
export const sealBump = () => canvas(x => {
  x.fillStyle = "#808080"; x.fillRect(0, 0, W, H);
  const side = (SEAL.side / 2) * W, top = SEAL.top * H;
  x.fillStyle = "#b4b4b4";
  for (let y = 0; y < H; y += 9) { x.fillRect(0, y, side, 4); x.fillRect(W - side, y, side, 4); }
  for (let px = 0; px < W; px += 9) x.fillRect(px, 0, 4, top);
}, false);
