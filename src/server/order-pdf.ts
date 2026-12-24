import { readFile } from "node:fs/promises";
import { join } from "node:path";
import PDFDocument from "pdfkit";

/**
 * The order confirmation PDF attached to the "your order is confirmed" email once an order is paid. The page is
 * drawn as a sealed pouch: heat-seal zigzag, hang hole and tear line, with the order inside. It only draws: every
 * word and amount comes in ready to print (see customer-mail.ts), and long orders run on to more pages.
 */

export type OrderPdf = {
  code: string; date: string; paymentId: string;
  name: string; address: string; mobile: string; gstin: string | null;
  items: { name: string; detail: string; pieces: string; designs: string; rate: string; amount: string }[];
  sums: [label: string, value: string][];
  total: string; link: string; company: string;
  /** a PNG or JPEG; the built-in PouchWale wordmark when there is none */
  logo: Buffer | null;
  /** the stamp beside the logo ("Mini"); empty for none */
  tag: string;
  /** #rrggbb: around the pouch, its sealed top, the table heading, and the paid stamp and button */
  colors: { background: string; top: string; table: string; accent: string };
  text: {
    headline: string; stamp: string; orderNo: string; date: string; payment: string; item: string; quantity: string; rate: string; amount: string;
    deliverTo: string; gstin: string; total: string; nextTitle: string; steps: { title: string; body: string }[]; button: string; note: string; page: string;
  };
};

const YELLOW = "#F3E33F", WHITE = "#FFFFFF", INK = "#111111", GREY = "#4A4A4A";
const W = 595.28, H = 841.89;
/** the pouch */
const X = 36, PW = W - 2 * X, TOP = 40, BOTTOM = 806, TEETH = 26, SEAL = 250;
/**
 * The grid everything sits on: one left and one right edge (24 inside the pouch on every side), cards in thirds or
 * halves with the same gutter, and the same padding in every card, so all text starts and ends on shared lines.
 */
const L = 60, R = W - L, CW = R - L, END = BOTTOM - 24, GUTTER = 12, PAD = 12, RADIUS = 10;
const colW = (n: number) => (CW - GUTTER * (n - 1)) / n;
const colX = (n: number, i: number) => L + i * (colW(n) + GUTTER);
/** table columns: Quantity starts on the same line as the amounts under it, Amount ends on their right edge */
const HALF = colX(2, 1), Q = HALF + PAD, AMOUNT = R - PAD, RATE = AMOUNT - 76;
const TABLE_HEAD = 26, ROW = 42, LINE = 18, TOTAL_BAR = 40, BUTTON = 34;

const FONTS = {
  head: "Mada_900Black", body: "Mulish_500Medium", bold: "Mulish_800ExtraBold", black: "Mulish_900Black",
  hindi: "NotoSansDevanagari_700Bold", gujarati: "NotoSansGujarati_700Bold",
};
type Font = keyof typeof FONTS;

let files: Promise<[string, Buffer][]> | null = null;
/** The fonts, read once (they stay the same until the next deploy). */
const fonts = () => (files ??= Promise.all(Object.entries(FONTS).map(async ([k, f]) =>
  [k, await readFile(join(process.cwd(), "assets/pdf", `${f}.ttf`))] as [string, Buffer])).catch(err => { files = null; throw err; }));

/** Names and addresses can be typed in Hindi or Gujarati, which the brand fonts don't have. Emoji are left out. */
const clean = (s: string) => s.replace(/[\p{Extended_Pictographic}\p{Cc}\u200d\ufe0f]/gu, " ").replace(/ {2,}/g, " ").trim();
/** The same for text that may run over several lines: the line breaks typed in the admin are kept. */
const cleanLines = (s: string) => s.split("\n").map(clean).filter(Boolean).join("\n");
const fontFor = (s: string, f: Font): Font => (/[\u0A80-\u0AFF]/.test(s) ? "gujarati" : /[\u0900-\u097F]/.test(s) ? "hindi" : f);

/** How light a colour looks, 0 to 1 (WCAG relative luminance). */
const light = (hex: string) => [1, 3, 5].reduce((sum, at, i) => {
  const v = parseInt(hex.slice(at, at + 2), 16) / 255;
  return sum + (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i];
}, 0);
/** Black or white text, whichever is readable on this colour; large letters may be white on the mid colours too. */
const small = (on: string) => (light(on) > 0.18 ? INK : WHITE);
const big = (on: string) => (light(on) > 0.35 ? INK : WHITE);

export async function orderPdf(o: OrderPdf): Promise<Buffer> {
  const [faces, wordmark] = await Promise.all([fonts(), o.logo ?? readFile(join(process.cwd(), "public/brand/logo-pink.png"))]);
  const d = new PDFDocument({ size: "A4", margin: 0, bufferPages: true, info: { Title: `${o.text.headline} ${o.code}`, Author: o.company } });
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

  const { text: t, colors: c } = o;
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
    const tag = clean(o.tag).toUpperCase();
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

  /* ---------- how tall everything is, to share the space on the page out evenly ---------- */
  const facts = ([[t.orderNo, o.code], [t.date, o.date], [t.payment, o.paymentId]] as const).filter(([a, b]) => a && b);
  const FACTS = facts.length ? 46 : 0;
  const nameW = HALF - L - PAD * 2;
  const rows = o.items.map(it => {
    const name = paraHeight(it.name, nameW, "bold", 11.5), detail = paraHeight(it.detail, nameW, "body", 9);
    return { it, name, text: name + detail, h: Math.max(ROW, name + detail + 14) };
  });
  const halfW = colW(2), inHalf = halfW - PAD * 2;
  const gst = o.gstin ? `${t.gstin} ${o.gstin}` : "";
  const who: [string, Font, number][] = [[o.name, "bold", 11.5], [o.address, "body", 10], [o.mobile, "body", 10], [gst, "body", 10]];
  const cards = Math.max(26 + who.reduce((a, [s, f, z]) => a + paraHeight(s, inHalf, f, z), 0) + PAD - 2, o.sums.length * LINE + 14 + TOTAL_BAR);
  const steps = t.steps.filter(s => s.title || s.body).slice(0, 3);
  const n = Math.max(steps.length, 1), stepW = colW(n) - PAD * 2;
  const stepTitle = (s: { title: string }, i: number) => `${i + 1}. ${s.title.toUpperCase()}`;
  const stepSize = fit(steps.map(stepTitle), stepW, "bold", 9);
  const stepH = steps.length ? 24 + Math.max(...steps.map(s => paraHeight(s.body, stepW, "body", 9))) + PAD - 2 : 0;
  const noteX = t.button ? colX(3, 1) + PAD : L, noteW = R - noteX;
  const noteH = paraHeight(t.note, noteW, "body", 8.5) + paraHeight(o.company, noteW, "bold", 8.5);
  const foot = Math.max(t.button ? BUTTON : 0, noteH);
  const title = t.nextTitle ? 26 : 0;

  const blocks = [FACTS, TABLE_HEAD + rows.reduce((a, r) => a + r.h, 0), cards, title + stepH, foot].filter(Boolean);
  const spare = END - SEAL - blocks.reduce((a, h) => a + h, 0);
  const onePage = spare / blocks.length >= 8;
  // a short order: rows a little taller first, then equal gaps between all the parts, down to the foot of the pouch
  const extraRow = onePage ? Math.min(14, Math.max(0, spare - blocks.length * 20) / rows.length) : 0;
  const gap = onePage ? (spare - extraRow * rows.length) / blocks.length : 16;

  /* ---------- the sealed top: logo, PAID, headline ---------- */
  pouch(SEAL);
  const onTop = small(c.top);
  logo(L, 105, 42);
  if (t.stamp) {
    box(R - 102, 108, 102, 36, 18, c.accent, 4);
    line(t.stamp.toUpperCase(), R - 92, 126, 82, "head", 26, big(c.accent), "center");
  }
  const heads = t.headline.toUpperCase().split("\n").map(clean).filter(Boolean).slice(0, 2);
  const headSize = fit(heads, CW, "head", 47);
  heads.forEach((s, i) => line(s, L, heads.length === 1 ? 198 : 178 + i * 42, CW + 4, "head", headSize, onTop));

  /* ---------- order number, date, payment ---------- */
  let y = SEAL + gap;
  if (facts.length) {
    const k = facts.length;
    box(L, y, CW, FACTS, RADIUS, WHITE);
    const size = fit(facts.map(([, b]) => b), colW(k) - PAD * 2, "bold", 12.5);
    facts.forEach(([a, b], i) => {
      const x = colX(k, i);
      if (i) d.moveTo(x - GUTTER / 2, y).lineTo(x - GUTTER / 2, y + FACTS).lineWidth(2).stroke(INK);
      line(a.toUpperCase(), x + PAD, y + 15, colW(k) - PAD * 2, "bold", 8, GREY);
      line(b, x + PAD, y + 31, colW(k) - PAD * 2, "bold", size);
    });
    y += FACTS + gap;
  }

  const nextPage = () => {
    d.addPage({ size: "A4", margin: 0 });
    pouch(90);
    line(o.code, L, 112, CW / 2, "bold", 11);
    y = 130;
  };

  /* ---------- what was ordered: one card, on each page it runs over ---------- */
  let top = y;
  const head = () => {
    top = y;
    band(L, y, CW, 200, y, y + TABLE_HEAD, c.table);
    const mid = y + TABLE_HEAD / 2, ink = small(c.table);
    line(t.item.toUpperCase(), L + PAD, mid, nameW, "bold", 8.5, ink);
    line(t.quantity.toUpperCase(), Q, mid, 80, "bold", 8.5, ink);
    line(t.rate.toUpperCase(), RATE - 50, mid, 50, "bold", 8.5, ink, "right");
    line(t.amount.toUpperCase(), AMOUNT - 70, mid, 70, "bold", 8.5, ink, "right");
    y += TABLE_HEAD;
  };
  const closeTable = () => d.roundedRect(L, top, CW, y - top, RADIUS).lineWidth(2).stroke(INK);
  const rateSize = fit(o.items.map(i => i.rate), 50, "bold", 10.5), amountSize = fit(o.items.map(i => i.amount), 70, "bold", 10.5);
  head();
  for (const r of rows) {
    const h = r.h + extraRow;
    if (y + h > END) { closeTable(); nextPage(); head(); }
    rule(y);
    const at = y + (h - r.text) / 2;
    para(r.it.name, L + PAD, at, nameW, "bold", 11.5);
    para(r.it.detail, L + PAD, at + r.name, nameW, "body", 9, GREY);
    // the first line of every column is level with the first line of the name
    const first = at + 7.4, second = at + r.name + 5.8;
    line(r.it.pieces, Q, first, RATE - 50 - Q, "bold", 10.5);
    line(r.it.designs, Q, second, AMOUNT - Q, "body", 9, GREY);
    right(r.it.rate, RATE, first, 50, "bold", rateSize);
    right(r.it.amount, AMOUNT, first, 70, "bold", amountSize);
    y += h;
  }
  closeTable();
  y += gap;

  /* ---------- where it goes, and what was paid: two cards of the same height ---------- */
  if (y + cards > END + 0.5) nextPage();
  box(L, y, halfW, cards, RADIUS, WHITE);
  line(t.deliverTo.toUpperCase(), L + PAD, y + 7 + LINE / 2, inHalf, "bold", 8, GREY);
  let ly = y + 26;
  for (const [s, f, z] of who) ly = para(s, L + PAD, ly, inHalf, f, z);

  box(HALF, y, halfW, cards, RADIUS, WHITE);
  const bar = y + cards - TOTAL_BAR;
  band(HALF, y, halfW, cards, bar, y + cards, YELLOW);
  d.roundedRect(HALF, y, halfW, cards, RADIUS).lineWidth(2).stroke(INK);
  rule(bar, HALF, halfW);
  // the lines share the space above the total evenly (beside a very long address they stay together at the top)
  const each = Math.min(LINE + 3, (bar - y - 14) / o.sums.length);
  o.sums.forEach(([a, b], i) => {
    const mid = y + 7 + each * (i + 0.5);
    line(a, Q, mid, 100, "bold", 10.5);
    right(b, AMOUNT, mid, inHalf - 104, "bold", 10.5);
  });
  line(t.total.toUpperCase(), Q, bar + TOTAL_BAR / 2, 84, "bold", 10.5);
  right(o.total, AMOUNT, bar + TOTAL_BAR / 2, inHalf - 90, "black", 22);
  y += cards + gap;

  /* ---------- what happens next ---------- */
  if (y + title + stepH + gap + foot > END + 0.5) nextPage();
  if (title) { line(t.nextTitle.toUpperCase(), L, y + 8, CW, "head", 21); y += title; }
  steps.forEach((s, i) => {
    const x = colX(n, i);
    box(x, y, colW(n), stepH, RADIUS, i === 0 ? YELLOW : WHITE);
    line(stepTitle(s, i), x + PAD, y + 16, stepW, "bold", stepSize);
    para(s.body, x + PAD, y + 24, stepW, "body", 9);
  });
  if (title + stepH) y += stepH + gap;
  if (t.button) {
    const by = y + (foot - BUTTON) / 2;
    box(L, by, colW(3), BUTTON, BUTTON / 2, c.accent, 3);
    line(t.button.toUpperCase(), L + PAD, by + BUTTON / 2, colW(3) - PAD * 2, "bold", 10, small(c.accent), "center");
    d.link(L, by, colW(3), BUTTON, o.link);
  }
  const ny = y + (foot - noteH) / 2;
  para(o.company, noteX, para(t.note, noteX, ny, noteW, "body", 8.5), noteW, "bold", 8.5);

  const { count } = d.bufferedPageRange();
  if (count > 1) for (let i = 0; i < count; i++) {
    d.switchToPage(i);
    line(t.page.replace("{n}", String(i + 1)).replace("{total}", String(count)), R - 120, i ? 112 : 79, 120, "bold", 9, i ? INK : onTop, "right");
  }
  d.end();
  return done;
}
