import * as THREE from "three";
import { SEAL } from "./pouchGeometry";

const W = 640, H = 960;
/** the site's sans family, read from the CSS variable next/font sets */
const sans = () => getComputedStyle(document.documentElement).getPropertyValue("--font-mulish").trim() || "sans-serif";
/** the site's headline family (Mada 900) */
const display = () => getComputedStyle(document.documentElement).getPropertyValue("--font-mada").trim() || sans();

function canvas(draw: (x: CanvasRenderingContext2D) => void, colour = true) {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d")!;
  draw(x);
  const t = new THREE.CanvasTexture(c);
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  // the web fonts may still be loading on the first draw: draw again once they are in
  document.fonts?.ready.then(() => { x.save(); draw(x); x.restore(); t.needsUpdate = true; });
  return t;
}

/** Words on the sample pouch, from Admin → Website content → 3D pouch words. */
export type SampleWords = { your: string; brand: string; ribbon: string; stickerNumber: string; stickerText: string; line: string; back: string };

/** Font size (px) at which `text` fits `max` px wide, no larger than `size`. */
function fit(x: CanvasRenderingContext2D, text: string, weight: number, size: number, family: string, max: number) {
  x.font = `${weight} ${size}px ${family}`;
  const w = x.measureText(text).width;
  return w > max ? Math.floor((size * max) / w) : size;
}

/** Sample artwork shown until the customer uploads their own: a loud, sticker-style label in the brand colours. */
export const sampleFront = (t: SampleWords) => canvas(x => {
  const ink = "#111111", pink = "#FE4587", blue = "#149EDA", yellow = "#F3E33F", white = "#FFFFFF";
  x.fillStyle = yellow; x.fillRect(0, 0, W, H);

  // sunburst behind the name
  x.save(); x.translate(W / 2, 410); x.fillStyle = "#F7EC6E";
  for (let i = 0; i < 24; i++) { x.rotate(Math.PI / 12); x.beginPath(); x.moveTo(0, 0); x.lineTo(-38, -700); x.lineTo(38, -700); x.closePath(); x.fill(); }
  x.restore();

  // the name: ink "YOUR", then a big white "BRAND" with an ink outline and a pink drop
  x.textAlign = "center"; x.textBaseline = "alphabetic"; x.lineJoin = "round";
  x.fillStyle = ink; x.font = `900 ${fit(x, t.your, 900, 92, display(), 540)}px ${display()}`;
  x.fillText(t.your, W / 2, 330);
  x.font = `900 ${fit(x, t.brand, 900, 168, display(), 560)}px ${display()}`;
  x.lineWidth = 16; x.strokeStyle = ink;
  x.fillStyle = pink; x.strokeText(t.brand, W / 2 + 10, 488); x.fillText(t.brand, W / 2 + 10, 488);
  x.strokeText(t.brand, W / 2, 478); x.fillStyle = white; x.fillText(t.brand, W / 2, 478);

  // a tilted ribbon for the artwork line
  x.save(); x.translate(W / 2, 620); x.rotate(-0.06);
  x.fillStyle = ink; x.fillRect(-300 + 8, -46 + 8, 600, 92);
  x.fillStyle = pink; x.fillRect(-300, -46, 600, 92);
  x.lineWidth = 5; x.strokeStyle = ink; x.strokeRect(-300, -46, 600, 92);
  x.fillStyle = white; x.font = `900 ${fit(x, t.ribbon, 900, 44, display(), 560)}px ${display()}`; x.textBaseline = "middle";
  x.fillText(t.ribbon, 0, 4);
  x.restore();

  // round "500 pcs" sticker (the smallest quantity on offer)
  x.save(); x.translate(468, 790); x.rotate(0.22);
  x.fillStyle = ink; x.beginPath(); x.arc(6, 6, 82, 0, Math.PI * 2); x.fill();
  x.fillStyle = blue; x.beginPath(); x.arc(0, 0, 82, 0, Math.PI * 2); x.fill();
  x.lineWidth = 5; x.strokeStyle = ink; x.stroke();
  x.fillStyle = white; x.textBaseline = "middle"; x.textAlign = "center";
  x.font = `900 ${fit(x, t.stickerNumber, 900, 60, display(), 140)}px ${display()}`; x.fillText(t.stickerNumber, 0, -8);
  x.font = `800 ${fit(x, t.stickerText, 800, 22, sans(), 140)}px ${sans()}`; x.fillText(t.stickerText, 0, 36);
  x.restore();

  // sparkles and a small product line
  const spark = (cx: number, cy: number, r: number, c: string) => {
    x.fillStyle = c; x.beginPath();
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, d = i % 2 ? r * 0.32 : r; x.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d); }
    x.closePath(); x.fill();
  };
  spark(120, 220, 26, pink); spark(540, 250, 20, ink); spark(96, 520, 16, ink); spark(150, 760, 22, pink);
  x.textAlign = "left"; x.textBaseline = "alphabetic"; x.fillStyle = ink;
  x.font = `800 ${fit(x, t.line, 800, 22, sans(), 500)}px ${sans()}`; x.fillText(t.line, 70, 880);
});

/** Back of the sample pouch: a plain colour field with the kind of blocks a real back panel carries. */
export const sampleBack = (t: SampleWords) => canvas(x => {
  x.fillStyle = "#FE4587"; x.fillRect(0, 0, W, H);
  x.fillStyle = "#FFFFFF"; x.fillRect(110, 250, 420, 330);
  x.fillStyle = "#111111"; x.textAlign = "left";
  x.font = `800 ${fit(x, t.back, 800, 32, sans(), 360)}px ${sans()}`;
  x.fillText(t.back, 140, 310);
  for (let i = 0; i < 6; i++) x.fillRect(140, 340 + i * 34, i % 3 === 2 ? 240 : 360, 10);
  x.fillStyle = "#F3E33F"; x.fillRect(110, 640, 190, 110);
  x.fillStyle = "#111111";
  for (let i = 0; i < 22; i++) x.fillRect(126 + i * 7.4, 656, i % 3 ? 3 : 5, 78);
});

export const plainBack = () => canvas(x => { x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, W, H); });

/** How the customer has placed their artwork on a panel: scale 1 fills the panel, x/y move it by up to one panel width/height. */
export type ArtLayout = { url: string | null; scale: number; x: number; y: number };

/** A blank panel-sized canvas texture, redrawn with drawArt whenever the layout changes. */
export const artCanvas = () => canvas(() => {});

/** Draw an uploaded image onto a panel texture: cover-fit, then the customer's scale and offset, on white film. */
export function drawArt(t: THREE.CanvasTexture, img: HTMLImageElement, a: ArtLayout) {
  const x = (t.image as HTMLCanvasElement).getContext("2d")!;
  x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, W, H);
  const k = Math.max(W / img.naturalWidth, H / img.naturalHeight) * a.scale;
  const w = img.naturalWidth * k, h = img.naturalHeight * k;
  x.drawImage(img, (W - w) / 2 + a.x * W, (H - h) / 2 - a.y * H, w, h);
  t.needsUpdate = true;
}

/** Heat-seal ribbing along the welded edges, as a bump map shared by both panels. */
export const sealBump = () => canvas(x => {
  x.fillStyle = "#808080"; x.fillRect(0, 0, W, H);
  const side = (SEAL.side / 2) * W, top = SEAL.top * H;
  x.fillStyle = "#b4b4b4";
  for (let y = 0; y < H; y += 9) { x.fillRect(0, y, side, 4); x.fillRect(W - side, y, side, 4); }
  for (let px = 0; px < W; px += 9) x.fillRect(px, 0, 4, top);
}, false);
