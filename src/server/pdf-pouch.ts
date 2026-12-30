import { readFile } from "node:fs/promises";
import { join } from "node:path";
import PDFDocument from "pdfkit";

/**
 * What the PDFs sent to customers are drawn with (order-pdf.ts, kit-pdf.ts): an A4 page that looks like a sealed pouch
 * (heat-seal zigzag, hang hole and tear line), the brand fonts, and text that fits the space it is given.
 */

export type PouchLook = {
  /** the document's title, and who made it */
  title: string; company: string;
  /** a PNG or JPEG; the built-in PouchWale wordmark when there is none */
  logo: Buffer | null;
  /** the stamp beside the logo ("Mini"); empty for none */
  tag: string;
  /** #rrggbb: around the pouch, and its sealed top */
  colors: { background: string; top: string };
};

export const YELLOW = "#F3E33F", WHITE = "#FFFFFF", INK = "#111111", GREY = "#4A4A4A";
export const W = 595.28, H = 841.89;
/** the pouch */
export const X = 36, PW = W - 2 * X, TOP = 40, BOTTOM = 806, TEETH = 26, SEAL = 250;
/**
 * The grid everything sits on: one left and one right edge (24 inside the pouch on every side), cards in thirds or
 * halves with the same gutter, and the same padding in every card, so all text starts and ends on shared lines.
 */
export const L = 60, R = W - L, CW = R - L, END = BOTTOM - 24, GUTTER = 12, PAD = 12, RADIUS = 10;
export const colW = (n: number) => (CW - GUTTER * (n - 1)) / n;
export const colX = (n: number, i: number) => L + i * (colW(n) + GUTTER);

const FONTS = {
  head: "Mada_900Black", body: "Mulish_500Medium", bold: "Mulish_800ExtraBold", black: "Mulish_900Black",
  hindi: "NotoSansDevanagari_700Bold", gujarati: "NotoSansGujarati_700Bold",
};
export type Font = keyof typeof FONTS;

let files: Promise<[string, Buffer][]> | null = null;
/** The fonts, read once (they stay the same until the next deploy). */
export const fonts = () => (files ??= Promise.all(Object.entries(FONTS).map(async ([k, f]) =>
  [k, await readFile(join(process.cwd(), "assets/pdf", `${f}.ttf`))] as [string, Buffer])).catch(err => { files = null; throw err; }));

/** Names and addresses can be typed in Hindi or Gujarati, which the brand fonts don't have. Emoji are left out. */
export const clean = (s: string) => s.replace(/[\p{Extended_Pictographic}\p{Cc}\u200d\ufe0f]/gu, " ").replace(/ {2,}/g, " ").trim();
/** The same for text that may run over several lines: the line breaks typed in the admin are kept. */
const cleanLines = (s: string) => s.split("\n").map(clean).filter(Boolean).join("\n");
export const fontFor = (s: string, f: Font): Font => (/[\u0A80-\u0AFF]/.test(s) ? "gujarati" : /[\u0900-\u097F]/.test(s) ? "hindi" : f);

/** How light a colour looks, 0 to 1 (WCAG relative luminance). */
const light = (hex: string) => [1, 3, 5].reduce((sum, at, i) => {
  const v = parseInt(hex.slice(at, at + 2), 16) / 255;
  return sum + (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i];
}, 0);
/** Black or white text, whichever is readable on this colour; large letters may be white on the mid colours too. */
export const small = (on: string) => (light(on) > 0.18 ? INK : WHITE);
export const big = (on: string) => (light(on) > 0.35 ? INK : WHITE);

export async function pouchSheet(look: PouchLook) {
  const [faces, wordmark] = await Promise.all([fonts(), look.logo ?? readFile(join(process.cwd(), "public/brand/logo-pink.png"))]);
  const d = new PDFDocument({ size: "A4", margin: 0, bufferPages: true, info: { Title: look.title, Author: look.company } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    d.on("data", (c: Buffer) => chunks.push(c)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject);
  });
  for (const [k, data] of faces) d.registerFont(k, data);

  const face = (s: string, f: Font, size: number) => d.font(fontFor(s, f)).fontSize(size);
  /** The metrics of the font in use, for one point of size (pdfkit keeps them per 1000). */
  const metrics = () => {
    const f = (d as unknown as { _font: { ascender: number; capHeight: number; font: { unitsPerEm: number; layout(s: string): { glyphs: { bbox: { minX: number } }[] } } } })._font;
    return { up: f.ascender / 1000, cap: (f.capHeight || 700) / 1000, bearing: (s: string) => (f.font.layout(s).glyphs[0]?.bbox.minX ?? 0) / f.font.unitsPerEm };
  };
  /** Wrapped text; answers where it ends. */
  const para = (raw: string, x: number, y: number, w: number, f: Font, size: number, color = INK) => {
    const s = cleanLines(raw);
    if (!s) return y;
    face(s, f, size).fillColor(color).text(s, x, y, { width: w, lineGap: 1.5 });
    return d.y;
  };
  const paraHeight = (raw: string, w: number, f: Font, size: number) => {
    const s = cleanLines(raw);
    return s ? face(s, f, size).heightOfString(s, { width: w, lineGap: 1.5 }) : 0;
  };
  /** The largest size, up to `size`, at which every one of these fits its width: texts in a row stay the same size. */
  const fit = (texts: string[], w: number, f: Font, size: number) => {
    let z = size;
    for (const s of texts.map(clean)) while (s && z > 5 && face(s, f, z).widthOfString(s) > w) z -= 0.25;
    return z;
  };
  /** One line in a space `w` wide, made smaller if needed. The middle of its capitals is exactly at `mid`. */
  const line = (raw: string, x: number, mid: number, w: number, f: Font, size: number, color = INK, align: "left" | "right" | "center" = "left") => {
    const s = clean(raw);
    if (!s) return;
    const z = fit([s], w, f, size);
    const m = (face(s, f, z), metrics());
    // big headlines: the ink of the first letter, not the space before it, starts on the edge
    const at = align === "left" ? x - (f === "head" ? m.bearing(s) * z : 0) : x + (w - d.widthOfString(s)) / (align === "right" ? 1 : 2);
    d.fillColor(color).text(s, at, mid + (m.cap / 2 - m.up) * z, { lineBreak: false });
  };
  const right = (s: string, edge: number, mid: number, w: number, f: Font, size: number) => line(s, edge - w, mid, w, f, size, INK, "right");
  const box = (x: number, y: number, w: number, h: number, r: number, fill: string, shadow = 0) => {
    if (shadow) d.roundedRect(x + shadow, y + shadow, w, h, r).fill(INK);
    d.roundedRect(x, y, w, h, r).lineWidth(2).fillAndStroke(fill, INK);
  };
  const rule = (y: number, x = L, w = CW, thick = 2) => d.moveTo(x, y).lineTo(x + w, y).lineWidth(thick).stroke(INK);
  /** Fills a band of a rounded card without spilling over its corners. */
  const band = (x: number, y: number, w: number, h: number, from: number, to: number, fill: string) => {
    d.save().roundedRect(x, y, w, h, RADIUS).clip();
    d.rect(x, from, w, to - from).fill(fill);
    d.restore();
  };

  const c = look.colors;
  const tooth = PW / TEETH;
  const zigzag = (y: number, dx: number, up: boolean, back: boolean) => {
    for (let i = 0; i < TEETH; i++) {
      const at = (n: number) => X + dx + tooth * (back ? TEETH - n : n);
      d.lineTo(at(i + 0.5), y + (up ? -9 : 9)).lineTo(at(i + 1), y);
    }
  };
  const outline = (off = 0) => {
    d.moveTo(X + off, TOP + off); zigzag(TOP + off, off, true, false);
    d.lineTo(X + off + PW, BOTTOM + off); zigzag(BOTTOM + off, off, false, true);
    return d.closePath();
  };
  /** An empty pouch; `seal` is where the coloured top ends. */
  const pouch = (seal: number) => {
    d.rect(0, 0, W, H).fill(c.background);
    outline(8).fill(INK);
    outline().fill(WHITE);
    d.moveTo(X, TOP); zigzag(TOP, 0, true, false);
    d.lineTo(X + PW, seal).lineTo(X, seal).closePath().fill(c.top);
    d.roundedRect(W / 2 - 35.5, 56, 71, 17, 8.5).lineWidth(3).fillAndStroke(c.background, INK);
    d.moveTo(X, 90).lineTo(X + PW, 90).lineWidth(3).dash(9, { space: 6 }).stroke(INK).undash();
    if (seal > 90) rule(seal, X, PW, 3);
    outline().lineWidth(3).stroke(INK);
  };

  /** The Pouchwale Mini logo as on the shop: the wordmark with the stamp just over the foot of its H. */
  const logo = (x: number, y: number, h: number) => {
    const img = (d as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(wordmark);
    const scale = Math.min(h / img.height, 150 / img.width);
    const w = img.width * scale;
    d.image(wordmark, x, y, { width: w });
    const tag = clean(look.tag).toUpperCase();
    if (!tag) return;
    // the proportions of src/components/ui/Logo.tsx: 130 units = the wordmark's height
    const unit = (img.height * scale) / 130, u = unit * 0.85, z = Math.min(39.7, 165 / tag.length) * u, gap = z * 0.06;
    const cx = x + w - 2 * unit, cy = y + 82 * unit;
    d.save().rotate(-20, { origin: [cx, cy] });
    d.roundedRect(cx - 81.8 * u, cy - 26.6 * u, 175.4 * u, 65 * u, 32.5 * u).fill(INK);
    d.roundedRect(cx - 85.8 * u, cy - 30.6 * u, 171.6 * u, 61.2 * u, 30.6 * u).lineWidth(3.8 * u).fillAndStroke(YELLOW, INK);
    const text = face(tag, "bold", z).widthOfString(tag, { characterSpacing: gap }) - gap, m = metrics();
    d.fillColor(INK).text(tag, cx - text / 2, cy + 1.5 * u + (m.cap / 2 - m.up) * z, { lineBreak: false, characterSpacing: gap });
    d.restore();
  };

  return { d, done, para, paraHeight, fit, line, right, box, rule, band, pouch, logo };
}
