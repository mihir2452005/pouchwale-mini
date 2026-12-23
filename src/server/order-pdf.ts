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
  text: {
    headline: string; stamp: string; orderNo: string; date: string; payment: string; item: string; quantity: string; rate: string; amount: string;
    deliverTo: string; gstin: string; total: string; nextTitle: string; steps: { title: string; body: string }[]; button: string; note: string; page: string;
  };
};

const YELLOW = "#F3E33F", PINK = "#FE4587", BLUE = "#149EDA", WHITE = "#FFFFFF", INK = "#111111", GREY = "#4A4A4A";
const W = 595.28, H = 841.89;
/** the pouch, and the column its contents sit in */
const X = 36, PW = W - 2 * X, TOP = 40, BOTTOM = 806, TEETH = 26;
const L = 60, CW = W - 2 * L, END = 792;

const FONTS = {
  head: "Mada_900Black", body: "Mulish_500Medium", bold: "Mulish_800ExtraBold", black: "Mulish_900Black",
  hindi: "NotoSansDevanagari_700Bold", gujarati: "NotoSansGujarati_700Bold",
};
type Font = keyof typeof FONTS;
type Opts = PDFKit.Mixins.TextOptions;

let files: Promise<[string, Buffer][]> | null = null;
/** The fonts, read once (they stay the same until the next deploy). */
const fonts = () => (files ??= Promise.all(Object.entries(FONTS).map(async ([k, f]) =>
  [k, await readFile(join(process.cwd(), "assets/pdf", `${f}.ttf`))] as [string, Buffer])).catch(err => { files = null; throw err; }));

/** Names and addresses can be typed in Hindi or Gujarati, which the brand fonts don't have. Emoji are left out. */
const clean = (s: string) => s.replace(/[\p{Extended_Pictographic}\p{Cc}\u200d\ufe0f]/gu, " ").replace(/ {2,}/g, " ").trim();
const fontFor = (s: string, f: Font): Font => (/[\u0A80-\u0AFF]/.test(s) ? "gujarati" : /[\u0900-\u097F]/.test(s) ? "hindi" : f);

export async function orderPdf(o: OrderPdf): Promise<Buffer> {
  const [faces, wordmark] = await Promise.all([fonts(), o.logo ?? readFile(join(process.cwd(), "public/brand/logo-pink.png"))]);
  const d = new PDFDocument({ size: "A4", margin: 0, bufferPages: true, info: { Title: `${o.text.headline} ${o.code}`, Author: o.company } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    d.on("data", (c: Buffer) => chunks.push(c)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject);
  });
  for (const [k, data] of faces) d.registerFont(k, data);

  const face = (s: string, f: Font, size: number) => d.font(fontFor(s, f)).fontSize(size);
  /** Wrapped text; answers where it ends. */
  const para = (raw: string, x: number, y: number, w: number, f: Font, size: number, color = INK) => {
    const s = clean(raw);
    if (!s) return y;
    face(s, f, size).fillColor(color).text(s, x, y, { width: w, lineGap: 1.5 });
    return d.y;
  };
  const paraHeight = (raw: string, w: number, f: Font, size: number) => {
    const s = clean(raw);
    return s ? face(s, f, size).heightOfString(s, { width: w, lineGap: 1.5 }) : 0;
  };
  /** One line, made smaller when it is too wide. `mid` is the middle of the capitals, so sizes line up. */
  const line = (raw: string, x: number, mid: number, w: number, f: Font, size: number, color = INK, align: Opts["align"] = "left") => {
    const s = clean(raw);
    if (!s) return;
    let z = size;
    while (z > 5 && face(s, f, z).widthOfString(s) > w) z -= 0.5;
    const at = align === "left" ? x : x + (w - d.widthOfString(s)) / (align === "right" ? 1 : 2);
    d.fillColor(color).text(s, at, mid - z * 0.64, { lineBreak: false });
  };
  const box = (x: number, y: number, w: number, h: number, r: number, fill: string, shadow = 0) => {
    if (shadow) d.roundedRect(x + shadow, y + shadow, w, h, r).fill(INK);
    d.roundedRect(x, y, w, h, r).lineWidth(2).fillAndStroke(fill, INK);
  };
  const rule = (y: number, x = L, w = CW, thick = 2) => d.moveTo(x, y).lineTo(x + w, y).lineWidth(thick).stroke(INK);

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
  /** An empty pouch; `seal` is where the yellow top ends. */
  const pouch = (seal: number) => {
    d.rect(0, 0, W, H).fill(BLUE);
    outline(8).fill(INK);
    outline().fill(WHITE);
    d.moveTo(X, TOP); zigzag(TOP, 0, true, false);
    d.lineTo(X + PW, seal).lineTo(X, seal).closePath().fill(YELLOW);
    d.roundedRect(W / 2 - 35.5, 56, 71, 17, 8.5).lineWidth(3).fillAndStroke(BLUE, INK);
    d.moveTo(X, 90).lineTo(X + PW, 90).lineWidth(3).dash(9, { space: 6 }).stroke(INK).undash();
    if (seal > 90) rule(seal, X, PW, 3);
    outline().lineWidth(3).stroke(INK);
  };

  /** The Pouchwale Mini logo as on the shop: the wordmark with the tilted stamp tucked in under its H. */
  const logo = (x: number, y: number, h: number) => {
    const img = (d as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(wordmark);
    const scale = Math.min(h / img.height, 150 / img.width);
    const w = img.width * scale, bottom = y + img.height * scale;
    d.image(wordmark, x, y, { width: w });
    const tag = clean(o.tag).toUpperCase();
    if (!tag) return;
    const z = h * 0.33;
    const tw = face(tag, "bold", z).widthOfString(tag, { characterSpacing: z * 0.06 }) + z * 1.35, th = z * 1.75;
    const tx = x + w - h * 0.36, ty = bottom - th;
    d.save().rotate(-6, { origin: [tx + tw / 2, ty + th / 2] });
    box(tx, ty, tw, th, th / 2, YELLOW, 2);
    face(tag, "bold", z).fillColor(INK).text(tag, tx + z * 0.7, ty + th / 2 - z * 0.63, { lineBreak: false, characterSpacing: z * 0.06 });
    d.restore();
  };

  const { text: t } = o;
  const label = (s: string, x: number, y: number, w: number) => line(s.toUpperCase(), x, y, w, "bold", 8, GREY);

  /* ---------- the sealed top: logo, PAID, headline ---------- */
  pouch(250);
  logo(L, 104, 42);
  if (t.stamp) {
    box(434, 108, 102, 36, 18, PINK, 4);
    line(t.stamp.toUpperCase(), 442, 126, 86, "head", 26, WHITE, "center");
  }
  const heads = t.headline.toUpperCase().split("\n").map(clean).filter(Boolean).slice(0, 2);
  heads.forEach((s, i) => line(s, L - 2, heads.length === 1 ? 197 : 177 + i * 41, CW, "head", 47));

  [[t.orderNo, o.code], [t.date, o.date], [t.payment, o.paymentId]].forEach(([a, b], i) => {
    label(a, L + i * 162, 271, 150);
    line(b, L + i * 162, 287, 151, "bold", 12.5);
  });

  /* ---------- what was ordered ---------- */
  const cQty = L + CW - 214, cRate = L + CW - 134, cAmount = L + CW - 82;
  let y = 312;
  const head = () => {
    d.rect(L, y, CW, 24).fill(BLUE);
    line(t.item.toUpperCase(), L + 12, y + 12, 200, "bold", 9);
    line(t.quantity.toUpperCase(), cQty, y + 12, 76, "bold", 9);
    line(t.rate.toUpperCase(), cRate, y + 12, 48, "bold", 9, INK, "right");
    line(t.amount.toUpperCase(), cAmount, y + 12, 70, "bold", 9, INK, "right");
    y += 24;
  };
  const nextPage = () => {
    d.addPage({ size: "A4", margin: 0 });
    pouch(90);
    line(o.code, L, 112, CW, "bold", 11);
    y = 130;
  };
  head();
  const nameW = cQty - L - 24;
  for (const it of o.items) {
    const nameH = paraHeight(it.name, nameW, "bold", 11.5);
    const h = Math.max(48, nameH + paraHeight(it.detail, nameW, "body", 9) + 20);
    if (y + h > END) { nextPage(); head(); }
    para(it.name, L + 12, y + 10, nameW, "bold", 11.5);
    para(it.detail, L + 12, y + 10 + nameH, nameW, "body", 9, GREY);
    line(it.pieces, cQty, y + 18, 80, "bold", 10.5);
    line(it.designs, cQty, y + 33, 128, "body", 9, GREY);
    line(it.rate, cRate, y + 18, 48, "bold", 10.5, INK, "right");
    line(it.amount, cAmount, y + 18, 70, "bold", 10.5, INK, "right");
    y += h;
    rule(y);
  }

  /* ---------- where it goes, and what was paid ---------- */
  const leftW = 212, rightX = 301, rightW = 234;
  const gst = o.gstin ? `${t.gstin} ${o.gstin}` : "";
  const leftH = 16 + paraHeight(o.name, leftW, "bold", 12) + paraHeight(o.address, leftW, "body", 10.5) + paraHeight(o.mobile, leftW, "body", 10.5) + paraHeight(gst, leftW, "body", 10.5);
  const sumsH = o.sums.length * 19 + 52;
  const stepW = (CW - 22) / 3;
  const stepH = Math.max(60, ...t.steps.map((s, i) => paraHeight(`${i + 1}. ${s.title.toUpperCase()}`, stepW - 20, "bold", 8.8) + paraHeight(s.body, stepW - 20, "body", 9) + 22));
  const nextH = (t.nextTitle ? 28 : 0) + (t.steps.length ? stepH + 14 : 0) + 38;
  if (y + 14 + Math.max(leftH, sumsH) > END) nextPage();
  y += 14;
  label(t.deliverTo, L, y + 5, leftW);
  let ly = para(o.name, L, y + 14, leftW, "bold", 12);
  ly = para(o.address, L, ly, leftW, "body", 10.5);
  ly = para(o.mobile, L, ly, leftW, "body", 10.5);
  para(gst, L, ly, leftW, "body", 10.5);
  let ry = y + 7;
  for (const [a, b] of o.sums) {
    line(a, rightX + 14, ry, 100, "bold", 10.5);
    line(b, rightX + 114, ry, rightW - 126, "bold", 10.5, INK, "right");
    ry += 19;
  }
  box(rightX, ry - 5, rightW, 42, 12, YELLOW, 5);
  line(t.total.toUpperCase(), rightX + 14, ry + 16, 82, "bold", 11);
  line(o.total, rightX + 98, ry + 16, rightW - 110, "black", 23, INK, "right");
  y += Math.max(leftH, sumsH) + 14;

  /* ---------- what happens next: at the foot of the page when there is room ---------- */
  if (y + nextH > END) nextPage();
  else y = Math.max(y, Math.min(604, END - nextH));
  if (t.nextTitle) { line(t.nextTitle.toUpperCase(), L, y + 11, CW, "head", 22); y += 28; }
  if (t.steps.length) {
    t.steps.slice(0, 3).forEach((s, i) => {
      const x = L + i * (stepW + 11);
      box(x, y, stepW, stepH, 12, i === 0 ? YELLOW : WHITE);
      para(s.body, x + 10, para(`${i + 1}. ${s.title.toUpperCase()}`, x + 10, y + 10, stepW - 20, "bold", 8.8) + 2, stepW - 20, "body", 9);
    });
    y += stepH + 14;
  }
  if (t.button) {
    box(L, y, 170, 30, 15, PINK, 4);
    line(t.button.toUpperCase(), L + 12, y + 15, 146, "bold", 10, INK, "center");
    d.link(L, y, 170, 30, o.link);
  }
  const nx = t.button ? 252 : L;
  para(o.company, nx, para(t.note, nx, y, L + CW - nx, "body", 8.5), L + CW - nx, "bold", 8.5);

  const { count } = d.bufferedPageRange();
  if (count > 1) for (let i = 0; i < count; i++) {
    d.switchToPage(i);
    line(t.page.replace("{n}", String(i + 1)).replace("{total}", String(count)), L + CW - 120, i ? 112 : 81, 120, "bold", 9, INK, "right");
  }
  d.end();
  return done;
}
