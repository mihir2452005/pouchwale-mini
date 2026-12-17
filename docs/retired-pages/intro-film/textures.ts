import * as THREE from "three";

/**
 * Canvas-drawn textures for the intro film. Everything is generated in the browser, so there is nothing to download
 * except the official logo. The factory itself carries no signs, labels or machine names: the only lettering in the
 * scene is the customer's artwork, the approval stamp and the Pouchwale logo on the truck.
 */

export const C = { yellow: "#F3E33F", pink: "#FE4587", blue: "#149EDA", orange: "#FF561D", ink: "#111111", white: "#FFFFFF" };

// next/font gives the families generated names, so read them from the CSS variables set on <html>
const family = (cssVar: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim() || fallback;
const display = (px: number) => `900 ${px}px ${family("--font-mada", "Mada")}, sans-serif`;
const body = (px: number) => `800 ${px}px ${family("--font-mulish", "Mulish")}, sans-serif`;

/** small seeded random so the film looks the same on every visit */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function make(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return [c, c.getContext("2d")!] as const;
}
function wrap(c: HTMLCanvasElement, { repeat = false, color = true }: { repeat?: boolean; color?: boolean } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
/** soft blotches: the cheapest believable surface variation */
function blotch(x: CanvasRenderingContext2D, w: number, h: number, n: number, r: [number, number], rgb: string, a: [number, number], rand: () => number) {
  for (let i = 0; i < n; i++) {
    const cx = rand() * w, cy = rand() * h, rr = r[0] + rand() * (r[1] - r[0]);
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rr);
    g.addColorStop(0, `rgba(${rgb},${a[0] + rand() * (a[1] - a[0])})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    x.fillStyle = g;
    // draw tiled so the texture repeats without seams
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
      if (cx + ox + rr < 0 || cx + ox - rr > w || cy + oy + rr < 0 || cy + oy - rr > h) continue;
      x.save(); x.translate(ox, oy); x.fillRect(cx - rr, cy - rr, rr * 2, rr * 2); x.restore();
    }
  }
}

/* ------------------------------------------------------------------ the customer's artwork */

export type Layer = "base" | "band" | "badge" | "type";
export const LAYERS: Layer[] = ["base", "band", "badge", "type"];
/** The sample customer artwork: yellow field, pink band, blue badge, ink type. Layers can be drawn on their own (colour separation). */
function drawArt(x: CanvasRenderingContext2D, ox: number, oy: number, w: number, h: number, only?: Layer) {
  const show = (l: Layer) => !only || only === l;
  x.save();
  x.translate(ox, oy);
  if (show("base")) { x.fillStyle = C.yellow; x.fillRect(0, 0, w, h); }
  if (show("band")) { x.fillStyle = C.pink; x.fillRect(0, h * 0.6, w, h * 0.22); }
  if (show("badge")) {
    x.fillStyle = C.blue;
    x.beginPath(); x.arc(w * 0.78, h * 0.14, w * 0.12, 0, Math.PI * 2); x.fill();
  }
  if (show("type")) {
    x.fillStyle = C.ink; x.textAlign = "center"; x.textBaseline = "alphabetic";
    x.font = display(Math.round(w * 0.2));
    x.fillText("YOUR", w / 2, h * 0.36);
    x.fillText("BRAND", w / 2, h * 0.5);
    x.fillRect(w * 0.18, h * 0.9, w * 0.64, h * 0.012);
  }
  if (!only) {
    x.fillStyle = C.white; x.textAlign = "center";
    x.font = body(Math.round(w * 0.065));
    x.fillText("100% FRESH", w / 2, h * 0.73);
  }
  x.restore();
}
const drawLayers = (x: CanvasRenderingContext2D, ox: number, oy: number, w: number, h: number, upTo: number) => {
  if (upTo >= LAYERS.length) drawArt(x, ox, oy, w, h);
  else for (let k = 0; k < upTo; k++) drawArt(x, ox, oy, w, h, LAYERS[k]);
};

export function artTexture() {
  const [c, x] = make(512, 768);
  drawArt(x, 0, 0, 512, 768);
  return wrap(c);
}

/** proof print on paper: artwork with crop marks on a white sheet */
export function proofTexture() {
  const [c, x] = make(600, 840);
  x.fillStyle = "#f7f6f2"; x.fillRect(0, 0, 600, 840);
  drawArt(x, 120, 150, 360, 540);
  x.strokeStyle = "#222"; x.lineWidth = 2;
  for (const [cx, cy, dx, dy] of [[120, 150, -1, -1], [480, 150, 1, -1], [120, 690, -1, 1], [480, 690, 1, 1]] as const) {
    x.beginPath(); x.moveTo(cx + dx * 14, cy); x.lineTo(cx + dx * 54, cy); x.moveTo(cx, cy + dy * 14); x.lineTo(cx, cy + dy * 54); x.stroke();
  }
  // colour bar along the bottom, as on a real proof
  [C.yellow, C.pink, C.blue, C.ink, C.yellow, C.pink, C.blue, C.ink].forEach((col, i) => { x.fillStyle = col; x.fillRect(150 + i * 38, 740, 34, 24); });
  return wrap(c);
}

/**
 * Printed web: the artwork repeats with registration marks between panels.
 * `layers` = how many colour units the film has passed (1..4), so the print builds up unit by unit.
 */
export function webTexture(layers: number) {
  const [c, x] = make(1024, 384);
  x.fillStyle = "#eef0f0"; x.fillRect(0, 0, 1024, 384);
  for (let i = 0; i < 4; i++) {
    drawLayers(x, i * 256 + 12, 20, 232, 344, layers);
    x.fillStyle = C.ink;
    x.fillRect(i * 256 + 2, 4, 2, 10); x.fillRect(i * 256 - 2, 8, 10, 2);
    x.fillRect(i * 256 + 236, 372, 14, 7); // eye mark for the pouch machine
  }
  return wrap(c, { repeat: true });
}

/** finished flat pouch, seen from the front: artwork, sealed edges, zipper track */
export function flatPouchTexture() {
  const [c, x] = make(512, 768);
  drawArt(x, 0, 0, 512, 768);
  // heat-seal edges: fine knurl pattern
  x.fillStyle = "rgba(255,255,255,0.18)";
  x.fillRect(0, 0, 26, 768); x.fillRect(486, 0, 26, 768); x.fillRect(0, 0, 512, 30);
  x.strokeStyle = "rgba(0,0,0,0.12)"; x.lineWidth = 1;
  for (let y = 0; y < 768; y += 5) { x.beginPath(); x.moveTo(0, y); x.lineTo(26, y + 5); x.moveTo(486, y); x.lineTo(512, y + 5); x.stroke(); }
  // zipper track and tear notch
  x.fillStyle = "rgba(0,0,0,0.28)"; x.fillRect(26, 96, 460, 5); x.fillRect(26, 108, 460, 3);
  x.fillStyle = "rgba(255,255,255,0.35)"; x.fillRect(26, 101, 460, 4);
  return wrap(c);
}

/* ------------------------------------------------------------------ approval */

/** pink rubber-stamp mark left on the paper proof */
export function stampMarkTexture() {
  const [c, x] = make(640, 240);
  x.strokeStyle = C.pink; x.lineWidth = 14;
  x.strokeRect(20, 20, 600, 200);
  x.fillStyle = C.pink; x.font = display(132); x.textAlign = "center";
  x.fillText("APPROVED", 320, 172);
  // worn rubber: knock out a few specks
  const rand = rng(7);
  x.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 520; i++) {
    x.globalAlpha = rand() * 0.8;
    x.fillRect(rand() * 640, rand() * 240, 2 + rand() * 4, 2 + rand() * 3);
  }
  return wrap(c);
}

const roundRect = (x: CanvasRenderingContext2D, a: number, b: number, w: number, h: number, r: number) => {
  x.beginPath(); x.roundRect(a, b, w, h, r); x.fill();
};
const tick = (x: CanvasRenderingContext2D, cx: number, cy: number, s: number, color: string, width: number) => {
  x.strokeStyle = color; x.lineWidth = width; x.lineCap = "round"; x.lineJoin = "round";
  x.beginPath(); x.moveTo(cx - s * 0.5, cy); x.lineTo(cx - s * 0.12, cy + s * 0.38); x.lineTo(cx + s * 0.55, cy - s * 0.4); x.stroke();
};

/** artwork review software, drawn without words: preview, preflight rows ticking off, colour swatches */
export function reviewScreen() {
  const [c, x] = make(1024, 576);
  const t = wrap(c);
  let last = "";
  const draw = (checked: number, approved: boolean) => {
    const key = `${checked}${approved}`;
    if (key === last) return;
    last = key;
    x.fillStyle = "#1b1d21"; x.fillRect(0, 0, 1024, 576);
    x.fillStyle = "#24272c"; x.fillRect(0, 0, 1024, 44); x.fillRect(0, 44, 56, 532);
    x.fillStyle = "#3a3e45";
    for (let i = 0; i < 7; i++) roundRect(x, 14, 64 + i * 48, 28, 28, 6);
    for (let i = 0; i < 5; i++) roundRect(x, 80 + i * 70, 14, 56, 16, 8);
    x.fillStyle = "#2a2d33"; x.fillRect(80, 64, 520, 492);
    drawArt(x, 196, 82, 300, 450);
    x.strokeStyle = "rgba(20,158,218,0.9)"; x.lineWidth = 2; x.setLineDash([8, 6]); x.strokeRect(188, 74, 316, 466); x.setLineDash([]);
    for (let i = 0; i < 4; i++) {
      const y = 84 + i * 74, ok = i < checked;
      x.fillStyle = "#26292f"; roundRect(x, 626, y, 374, 58, 10);
      x.fillStyle = ok ? "#2fbf71" : "#41454d"; x.beginPath(); x.arc(660, y + 29, 16, 0, Math.PI * 2); x.fill();
      if (ok) tick(x, 660, y + 29, 18, "#fff", 4);
      x.fillStyle = ok ? "#8b919b" : "#4b5058"; roundRect(x, 690, y + 18, 180 + (i % 2) * 60, 9, 4); roundRect(x, 690, y + 33, 120, 7, 3);
    }
    [C.yellow, C.pink, C.blue, C.ink].forEach((col, i) => { x.fillStyle = col; roundRect(x, 640 + i * 62, 398, 48, 48, 8); x.strokeStyle = "#555"; x.lineWidth = 1; x.strokeRect(640 + i * 62, 398, 48, 48); });
    x.fillStyle = approved ? "#2fbf71" : "#3a3e45"; roundRect(x, 640, 480, 300, 56, 12);
    if (approved) {
      tick(x, 790, 508, 30, "#fff", 7);
      x.fillStyle = "#2fbf71"; x.beginPath(); x.arc(470, 120, 34, 0, Math.PI * 2); x.fill();
      tick(x, 470, 120, 34, "#fff", 7);
    }
    t.needsUpdate = true;
  };
  draw(0, false);
  return { texture: t, draw };
}

/** machine touch panel: process graphics and trend lines, no words */
export function hmiScreen(variant: "press" | "line" | "engrave") {
  const [c, x] = make(512, 320);
  const rand = rng(variant.length * 31);
  x.fillStyle = "#14202b"; x.fillRect(0, 0, 512, 320);
  x.fillStyle = "#1d2e3d"; x.fillRect(0, 0, 512, 34);
  x.fillStyle = "#2fbf71"; x.beginPath(); x.arc(490, 17, 8, 0, Math.PI * 2); x.fill();
  x.fillStyle = "#3d5368"; for (let i = 0; i < 4; i++) roundRect(x, 12 + i * 64, 10, 52, 14, 6);
  if (variant === "engrave") {
    LAYERS.forEach((l, i) => {
      x.fillStyle = "#fff"; x.fillRect(16 + i * 122, 50, 110, 150);
      x.save(); x.beginPath(); x.rect(16 + i * 122, 50, 110, 150); x.clip();
      drawArt(x, 22 + i * 122, 54, 98, 142, l); x.restore();
    });
  } else {
    // process line: rollers and web
    x.strokeStyle = "#7fa6c4"; x.lineWidth = 3;
    x.beginPath(); x.moveTo(20, 120);
    for (let i = 0; i < (variant === "press" ? 4 : 3); i++) { const px = 90 + i * 110; x.lineTo(px, 120); x.lineTo(px + 20, 70); x.lineTo(px + 70, 70); x.lineTo(px + 90, 120); }
    x.lineTo(492, 120); x.stroke();
    const cols = variant === "press" ? [C.yellow, C.pink, C.blue, "#cfd6dc"] : ["#5fa8d3", "#5fa8d3", "#5fa8d3"];
    cols.forEach((col, i) => { x.fillStyle = col; x.beginPath(); x.arc(100 + i * 110, 132, 14, 0, Math.PI * 2); x.fill(); });
  }
  // trend lines
  x.fillStyle = "#101a23"; x.fillRect(16, 214, 480, 92);
  ["#2fbf71", "#e8b520", "#5fa8d3"].forEach((col, k) => {
    x.strokeStyle = col; x.lineWidth = 2; x.beginPath();
    let y = 250 + k * 14;
    for (let px = 20; px < 492; px += 8) { y += (rand() - 0.5) * 6; y = Math.min(300, Math.max(222, y)); if (px === 20) x.moveTo(px, y); else x.lineTo(px, y); }
    x.stroke();
  });
  return wrap(c);
}

/* ------------------------------------------------------------------ surfaces */

/** epoxy-coated concrete floor, 4 m tile: colour map and roughness map */
export function floorTextures() {
  const rand = rng(11);
  const [c, x] = make(1024, 1024);
  x.fillStyle = "#73787c"; x.fillRect(0, 0, 1024, 1024);
  blotch(x, 1024, 1024, 260, [30, 160], "0,0,0", [0.02, 0.06], rand);
  blotch(x, 1024, 1024, 160, [20, 120], "255,255,255", [0.015, 0.04], rand);
  blotch(x, 1024, 1024, 18, [20, 60], "30,24,18", [0.08, 0.16], rand); // oil spots
  // tyre marks
  x.lineCap = "round";
  for (let i = 0; i < 10; i++) {
    x.strokeStyle = `rgba(20,20,20,${0.04 + rand() * 0.05})`; x.lineWidth = 8 + rand() * 10;
    const y0 = rand() * 1024;
    x.beginPath(); x.moveTo(-20, y0); x.bezierCurveTo(300, y0 + (rand() - 0.5) * 300, 700, y0 + (rand() - 0.5) * 300, 1044, y0 + (rand() - 0.5) * 80); x.stroke();
  }
  // scuffs
  for (let i = 0; i < 260; i++) {
    x.strokeStyle = `rgba(${rand() < 0.5 ? "0,0,0" : "255,255,255"},${0.04 + rand() * 0.08})`; x.lineWidth = 1;
    const sx = rand() * 1024, sy = rand() * 1024, a = rand() * Math.PI, l = 6 + rand() * 40;
    x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + Math.cos(a) * l, sy + Math.sin(a) * l); x.stroke();
  }
  // saw-cut joints every tile
  x.fillStyle = "rgba(0,0,0,0.35)"; x.fillRect(0, 0, 1024, 3); x.fillRect(0, 0, 3, 1024);
  const map = wrap(c, { repeat: true });

  const [r, y] = make(512, 512);
  y.fillStyle = "rgb(105,105,105)"; y.fillRect(0, 0, 512, 512);
  blotch(y, 512, 512, 180, [20, 110], "190,190,190", [0.12, 0.35], rand);
  blotch(y, 512, 512, 80, [20, 80], "40,40,40", [0.1, 0.3], rand);
  const rough = wrap(r, { repeat: true, color: false });
  return { map, rough };
}

/** insulated metal wall panels with vertical ribs */
export function wallTexture() {
  const rand = rng(5);
  const [c, x] = make(512, 512);
  x.fillStyle = "#a9afb4"; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 512; i += 64) {
    x.fillStyle = "rgba(0,0,0,0.22)"; x.fillRect(i, 0, 6, 512);
    x.fillStyle = "rgba(255,255,255,0.18)"; x.fillRect(i + 6, 0, 3, 512);
    x.fillStyle = "rgba(0,0,0,0.06)"; x.fillRect(i + 30, 0, 2, 512);
  }
  blotch(x, 512, 512, 60, [30, 140], "0,0,0", [0.02, 0.06], rand);
  return wrap(c, { repeat: true });
}

/** subtle wear for painted machine surfaces: multiplies the paint colour */
export function grimeTexture() {
  const rand = rng(3);
  const [c, x] = make(512, 512);
  x.fillStyle = "#ffffff"; x.fillRect(0, 0, 512, 512);
  blotch(x, 512, 512, 140, [10, 90], "60,60,60", [0.03, 0.08], rand);
  for (let i = 0; i < 120; i++) {
    x.strokeStyle = `rgba(80,80,80,${0.05 + rand() * 0.08})`; x.lineWidth = 1;
    const sx = rand() * 512, sy = rand() * 512, l = 4 + rand() * 24, a = rand() * Math.PI;
    x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + Math.cos(a) * l, sy + Math.sin(a) * l); x.stroke();
  }
  return wrap(c, { repeat: true });
}

/** corrugated kraft carton: side (with a barcode label and handling symbols) and top (with tape) */
export function cartonTextures() {
  const rand = rng(9);
  const kraft = (x: CanvasRenderingContext2D, w: number, h: number) => {
    x.fillStyle = "#b8895a"; x.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 7) { x.fillStyle = i % 14 ? "rgba(0,0,0,0.035)" : "rgba(255,255,255,0.04)"; x.fillRect(i, 0, 3, h); }
    blotch(x, w, h, 40, [10, 60], "90,60,30", [0.03, 0.08], rand);
    x.strokeStyle = "rgba(70,45,20,0.25)"; x.lineWidth = 4; x.strokeRect(2, 2, w - 4, h - 4);
  };
  const [s, x] = make(512, 384);
  kraft(x, 512, 384);
  // shipping label: lines and a barcode, no readable text
  x.fillStyle = "#f4f2ec"; x.fillRect(46, 150, 170, 120);
  x.fillStyle = "#2a2a2a";
  for (let i = 0; i < 3; i++) x.fillRect(60, 166 + i * 14, 90 + (i % 2) * 40, 6);
  for (let i = 0; i < 34; i++) x.fillRect(60 + i * 4.4, 214, i % 3 ? 2 : 3.4, 40);
  // this-way-up arrows and keep-dry umbrella, printed in black
  x.strokeStyle = "#2a2622"; x.fillStyle = "#2a2622"; x.lineWidth = 6;
  [356, 396].forEach(ax => { x.beginPath(); x.moveTo(ax, 250); x.lineTo(ax, 168); x.moveTo(ax - 14, 184); x.lineTo(ax, 168); x.lineTo(ax + 14, 184); x.stroke(); });
  x.fillRect(340, 258, 72, 6);
  x.beginPath(); x.arc(446, 200, 22, Math.PI, 0); x.fill(); x.fillRect(444, 200, 4, 36);
  const side = wrap(s);

  const [tp, y] = make(512, 384);
  kraft(y, 512, 384);
  y.fillStyle = "rgba(60,40,20,0.35)"; y.fillRect(0, 190, 512, 3);
  y.fillStyle = C.pink; y.fillRect(0, 158, 512, 68);
  y.fillStyle = "rgba(255,255,255,0.14)"; y.fillRect(0, 162, 512, 6);
  const top = wrap(tp);
  return { side, top };
}

/** hi-vis vest: base colour with two retro-reflective bands */
export function vestTextures(base: string) {
  const [c, x] = make(128, 256);
  x.fillStyle = base; x.fillRect(0, 0, 128, 256);
  x.fillStyle = "#c9ced3"; x.fillRect(0, 70, 128, 22); x.fillRect(0, 132, 128, 22);
  const [r, y] = make(64, 128);
  y.fillStyle = "rgb(210,210,210)"; y.fillRect(0, 0, 64, 128);
  y.fillStyle = "rgb(70,70,70)"; y.fillRect(0, 35, 64, 11); y.fillRect(0, 66, 64, 11);
  return { map: wrap(c), rough: wrap(r, { color: false }) };
}

/** end face of a film roll: tightly wound layers */
export function rollEndTexture(tint: string) {
  const rand = rng(17);
  const [c, x] = make(256, 256);
  x.fillStyle = tint; x.fillRect(0, 0, 256, 256);
  for (let r = 128; r > 10; r -= 1.5) {
    x.strokeStyle = `rgba(${rand() < 0.5 ? "0,0,0" : "255,255,255"},${0.03 + rand() * 0.07})`; x.lineWidth = 1;
    x.beginPath(); x.arc(128, 128, r, 0, Math.PI * 2); x.stroke();
  }
  return wrap(c);
}

/** soft round puff for exhaust smoke and dust */
export function puffTexture() {
  const [c, x] = make(128, 128);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,0.55)"); g.addColorStop(0.5, "rgba(255,255,255,0.22)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return wrap(c, { color: false });
}

/** daylight shaft from a high window: bright at the top, fading out toward the floor and the edges */
export function shaftTexture() {
  const [c, x] = make(64, 256);
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "rgba(255,255,255,0.9)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, 64, 256);
  x.globalCompositeOperation = "destination-in";
  const h = x.createLinearGradient(0, 0, 64, 0);
  h.addColorStop(0, "rgba(0,0,0,0)"); h.addColorStop(0.3, "rgba(0,0,0,1)"); h.addColorStop(0.7, "rgba(0,0,0,1)"); h.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = h; x.fillRect(0, 0, 64, 256);
  return wrap(c, { color: false });
}

/** daylight outside the loading door: bright sky over a far boundary line */
export function yardTexture() {
  const [c, x] = make(512, 256);
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#cfe3f2"); g.addColorStop(0.62, "#f4f1e8"); g.addColorStop(0.66, "#9aa08f"); g.addColorStop(1, "#d6d2c6");
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  const rand = rng(21);
  x.fillStyle = "rgba(90,105,80,0.55)";
  for (let i = 0; i < 40; i++) { const cx = rand() * 512, r = 8 + rand() * 18; x.beginPath(); x.arc(cx, 160 - r * 0.4, r, 0, Math.PI * 2); x.fill(); }
  return wrap(c);
}

/** loads an official logo file; resolves to null if it cannot be fetched (the decal is then left off, never re-typeset) */
export function loadLogo(url: string) {
  return new Promise<THREE.Texture | null>(resolve => {
    new THREE.TextureLoader().load(url, t => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      resolve(t);
    }, undefined, () => resolve(null));
  });
}
