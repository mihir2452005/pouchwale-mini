/**
 * Turns any uploaded artwork file into pictures the 3D pouch can wear, entirely in the browser
 * (nothing is uploaded to preview it), and works out which part is the FRONT and which the BACK.
 *
 * How the layout is read (automatically; the customer can always correct it with cutArtwork options):
 *  - a 2-page document (PDF, AI): page 1 is the front, page 2 the back
 *  - one image or page showing two pouches/panels — with a gap between them, touching, or one above the other,
 *    on white, coloured or gradient backgrounds: the two are found and split; left (or top) is the front, unless the
 *    page labels them "Front"/"Back"
 *  - one pouch on a plain background, or a panel with titles around it: trimmed to the pouch
 *  - a full-bleed design or a logo: used as it is
 *
 * File types:
 *  - images (PNG, JPG, WebP, GIF, AVIF, BMP, ICO, SVG; HEIC where the browser can decode it): drawn directly
 *  - PDF and Illustrator (.ai is saved PDF-compatible by default): rendered with PDF.js
 *  - Photoshop (.psd / .psb): the flattened image saved inside the file, or its thumbnail
 *  - TIFF: decoded with UTIF
 *  - EPS: the TIFF preview that most EPS files carry
 *  - anything else (CorelDRAW, Word, ZIP …): still accepted; the pouch shows a labelled "file received" panel
 */

const W = 640, H = 960; // the "file received" panel uses the pouch's front-panel proportions
const MAX = 2048; // longest side we rasterise at

type Rect = { x: number; y: number; w: number; h: number };
/** A rendered page plus any "front"/"back" words found on it (positions in canvas pixels). */
type Sheet = { canvas: HTMLCanvasElement; labels: { side: "front" | "back"; x: number; y: number }[] };

/** How to cut a file into pouch sides. `cut` is where the split line sits, as a fraction along `axis`. */
export type CutOptions = { split: boolean; cut: number; axis: "x" | "y"; swap: boolean };
/** The two pouches as found (front-to-be first), used while the split line stays where we put it. */
type Found = { cut: number; axis: "x" | "y"; boxes: [Rect, Rect] };

/** A file that has been read and analysed, ready to be cut into sides (again and again, as the customer adjusts). */
export type Artwork = {
  /** the first page / the image (or the "file received" panel) */
  canvas: HTMLCanvasElement;
  /** the second page of a 2-page document, which becomes the back when split */
  page2: HTMLCanvasElement | null;
  /** false for the "file received" panel: nothing to adjust */
  exact: boolean;
  kind: string;
  /** what we worked out on our own */
  auto: CutOptions;
  found: Found | null;
};

const ext = (name: string) => name.toLowerCase().split(".").pop() ?? "";

const IMAGE_EXT = ["png", "jpg", "jpeg", "jfif", "pjpeg", "webp", "gif", "avif", "bmp", "ico", "svg", "heic", "heif", "apng"];

function blank(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}

/** Copy a drawable onto a canvas (white behind transparent parts, longest side capped). */
function toCanvas(src: CanvasImageSource, sw: number, sh: number) {
  const k = Math.min(1, MAX / Math.max(sw, sh));
  const c = blank(sw * k, sh * k);
  const x = c.getContext("2d")!;
  x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, c.width, c.height);
  x.imageSmoothingQuality = "high";
  x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

const blobUrl = (c: HTMLCanvasElement) => new Promise<string>((ok, fail) =>
  c.toBlob(b => (b ? ok(URL.createObjectURL(b)) : fail(new Error("Could not draw the artwork"))), "image/png"));

function crop(c: HTMLCanvasElement, r: Rect) {
  const x = Math.max(0, Math.round(r.x)), y = Math.max(0, Math.round(r.y));
  const w = Math.min(c.width - x, Math.round(r.w)), h = Math.min(c.height - y, Math.round(r.h));
  const out = blank(w, h);
  out.getContext("2d")!.drawImage(c, x, y, w, h, 0, 0, out.width, out.height);
  return out;
}

/* ---------- looking at a picture ---------- */

type Blob2 = Rect & { area: number };
type Look = {
  /** analysis scale: small pixels → canvas pixels is 1 / k */
  k: number; w: number; h: number;
  /** share of the picture that is background reached from the edges */
  bgShare: number;
  /** 1 where there is design (not background) */
  fg: Uint8Array;
  /** which sizeable piece each pixel belongs to (index + 1 into blobs), 0 for background and small bits like letters */
  label: Int32Array;
  /** brightness, for finding edges */
  lum: Float32Array;
  /** sizeable separate pieces of design, biggest first */
  blobs: Blob2[];
  /** for plain sheets: 1 where the colour differs clearly from the page colour; null when the edges are not one colour */
  ink: Uint8Array | null;
};

/**
 * Separate design from background. The background is whatever can be reached from the picture's edges through
 * gently changing colour — so white, grey, coloured and gradient backgrounds and soft shadows all count — while
 * the pouches stop the fill at their outlines.
 */
function look(c: HTMLCanvasElement): Look {
  const k = Math.min(1, 360 / Math.max(c.width, c.height));
  const w = Math.max(1, Math.round(c.width * k)), h = Math.max(1, Math.round(c.height * k)), n = w * h;
  const small = blank(w, h);
  const sx = small.getContext("2d", { willReadFrequently: true })!;
  sx.drawImage(c, 0, 0, w, h);
  const px = sx.getImageData(0, 0, w, h).data;

  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  const diff = (a: number, b: number) =>
    Math.max(Math.abs(px[a * 4] - px[b * 4]), Math.abs(px[a * 4 + 1] - px[b * 4 + 1]), Math.abs(px[a * 4 + 2] - px[b * 4 + 2]));

  // flood the background in from every edge pixel; each filled pixel remembers which edge colour it came from,
  // so a slow gradient is followed but the fill cannot creep into a pouch of a different colour
  const bg = new Uint8Array(n), seed = new Int32Array(n), queue = new Int32Array(n);
  let head = 0, tail = 0;
  const start = (i: number) => { if (!bg[i]) { bg[i] = 1; seed[i] = i; queue[tail++] = i; } };
  const edge: number[] = [];
  for (let x = 0; x < w; x++) { start(x); start((h - 1) * w + x); edge.push(x, (h - 1) * w + x); }
  for (let y = 0; y < h; y++) { start(y * w); start(y * w + w - 1); edge.push(y * w, y * w + w - 1); }
  while (head < tail) {
    const i = queue[head++], x = i % w, y = (i / w) | 0;
    const near = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
    for (const j of near) {
      if (j < 0 || bg[j]) continue;
      if (diff(i, j) <= 14 && diff(seed[i], j) <= 56) { bg[j] = 1; seed[j] = seed[i]; queue[tail++] = j; }
    }
  }
  const fg = new Uint8Array(n);
  let bgCount = 0;
  for (let i = 0; i < n; i++) { if (bg[i]) bgCount++; else fg[i] = 1; }

  // separate pieces of design (letters of a caption are tiny pieces and are left out)
  const seen = new Uint8Array(n), label = new Int32Array(n), blobs: Blob2[] = [];
  for (let s = 0; s < n; s++) {
    if (!fg[s] || seen[s]) continue;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    head = 0; tail = 0; queue[tail++] = s; seen[s] = 1;
    while (head < tail) {
      const i = queue[head++], x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      const near = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of near) if (j >= 0 && fg[j] && !seen[j]) { seen[j] = 1; queue[tail++] = j; }
    }
    if (tail < n * 0.015) continue;
    blobs.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area: tail });
    for (let q = 0; q < tail; q++) label[queue[q]] = blobs.length;
  }
  // biggest first (labels are renumbered to match)
  const order = blobs.map((b, i) => i).sort((a, b) => blobs[b].area - blobs[a].area);
  const rank = new Int32Array(blobs.length + 1);
  order.forEach((old, r) => { rank[old + 1] = r + 1; });
  for (let i = 0; i < n; i++) if (label[i]) label[i] = rank[label[i]];
  const sorted = order.map(i => blobs[i]);

  // plain sheets (one page colour all round): a simple "differs from the paper" mask, which finds panels even when
  // their insides are mostly paper-coloured
  const paper = [0, 1, 2].map(ch => { const v = edge.map(i => px[i * 4 + ch]).sort((a, b) => a - b); return v[v.length >> 1]; });
  const off = (i: number) => Math.max(Math.abs(px[i * 4] - paper[0]), Math.abs(px[i * 4 + 1] - paper[1]), Math.abs(px[i * 4 + 2] - paper[2]));
  let ink: Uint8Array | null = null;
  if (edge.filter(i => off(i) > 40).length / edge.length <= 0.25) {
    ink = new Uint8Array(n);
    for (let i = 0; i < n; i++) ink[i] = off(i) > 40 ? 1 : 0;
  }
  return { k, w, h, bgShare: bgCount / n, fg, label, lum, blobs: sorted, ink };
}

const tallness = (r: Rect) => r.h / r.w;
/** Pouches and pouch panels are taller than wide (a little squat or slim is fine). */
const pouchShaped = (r: Rect, min = 0.95) => tallness(r) > min && tallness(r) < 3.2;
const filled = (b: Blob2) => b.area / (b.w * b.h);
const similar = (a: Rect, b: Rect) => Math.min(a.w * a.h, b.w * b.h) / Math.max(a.w * a.h, b.w * b.h) > 0.4;
const toFull = (L: Look, r: Rect, pad = 2): Rect => {
  const x = Math.max(0, r.x - pad), y = Math.max(0, r.y - pad);
  const x2 = Math.min(L.w, r.x + r.w + pad), y2 = Math.min(L.h, r.y + r.h + pad);
  return { x: x / L.k, y: y / L.k, w: (x2 - x) / L.k, h: (y2 - y) / L.k };
};

/** Runs of values at or above `min`, joining gaps of up to `gap`. */
function runs(vals: number[], min: number, gap: number) {
  const out: [number, number][] = [];
  let start = -1, last = -1;
  vals.forEach((v, i) => {
    if (v < min) return;
    if (start < 0) start = i;
    else if (i - last > gap + 1) { out.push([start, last]); start = i; }
    last = i;
  });
  if (start >= 0) out.push([start, last]);
  return out;
}
const longest = (r: [number, number][]) => r.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];

/** Bounding box of mask pixels inside a region (small-scale coordinates), or null. */
function boxOf(L: Look, test: (i: number) => boolean, r: Rect): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    if (!test(y * L.w + x)) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

type Split = { axis: "x" | "y"; cut: number; boxes: [Rect, Rect] };

/** Plain sheets: two panels with an empty gutter of paper between them (works even when panels are mostly white inside). */
function byGutter(L: Look): Split | null {
  const { ink, w, h } = L;
  if (!ink) return null;
  const colInk = (y0: number, y1: number, x: number) => { let s = 0; for (let y = y0; y <= y1; y++) s += ink[y * w + x]; return s; };
  const rowInk = (x0: number, x1: number, y: number) => { let s = 0; for (let x = x0; x <= x1; x++) s += ink[y * w + x]; return s; };
  // a panel inside columns x0..x1: its longest stretch of rows (a title above is a separate stretch), then its width there
  const measure = (x0: number, x1: number): Rect | null => {
    if (x1 - x0 + 1 < w * 0.08) return null;
    const ys = longest(runs(Array.from({ length: h }, (_, y) => rowInk(x0, x1, y)), Math.max(2, (x1 - x0 + 1) * 0.03), 6));
    if (!ys || ys[1] - ys[0] + 1 < h * 0.25) return null;
    const xs = longest(runs(Array.from({ length: x1 - x0 + 1 }, (_, i) => colInk(ys[0], ys[1], x0 + i)), Math.max(2, (ys[1] - ys[0] + 1) * 0.03), 2));
    if (!xs || xs[1] - xs[0] + 1 < w * 0.08) return null;
    return { x: x0 + xs[0], y: ys[0], w: xs[1] - xs[0] + 1, h: ys[1] - ys[0] + 1 };
  };
  const panels = runs(Array.from({ length: w }, (_, x) => colInk(0, h - 1, x)), Math.max(3, h * 0.03), 1)
    .map(([a, b]) => measure(a, b)).filter((r): r is Rect => !!r)
    .sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 2).sort((a, b) => a.x - b.x);
  if (panels.length < 2) return null;
  const [a, b] = panels;
  if (!pouchShaped(a, 1.05) || !pouchShaped(b, 1.05) || !similar(a, b)) return null;
  return { axis: "x", cut: (a.x + a.w + b.x) / 2 / w, boxes: [a, b] };
}

/** Two separate pouches on any background, side by side or one above the other. */
function byPieces(L: Look): Split | null {
  const [a, b] = L.blobs;
  if (!a || !b || b.area / a.area < 0.3 || !pouchShaped(a) || !pouchShaped(b) || !similar(a, b)) return null;
  const [l, r] = a.x <= b.x ? [a, b] : [b, a];
  const [t, d] = a.y <= b.y ? [a, b] : [b, a];
  if (r.x >= l.x + l.w * 0.75) return { axis: "x", cut: (l.x + l.w + r.x) / 2 / L.w, boxes: [l, r] };
  if (d.y >= t.y + t.h * 0.75) return { axis: "y", cut: (t.y + t.h + d.y) / 2 / L.h, boxes: [t, d] };
  return null;
}

/**
 * One wide piece made of two pouches that touch or overlap. The seam shows up as one or more of:
 * a dip in how much design each column holds, a notch or step in the outline (rounded corners, different heights),
 * or a long vertical edge (the pouch edge or its shadow).
 */
function bySeam(L: Look): Split | null {
  const a = L.blobs[0];
  if (!a || a.w / a.h < 0.85 || a.area < L.w * L.h * 0.08) return null;
  const n = a.w, cols: { fill: number; top: number; bot: number; edge: number }[] = [];
  for (let x = a.x; x < a.x + n; x++) {
    let fill = 0, top = -1, bot = -1, edge = 0;
    for (let y = a.y; y < a.y + a.h; y++) {
      const i = y * L.w + x;
      if (L.label[i] !== 1) continue;
      fill++; if (top < 0) top = y; bot = y;
      if (x >= 3 && x < L.w - 3 && Math.abs(L.lum[i + 3] - L.lum[i - 3]) > 16) edge++;
    }
    cols.push({ fill: fill / a.h, top: top < 0 ? a.y + a.h : top, bot: bot < 0 ? a.y : bot, edge: edge / a.h });
  }
  const mid = cols.map((_, i) => i).filter(i => i >= n * 0.28 && i <= n * 0.72);
  if (!mid.length) return null;
  const median = (vals: number[]) => [...vals].sort((p, q) => p - q)[vals.length >> 1];
  const fillMed = median(mid.map(i => cols[i].fill)), edgeMed = median(mid.map(i => cols[i].edge));
  const d = Math.max(2, Math.round(n * 0.04));
  let best = -1, score = 0;
  for (const i of mid) {
    const win = cols.slice(Math.max(0, i - d), Math.min(n, i + d + 1));
    const avgFill = (cols[Math.max(0, i - 1)].fill + cols[i].fill + cols[Math.min(n - 1, i + 1)].fill) / 3;
    const dip = fillMed ? 1 - avgFill / fillMed : 0;
    const notch = (cols[i].top - Math.min(...win.map(c => c.top)) + Math.max(...win.map(c => c.bot)) - cols[i].bot) / a.h;
    const line = Math.max(...cols.slice(Math.max(0, i - 1), i + 2).map(c => c.edge));
    const s = Math.max(
      dip >= 0.15 ? 1 + dip : 0,
      notch >= 0.018 ? 0.9 + notch * 4 : 0,
      line >= 0.4 && line >= edgeMed * 1.8 ? line : 0,
    );
    if (s > score) { score = s; best = i; }
  }
  if (best < 0) return null;
  const x = a.x + best;
  const left = boxOf(L, i => L.label[i] === 1, { x: a.x, y: a.y, w: x - a.x, h: a.h });
  const right = boxOf(L, i => L.label[i] === 1, { x, y: a.y, w: a.x + n - x, h: a.h });
  if (!left || !right || !pouchShaped(left) || !pouchShaped(right) || Math.min(left.w, right.w) / Math.max(left.w, right.w) < 0.5) return null;
  return { axis: "x", cut: x / L.w, boxes: [left, right] };
}

/** Where to cut a picture into front and back, if it shows both; boxes are in full-size canvas pixels. */
function findSplit(c: HTMLCanvasElement): { axis: "x" | "y"; cut: number; boxes: [Rect, Rect] } | null {
  const L = look(c);
  if (L.bgShare < 0.04) return null; // a full-bleed design: nothing around it, so it is one side
  const s = byGutter(L) ?? byPieces(L) ?? bySeam(L);
  return s && { ...s, boxes: [toFull(L, s.boxes[0]), toFull(L, s.boxes[1])] };
}

/** The part of a picture worth putting on a pouch side: the pouch itself when it sits on a background, else all of it. */
function trim(c: HTMLCanvasElement): HTMLCanvasElement {
  const L = look(c);
  const [a] = L.blobs;
  if (!a || L.bgShare < 0.04) return c;
  // a clearly pouch-shaped, solid piece is a pouch or a panel: trim to it. A logo or a round badge on white
  // is left as it is, so it is not blown up to fill the whole side.
  const others = L.blobs.slice(1).reduce((s, b) => s + b.area, 0);
  const solid = filled(a) > 0.6 || (filled(a) > 0.4 && others > 0);
  if (!pouchShaped(a, 1.15) || !solid) return c;
  const r = toFull(L, a);
  return r.w * r.h > c.width * c.height * 0.92 ? c : crop(c, r);
}

/** One half of a split picture, trimmed to the pouch inside it (using the whole picture, so the cut edge is not mistaken for background). */
function trimPart(c: HTMLCanvasElement, part: Rect): HTMLCanvasElement {
  const L = look(c);
  const r = { x: Math.round(part.x * L.k), y: Math.round(part.y * L.k), w: Math.round(part.w * L.k), h: Math.round(part.h * L.k) };
  r.w = Math.min(L.w - r.x, r.w); r.h = Math.min(L.h - r.y, r.h);
  const box = boxOf(L, i => L.label[i] > 0, r);
  return crop(c, box && box.w * box.h > r.w * r.h * 0.1 ? toFull(L, box) : part);
}

/* ---------- reading each kind of file into sheets ---------- */

function loadImage(file: Blob) {
  return new Promise<HTMLImageElement>((ok, fail) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); fail(new Error("Image could not be decoded")); };
    img.src = url;
  });
}

const sheet = (canvas: HTMLCanvasElement): Sheet => ({ canvas, labels: [] });

async function fromImage(file: Blob): Promise<Sheet[]> {
  const img = await loadImage(file);
  // SVGs without a width/height report 0; give them a sensible box
  return [sheet(toCanvas(img, img.naturalWidth || 1000, img.naturalHeight || 1000))];
}

/** First two pages, each with the positions of any "front" / "back" words printed on it. */
async function fromPdf(file: File): Promise<Sheet[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"; // copied from pdfjs-dist on install (see package.json)
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const out: Sheet[] = [];
    for (let n = 1; n <= Math.min(2, doc.numPages); n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(4, MAX / Math.max(base.width, base.height)) });
      const c = blank(viewport.width, viewport.height);
      const x = c.getContext("2d")!;
      x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, c.width, c.height);
      await page.render({ canvas: c, canvasContext: x, viewport }).promise;

      // short words like "FRONT", "Back view", "Front panel" mark which panel is which
      const labels: Sheet["labels"] = [];
      const text = await page.getTextContent();
      for (const item of text.items) {
        if (!("str" in item) || !("transform" in item)) continue;
        const m = /^(front|back)(\s+(side|view|panel))?$/.exec(item.str.trim().toLowerCase());
        if (!m) continue;
        const [vx, vy] = viewport.convertToViewportPoint(item.transform[4] + (item.width ?? 0) / 2, item.transform[5]);
        labels.push({ side: m[1] as "front" | "back", x: vx, y: vy });
      }
      out.push({ canvas: c, labels });
    }
    return out;
  } finally {
    void task.destroy();
  }
}

async function fromPsd(file: File): Promise<Sheet[]> {
  const { readPsd } = await import("ag-psd");
  const psd = readPsd(await file.arrayBuffer(), { skipLayerImageData: true, skipThumbnail: false });
  const flat = psd.canvas ?? psd.imageResources?.thumbnail;
  if (!flat) throw new Error("No flattened image saved in this PSD");
  return [sheet(toCanvas(flat, flat.width, flat.height))];
}

async function tiffCanvas(buffer: ArrayBuffer) {
  const UTIF = (await import("utif2")).default;
  const ifds = UTIF.decode(buffer);
  // the largest image in the file is the artwork (small ones are thumbnails)
  const ifd = ifds.reduce((a, b) => ((b.width ?? 0) * (b.height ?? 0) > (a.width ?? 0) * (a.height ?? 0) ? b : a), ifds[0]);
  UTIF.decodeImage(buffer, ifd);
  const w = ifd.width as number, h = ifd.height as number;
  if (!w || !h) throw new Error("Empty TIFF");
  const c = blank(w, h);
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(UTIF.toRGBA8(ifd)), w, h), 0, 0);
  return toCanvas(c, w, h);
}

async function fromTiff(file: File): Promise<Sheet[]> {
  return [sheet(await tiffCanvas(await file.arrayBuffer()))];
}

/** EPS: binary EPS files start with C5 D0 D3 C6 and point at an embedded TIFF preview. */
async function fromEps(file: File): Promise<Sheet[]> {
  const buf = await file.arrayBuffer();
  const v = new DataView(buf);
  if (v.getUint32(0, false) !== 0xc5d0d3c6) throw new Error("This EPS has no preview");
  const at = v.getUint32(20, true), len = v.getUint32(24, true);
  if (!at || !len) throw new Error("This EPS has no TIFF preview");
  return [sheet(await tiffCanvas(buf.slice(at, at + len)))];
}

/** Words drawn on artwork panels, from Admin → Website content → 3D pouch words. */
export type ArtworkWords = {
  received: string; receivedLine1: string; receivedLine2: string; fileWord: string;
  kindImage: string; kindIllustrator: string; kindPdf: string; kindPhotoshop: string; kindTiff: string; kindEps: string; kindSvg: string;
};
const WORDS: ArtworkWords = {
  received: "FILE RECEIVED", receivedLine1: "Our artwork team will open it", receivedLine2: "and send you a proof.", fileWord: "FILE",
  kindImage: "Image", kindIllustrator: "Illustrator", kindPdf: "PDF", kindPhotoshop: "Photoshop", kindTiff: "TIFF", kindEps: "EPS", kindSvg: "SVG",
};

/** For files no browser can draw: a clear panel that says the file arrived and who will look at it. */
async function receivedPanel(file: File, w: ArtworkWords) {
  const c = blank(W, H);
  const x = c.getContext("2d")!;
  const font = getComputedStyle(document.documentElement).getPropertyValue("--font-mulish").trim() || "sans-serif";
  x.fillStyle = "#FAF1A6"; x.fillRect(0, 0, W, H);
  x.fillStyle = "#FFFFFF"; x.strokeStyle = "#111111"; x.lineWidth = 6;
  x.beginPath(); x.roundRect(170, 200, 300, 380, 24); x.fill(); x.stroke();
  x.fillStyle = "#FE4587"; x.beginPath(); x.roundRect(210, 420, 220, 90, 16); x.fill(); x.stroke();
  x.fillStyle = "#FFFFFF"; x.textAlign = "center"; x.font = `800 52px ${font}`;
  x.fillText(`.${ext(file.name).slice(0, 5).toUpperCase() || w.fileWord}`, 320, 482);
  x.fillStyle = "#111111"; x.font = `800 40px ${font}`;
  x.fillText(w.received, 320, 680);
  x.font = `700 26px ${font}`;
  const name = file.name.length > 30 ? `${file.name.slice(0, 27)}…` : file.name;
  x.fillText(name, 320, 730);
  x.font = `700 24px ${font}`;
  x.fillText(w.receivedLine1, 320, 800);
  x.fillText(w.receivedLine2, 320, 834);
  return c;
}

/* ---------- front / back ---------- */

const ONE_SIDE: CutOptions = { split: false, cut: 0.5, axis: "x", swap: false };

/** Read and analyse any file. Never throws: files no browser can draw become the "file received" panel. */
export async function readArtwork(file: File, w: ArtworkWords = WORDS): Promise<Artwork> {
  const e = ext(file.name);
  const isImage = file.type.startsWith("image/") && !/tiff|photoshop|psd|postscript/.test(file.type);
  let kind = w.kindImage, read: () => Promise<Sheet[]> = () => fromImage(file); // some files are images without a telling name
  if (e === "pdf" || e === "ai" || file.type === "application/pdf") { kind = e === "ai" ? w.kindIllustrator : w.kindPdf; read = () => fromPdf(file); }
  else if (e === "psd" || e === "psb") { kind = w.kindPhotoshop; read = () => fromPsd(file); }
  else if (e === "tif" || e === "tiff") { kind = w.kindTiff; read = () => fromTiff(file); }
  else if (e === "eps" || e === "eps2" || e === "epsf") { kind = w.kindEps; read = () => fromEps(file); }
  else if (isImage || IMAGE_EXT.includes(e)) kind = e === "svg" ? w.kindSvg : w.kindImage;

  let sheets: Sheet[];
  try { sheets = await read(); } catch {
    return { canvas: await receivedPanel(file, w), page2: null, exact: false, kind: e ? e.toUpperCase() : w.fileWord, auto: ONE_SIDE, found: null };
  }
  const [first, second] = sheets;
  if (second) return { canvas: first.canvas, page2: second.canvas, exact: true, kind, auto: { ...ONE_SIDE, split: true }, found: null };

  const found = findSplit(first.canvas);
  if (!found) return { canvas: first.canvas, page2: null, exact: true, kind, auto: ONE_SIDE, found: null };
  // the page's own "Front" / "Back" labels win over left-to-right (or top-to-bottom) order
  const at = (l: Sheet["labels"][number]) => (found.axis === "x" ? l.x / first.canvas.width : l.y / first.canvas.height);
  const back = first.labels.find(l => l.side === "back"), front = first.labels.find(l => l.side === "front");
  const swap = !!((back && at(back) < found.cut) || (front && at(front) > found.cut));
  return { canvas: first.canvas, page2: null, exact: true, kind, auto: { split: true, cut: found.cut, axis: found.axis, swap }, found };
}

/** Pictures for the two sides (object URLs). `back` is null when the file is used as one side. */
export async function cutArtwork(a: Artwork, o: CutOptions): Promise<{ front: string; back: string | null }> {
  if (!a.exact) return { front: await blobUrl(a.canvas), back: null };
  if (!o.split) return { front: await blobUrl(trim(a.canvas)), back: null };
  let one: HTMLCanvasElement, two: HTMLCanvasElement;
  if (a.page2) { one = trim(a.canvas); two = trim(a.page2); }
  else if (a.found && o.axis === a.found.axis && Math.abs(o.cut - a.found.cut) < 0.002) {
    // the split line is where we found it: use the two pouches exactly as found
    one = crop(a.canvas, a.found.boxes[0]); two = crop(a.canvas, a.found.boxes[1]);
  } else {
    const c = a.canvas, cut = Math.min(0.9, Math.max(0.1, o.cut));
    const [p, q]: Rect[] = o.axis === "x"
      ? [{ x: 0, y: 0, w: c.width * cut, h: c.height }, { x: c.width * cut, y: 0, w: c.width * (1 - cut), h: c.height }]
      : [{ x: 0, y: 0, w: c.width, h: c.height * cut }, { x: 0, y: c.height * cut, w: c.width, h: c.height * (1 - cut) }];
    one = trimPart(c, p); two = trimPart(c, q);
  }
  const [f, b] = o.swap ? [two, one] : [one, two];
  const [front, back] = await Promise.all([blobUrl(f), blobUrl(b)]);
  return { front, back };
}
