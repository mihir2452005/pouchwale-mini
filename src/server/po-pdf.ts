import PDFDocument from "pdfkit";
import type { SheetKey } from "@/lib/po-sheet";
import type { Layer } from "@/lib/production";
import { clean, fontFor, fonts } from "./pdf-pouch";

/**
 * The production order (F-PRD - 14.E, "Production Order - Digital Laminates / Pouches"): one A4 page, landscape.
 * The company's own form, cut down by the owner to what digital printing needs. It only draws what it is given (production.ts).
 */
export type ProductionOrder = { po: string; item: string; printedAt: Date; layers: Layer[]; value: Record<SheetKey, string> };

const PAGE = [841.89, 595.28] as const;
const HEAD = "#D6D4D9", LINE = "#595959", INK = "#000000";
/** x, y, width, height */
type Box = readonly [number, number, number, number];

/** the page inside its margins */
const X = 24, W = 794, END = X + W;
const TOP = 24, TOP_H = 68, STRIP = 104, STRIP_H = 32;
const INFO = 148, BAND_H = 24, INFO_ROW = 40, BIG_ROW = 48, INFO_H = BAND_H + INFO_ROW * 3 + BIG_ROW;
const STORES = INFO + INFO_H + 14, COL_H = 26, STORE_ROW = 41;

/** General information: the label, its value and where it stands; three to a row, `span` takes the next place too. */
const INFO_ROWS: { label: string; key: SheetKey | "item" | "po"; span?: 2 }[][] = [
  [{ label: "Client Name", key: "client", span: 2 }, { label: "Designer", key: "designer" }],
  [{ label: "Item No.", key: "item" }, { label: "Order No", key: "salesNo" }, { label: "Production Order", key: "po" }],
  [{ label: "Order Date", key: "salesDate" }, { label: "A/W App Date", key: "artDate" }, { label: "Pro. Order Date", key: "poDate" }],
];
/** the last row, bold and big: each box's width, its label's width and the size of its letters */
const BIG: { label: string; key: SheetKey; w: number; labelW: number; size: number }[] = [
  { label: "Quantity", key: "quantity", w: W / 3, labelW: 92, size: 20 },
  { label: "Size", key: "size", w: W * 2 / 3 - 124, labelW: 62, size: 15 },
  { label: "Zipper", key: "zipper", w: 124, labelW: 62, size: 10.5 },
];
const PLACE = W / 3, LABEL_W = 92;
/** Stores: heading and width */
const COLUMNS: [string, number][] = [["Layer No", 72], ["Type", 190], ["Microns", 66], ["Width", 78], ["Meters", 78], ["Weight", 74], ["RM Batch Nos.", 186], ["Ready", 50]];

/** Code 39: nine bars and spaces a letter, w = wide. */
const CODE39 = Object.fromEntries("nnnwwnwnn wnnwnnnnw nnwwnnnnw wnwwnnnnn nnnwwnnnw wnnwwnnnn nnwwwnnnn nnnwnnwnw wnnwnnwnn nnwwnnwnn wnnnnwnnw nnwnnwnnw wnwnnwnnn nnnnwwnnw wnnnwwnnn nnwnwwnnn nnnnnwwnw wnnnnwwnn nnwnnwwnn nnnnwwwnn wnnnnnnww nnwnnnnww wnwnnnnwn nnnnwnnww wnnnwnnwn nnwnwnnwn nnnnnnwww wnnnnnwwn nnwnnnwwn nnnnwnwwn wwnnnnnnw nwwnnnnnw wwwnnnnnn nwnnwnnnw wwnnwnnnn nwwnwnnnn nwnnnnwnw wwnnnnwnn nwwnnnwnn nwnwnwnnn nwnwnnnwn nwnnnwnwn nnnwnwnwn nwnnwnwnn"
  .split(" ").map((bars, i) => ["0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%*"[i], bars]));

export async function productionOrderPdf(b: ProductionOrder): Promise<Buffer> {
  const d = new PDFDocument({ size: [...PAGE], margin: 0, info: { Title: `Production order ${b.po} ${b.item}` } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => { d.on("data", (c: Buffer) => chunks.push(c)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject); });
  for (const [k, data] of await fonts()) d.registerFont(k, data);

  /** The form's own plain letters; a name in Hindi or Gujarati, or a letter those don't have, takes the shop's fonts. */
  const face = (s: string, bold: boolean, size: number) => d.font(/^[\x20-\x7e\xa0-\xff\n–—‘’“”•…]*$/.test(s) ? (bold ? "Helvetica-Bold" : "Helvetica") : fontFor(s, bold ? "bold" : "body")).fontSize(size);
  /** One line, its capitals centred on `mid`, made smaller and then cut to stay inside its box. */
  const line = (raw: string, x: number, mid: number, w: number, { bold = false, size = 10.5, align = "left" as "left" | "center" | "right" } = {}) => {
    let s = clean(raw), z = size;
    if (!s) return;
    while (z > 6 && face(s, bold, z).widthOfString(s) > w) z -= 0.2;
    while (s.length > 4 && face(s, bold, z).widthOfString(s) > w) s = `${s.replace(/\.\.\.$/, "").slice(0, -1).trimEnd()}...`;
    const spare = w - face(s, bold, z).widthOfString(s);
    d.fillColor(INK).text(s, x + (align === "center" ? spare / 2 : align === "right" ? spare : 0), mid + z * 0.36, { lineBreak: false, baseline: "alphabetic" });
  };
  const note = (raw: string, [x, y, w, h]: Box, { bold = false, size = 10.5 } = {}) => {
    const s = raw.split("\n").map(clean).filter(Boolean).join("\n");
    if (!s) return;
    let z = size;
    while (z > 5 && face(s, bold, z).heightOfString(s, { width: w }) > h) z -= 0.2;
    const spare = Math.max(0, h - face(s, bold, z).heightOfString(s, { width: w }));
    face(s, bold, z).fillColor(INK).text(s, x, y + spare / 2 + Math.min(z * 0.2, spare / 2), { width: w, height: h, ellipsis: true });
  };
  const barcode = (raw: string, x: number, w: number) => {
    const s = `*${raw.toUpperCase()}*`;
    // an item code with a letter that Code 39 doesn't have is only printed as text
    if ([...s].some(c => !CODE39[c]) || raw.includes("*")) return;
    const units = [...s].reduce((n, c) => n + [...CODE39[c]].reduce((m, k) => m + (k === "w" ? 3 : 1), 1), 0), u = Math.min(1.1, w / units);
    let at = x + (w - units * u) / 2;
    for (const c of s) {
      [...CODE39[c]].forEach((k, i) => { const t = u * (k === "w" ? 3 : 1); if (i % 2 === 0) d.rect(at, TOP + 12, t, TOP_H - 24); at += t; });
      at += u;
    }
    d.fill(INK);
  };

  const v = b.value, rects: Box[] = [], lines: Box[] = [];
  const band = (title: string, y: number) => { d.rect(X, y, W, BAND_H).fill(HEAD); line(title, X, y + BAND_H / 2, W, { bold: true, size: 12.5, align: "center" }); };

  // PO and item number with their barcodes, and the two stores' ticks
  const half = 312;
  for (const [i, [name, no]] of [["PO No.", b.po], ["Item No.", b.item]].entries()) {
    const x = X + i * half;
    rects.push([x, TOP, half, TOP_H]);
    barcode(no, x + 10, 200);
    line(name, x + 216, TOP + 23, 90, { bold: true, size: 14, align: "center" }); line(no, x + 216, TOP + 45, 90, { size: 14, align: "center" });
  }
  for (const [i, name] of ["RM", "Ink"].entries()) {
    const x = X + half * 2 + 14 + i * 80;
    line(name, x, TOP + 13, 26, { bold: true, size: 11 });
    rects.push([x + 27, TOP + 3, 20, 20], [x + 50, TOP + 3, 20, 20]);
  }
  const at = (o: Intl.DateTimeFormatOptions) => b.printedAt.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", ...o });
  line("Print Date & Time :", END - 160, TOP + 45, 160, { bold: true, size: 9.5, align: "right" });
  line(`${at({ day: "2-digit", month: "2-digit", year: "2-digit" })}  ${at({ hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }).toUpperCase().replace(" ", "")}`, END - 160, TOP + 59, 160, { bold: true, size: 9.5, align: "right" });

  const strip = STRIP + STRIP_H / 2, big = { bold: true, size: 11.5 };
  rects.push([X, STRIP, W, STRIP_H]);
  lines.push([X + 150, STRIP, X + 150, STRIP + STRIP_H], [X + 420, STRIP, X + 420, STRIP + STRIP_H]);
  line(`Doc No: ${v.docNo}`, X + 8, strip, 136, big);
  line(`Due Date: ${v.dueDate}`, X + 158, strip, 130, big); line(`Day Commited: ${v.days}`, X + 298, strip, 116, big);
  line("Production Order - Digital Laminates / Pouches", X + 428, strip, W - 436, { bold: true, size: 14.5 });

  band("General Information", INFO);
  rects.push([X, INFO, W, INFO_H]);
  INFO_ROWS.forEach((row, r) => {
    const y = INFO + BAND_H + r * INFO_ROW;
    let place = 0;
    lines.push([X, y, END, y]);
    for (const { label, key, span = 1 } of row) {
      const x = X + place * PLACE;
      if (place) lines.push([x, y, x, y + INFO_ROW]);
      lines.push([x + LABEL_W, y, x + LABEL_W, y + INFO_ROW]);
      line(label, x + 7, y + INFO_ROW / 2, LABEL_W - 11, { bold: true, size: 10 });
      const box: Box = [x + LABEL_W + 7, y + 4, PLACE * span - LABEL_W - 14, INFO_ROW - 8];
      if (key === "client") note(v[key], box);
      else line(key === "item" ? b.item : key === "po" ? b.po : v[key], box[0], y + INFO_ROW / 2, box[2]);
      place += span;
    }
  });

  const bigY = INFO + INFO_H - BIG_ROW;
  lines.push([X, bigY, END, bigY]);
  let bigX = X;
  for (const { label, key, w, labelW, size } of BIG) {
    const bold = key !== "zipper";
    if (bigX > X) lines.push([bigX, bigY, bigX, bigY + BIG_ROW]);
    lines.push([bigX + labelW, bigY, bigX + labelW, bigY + BIG_ROW]);
    line(label, bigX + 7, bigY + BIG_ROW / 2, labelW - 11, { bold: true, size: bold ? 12.5 : 10 });
    note(v[key], [bigX + labelW + 7, bigY + 4, w - labelW - 14, BIG_ROW - 8], { bold, size });
    bigX += w;
  }

  band("Stores", STORES);
  const first = STORES + BAND_H + COL_H;
  rects.push([X, STORES, W, BAND_H + COL_H + STORE_ROW * 4]);
  lines.push([X, STORES + BAND_H, END, STORES + BAND_H]);
  for (let r = 0; r < 4; r++) { lines.push([X, first + r * STORE_ROW, END, first + r * STORE_ROW]); rects.push([END - 39, first + r * STORE_ROW + 12, 28, 17]); }
  let left = X;
  for (const [c, [name, w]] of COLUMNS.entries()) {
    if (c) lines.push([left, STORES + BAND_H, left, first + STORE_ROW * 4]);
    line(name, left + 4, STORES + BAND_H + COL_H / 2, w - 8, { bold: true, size: 10.5, align: "center" });
    b.layers.slice(0, 3).forEach((l, i) => {
      const n = (i + 1) as 1 | 2 | 3, text = [`Layer ${n}`, l.material, String(l.micron ?? ""), v[`w${n}`], v[`m${n}`], v[`kg${n}`], v[`rm${n}`], ""][c];
      line(text, left + 7, first + i * STORE_ROW + STORE_ROW / 2, w - 14, { bold: c === 0, align: c > 1 && c < 6 ? "center" : "left" });
    });
    left += w;
  }

  for (const [x, y, x2, y2] of lines) d.moveTo(x, y).lineTo(x2, y2);
  d.lineWidth(0.7).stroke(LINE);
  for (const [x, y, w, h] of rects) d.rect(x, y, w, h);
  d.lineWidth(1).stroke(INK);
  d.end();
  return done;
}
