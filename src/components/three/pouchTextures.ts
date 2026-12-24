import * as THREE from "three";
import { SEAL } from "./pouchGeometry";

const W = 640, H = 960;
/** the site's sans family, read from the CSS variable next/font sets */
const sans = () => getComputedStyle(document.documentElement).getPropertyValue("--font-mulish").trim() || "sans-serif";
/** the site's headline family (Mada 900) */
const display = () => getComputedStyle(document.documentElement).getPropertyValue("--font-mada").trim() || sans();

/** The "Minimum order 500 pouches" sticker drawn on the sample pouch front. */
let sticker: HTMLImageElement | null = null;
const stickerReady = () => {
  if (typeof Image === "undefined") return Promise.resolve();
  if (!sticker) { sticker = new Image(); sticker.src = "/stickers/min-order.png"; }
  return sticker.decode().catch(() => {});
};

function canvas(draw: (x: CanvasRenderingContext2D) => void, colour = true, wait?: Promise<unknown>) {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d")!;
  draw(x);
  const t = new THREE.CanvasTexture(c);
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  // the web fonts may still be loading on the first draw: draw again once they are in
  Promise.all([document.fonts?.ready, wait]).then(() => { x.save(); draw(x); x.restore(); t.needsUpdate = true; });
  return t;
}

/** Words on the sample pouch, from Admin → Website content → 3D pouch words. */
export type SampleWords = { your: string; brand: string; ribbon: string; line: string; back: string };

/** Font size (px) at which `text` fits `max` px wide, no larger than `size`. */
function fit(x: CanvasRenderingContext2D, text: string, weight: number, size: number, family: string, max: number) {
  x.font = `${weight} ${size}px ${family}`;
  const w = x.measureText(text).width;
  return w > max ? Math.floor((size * max) / w) : size;
}

/** Sample artwork shown until the customer uploads their own: a loud, sticker-style label in the brand colours. */
export const sampleFront = (t: SampleWords) => canvas(x => {
  const ink = "#111111", pink = "#FE4587", yellow = "#F3E33F", white = "#FFFFFF";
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

  // the "Minimum order 500 pouches" sticker, tilted, bottom right
  if (sticker?.complete && sticker.naturalWidth) {
    x.save(); x.translate(466, 788); x.rotate(0.1);
    x.drawImage(sticker, -98, -98, 196, 196);
    x.restore();
  }

  // sparkles and a small product line
  const spark = (cx: number, cy: number, r: number, c: string) => {
    x.fillStyle = c; x.beginPath();
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, d = i % 2 ? r * 0.32 : r; x.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d); }
    x.closePath(); x.fill();
  };
  spark(120, 220, 26, pink); spark(540, 250, 20, ink); spark(96, 520, 16, ink); spark(150, 760, 22, pink);
  x.textAlign = "left"; x.textBaseline = "alphabetic"; x.fillStyle = ink;
  x.font = `800 ${fit(x, t.line, 800, 22, sans(), 270)}px ${sans()}`; x.fillText(t.line, 70, 880);
}, true, stickerReady());

/** Back of the sample pouch: the front's yellow and sunburst, with the blocks a real back panel carries. */
export const sampleBack = (t: SampleWords) => canvas(x => {
  const ink = "#111111", pink = "#FE4587", yellow = "#F3E33F", white = "#FFFFFF";
  const L = 90, R = W - L; // everything sits between these two edges
  x.fillStyle = yellow; x.fillRect(0, 0, W, H);
  x.save(); x.translate(W / 2, 410); x.fillStyle = "#F7EC6E";
  for (let i = 0; i < 24; i++) { x.rotate(Math.PI / 12); x.beginPath(); x.moveTo(0, 0); x.lineTo(-38, -700); x.lineTo(38, -700); x.closePath(); x.fill(); }
  x.restore();

  // the front's name again, smaller
  x.textAlign = "center"; x.textBaseline = "alphabetic"; x.lineJoin = "round";
  x.fillStyle = ink; x.font = `900 ${fit(x, t.your, 900, 46, display(), R - L)}px ${display()}`;
  x.fillText(t.your, W / 2, 222);
  x.font = `900 ${fit(x, t.brand, 900, 92, display(), R - L)}px ${display()}`;
  x.lineWidth = 11; x.strokeStyle = ink;
  x.fillStyle = pink; x.strokeText(t.brand, W / 2 + 6, 308); x.fillText(t.brand, W / 2 + 6, 308);
  x.strokeText(t.brand, W / 2, 302); x.fillStyle = white; x.fillText(t.brand, W / 2, 302);

  // white boxes with an ink outline and a hard shadow, like the ribbon on the front
  const box = (l: number, top: number, w: number, h: number) => {
    x.fillStyle = ink; x.fillRect(l + 8, top + 8, w, h);
    x.fillStyle = white; x.fillRect(l, top, w, h);
  };
  const outline = (l: number, top: number, w: number, h: number) => { x.lineWidth = 5; x.strokeStyle = ink; x.strokeRect(l, top, w, h); };

  // details: a pink heading, then rows of label and value
  box(L, 350, R - L, 310);
  x.fillStyle = pink; x.fillRect(L, 350, R - L, 70);
  outline(L, 350, R - L, 70); outline(L, 350, R - L, 310);
  x.fillStyle = white; x.textBaseline = "middle";
  x.font = `900 ${fit(x, t.back, 900, 42, display(), R - L - 40)}px ${display()}`;
  x.fillText(t.back, W / 2, 388);
  [230, 190, 230, 150, 210].forEach((w, i) => {
    const y = 446 + i * 42;
    x.fillStyle = ink; x.fillRect(L + 28, y, 110, 12);
    x.fillStyle = "#8A8A8A"; x.fillRect(L + 176, y, w, 12);
    if (i < 4) { x.fillStyle = "#DDDDDD"; x.fillRect(L + 28, y + 26, R - L - 56, 2); }
  });

  // barcode on the left, address lines on the right, level with each other
  box(L, 700, 220, 120); outline(L, 700, 220, 120);
  x.fillStyle = ink;
  const bars = [4, 2, 2, 6, 2, 4, 2, 2, 4, 6, 2, 2, 4, 2, 6, 2, 4, 2, 2, 4, 2, 4];
  const gap = (180 - bars.reduce((a, b) => a + b)) / (bars.length - 1);
  bars.reduce((at, w) => { x.fillRect(at, 720, w, 80); return at + w + gap; }, L + 20);
  [200, 200, 160, 200, 120].forEach((w, i) => x.fillRect(R - 200, 702 + i * 26, w, 12));

  x.textAlign = "center"; x.textBaseline = "alphabetic";
  x.font = `800 ${fit(x, t.line, 800, 22, sans(), R - L)}px ${sans()}`; x.fillText(t.line, W / 2, 880);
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
