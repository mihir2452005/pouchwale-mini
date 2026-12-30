import PDFDocument from "pdfkit";
import type { SheetKey } from "@/lib/po-sheet";
import type { Layer } from "@/lib/production";
import { clean, fontFor, fonts } from "./pdf-pouch";

/**
 * The production order in the company's own format (F-PRD - 14.E, "Production Order - Laminates / Pouches"): one A4
 * page, landscape. The places below were measured on that form, which is 907 points wide; the page is scaled to A4.
 * It only draws what it is given (production.ts).
 */
export type ProductionOrder = { po: string; item: string; printedAt: Date; layers: Layer[]; value: Record<SheetKey, string> };

const PAGE = [841.89, 595.28] as const, FORM_W = 907;
const HEAD = "#D6D4D9", LINE = "#595959", INK = "#000000";

/** x, y, width, height */
type Box = readonly [number, number, number, number];
const OUTER: Box[] = [[10, 77.5, 803.3, 459.6], [24.2, 106.4, 438.6, 162.2], [468, 106.2, 339.2, 159.9], [23.5, 276.5, 786.5, 88.1], [23.7, 371.4, 517.8, 86.9], [550.8, 377.8, 235.4, 156.3], [141.8, 79.2, 205.2, 15], [116.8, 469.5, 355.4, 44.5]];
const BANDS: [Box, string, number][] = [
  [[24.2, 106.4, 438.6, 15.4], "General Information", 243.5], [[468, 106.2, 339.2, 16.1], "Other", 637.6], [[23.5, 276.5, 786.5, 16.8], "Stores", 415.8],
  [[23.7, 371.4, 517.8, 17.6], "Printing", 282.5], [[550.8, 377.8, 235.4, 17], "Pouching", 0],
];
/** from x, y to x, y */
const LINES: Box[] = [
  [10, 96.6, 813.3, 96.6],
  // general information
  ...[149.5, 166, 182, 197.2, 212, 226.8, 239.3].map(y => [24.2, y, 462.8, y] as const),
  [76.4, 121.8, 76.4, 239.3], [144.2, 149.5, 144.2, 226.8], [196.5, 149.5, 196.5, 182], [244.4, 149.5, 244.4, 197.2], [307.5, 149.5, 307.5, 182], [347.9, 149.5, 347.9, 197.2],
  [412.9, 149.5, 412.9, 197.2], [237, 197.2, 237, 239.3], [199, 226.8, 199, 239.3],
  // other
  [560.8, 122.3, 560.8, 266.1], [468, 175.4, 807.2, 175.4], [468, 232.2, 807.2, 232.2],
  // stores
  ...[308.5, 321.6, 334.3, 348.6].map(y => [23.5, y, 810, y] as const), ...[91.8, 274.8, 337.2, 409, 481.8, 541, 778.8].map(x => [x, 293.3, x, 364.6] as const),
  // printing
  ...[405.5, 422.7, 439.6].map(y => [23.7, y, 541.5, y] as const),
  [85, 389, 85, 439.6], [112.8, 389, 112.8, 422.7], [158.2, 389, 158.2, 422.7], [296.2, 405.5, 296.2, 458.3], [358.5, 405.5, 358.5, 422.7], [232.8, 422.7, 232.8, 458.3], [101.8, 439.6, 101.8, 458.3], [469.5, 389, 469.5, 458.3], [506.5, 389, 506.5, 458.3],
  // pouching
  ...[414.3, 430.1, 445.3, 461.1, 476.6, 490.3, 505.1, 519.6].map(y => [550.8, y, 786.2, y] as const), [645.2, 394.8, 645.2, 534.1],
];
/** empty boxes, ticked or stamped by hand */
const TICKS: Box[] = [
  ...[10, 27.5, 45.5].flatMap(y => [[614.5, y, 14, 13.2], [633, y, 14, 13.2], [707.5, y, 14, 13.2], [724.8, y, 14, 13.2]] as const),
  [790, 9.4, 14, 13.2], [809.5, 9.4, 14, 13.2], [780.8, 25.9, 115.2, 47], ...[310.1, 323.2, 336.4, 351.2].map(y => [784, y, 22.2, 10] as const), [647.8, 492.4, 24, 10.8],
];
/** text, x, middle, width */
type Text = readonly [string, number, number, number];
const LABELS: Text[] = [
  ["Client Name", 26, 131, 48], ["Item No.", 26, 157.7, 48], ["PI No", 146.4, 157.7, 48], ["Sales Order No", 247.5, 157.7, 58], ["Production Order", 349.4, 157.7, 62],
  ["A/W App Date", 26, 174, 48], ["PI Date", 146.4, 174, 48], ["Sales Order Date", 247.5, 174, 58], ["Pro. Order Date", 349.4, 174, 62],
  ["Designer", 26, 189.6, 48], ["Co Ordinator", 146.4, 189.6, 90], ["Quantity", 349.4, 189.6, 62], ["Marketing", 26, 204.6, 48], ["2nd Web Item No & Name", 146.4, 204.6, 88],
  ["Order Type", 26, 219.4, 48], ["3rd Web Item No & Name", 146.4, 219.4, 88], ["Marker", 26, 233, 48], ["Panel", 209.9, 233, 26], ["Quantity Tolerance :", 26, 247, 74], ["Shade Reference:", 26, 259.5, 74],
  ["Item Remarks", 471.8, 131, 86], ["Sales Remarks", 471.8, 184, 86], ["Production Remarks", 471.8, 241, 86],
  ["Cylinder Teeth", 25.6, 397.3, 58], ["All Colours", 115.6, 397.3, 41], ["AR UPS", 474.3, 397.3, 31], ["No. of colours", 25.6, 414.1, 58], ["Foil Colours", 115.6, 414.1, 41], ["Cylinder Circum", 299, 414.1, 58], ["AR GAP", 474.3, 414.1, 31],
  ["Value Addition 1", 25.6, 431.2, 58], ["Value Addition 2", 235, 431.2, 60], ["AC UPS", 474.3, 431.2, 31], ["Common A/W Codes", 25.6, 449, 75], ["Coating Type", 235, 449, 60], ["AC GAP", 474.3, 449, 31],
  ["Pouch Height", 554, 404.6, 90], ["Pouch Close Width", 554, 422.2, 90], ["Pouch Open Width", 554, 437.7, 90], ["Pouch Style", 554, 453.2, 90], ["Notch", 554, 468.9, 90], ["Sealing Width", 554, 483.5, 90], ["Standing Tools", 554, 497.7, 90], ["Zipper", 554, 512.4, 90], ["Gusset Height", 554, 526.9, 90],
];
const COLUMNS: Text[] = [["Layer No", 24, 300.9, 67.3], ["Type", 91.8, 300.9, 183], ["Microns", 274.8, 300.9, 62.4], ["Width", 337.2, 300.9, 71.8], ["Meters", 409, 300.9, 72.8], ["Weight", 481.8, 300.9, 59.2], ["RM Batch Nos.", 541, 300.9, 237.8], ["Ready", 778.8, 300.9, 31.2]];
const TICK_LABELS: Text[] = [["RM", 590, 16.6, 22], ["Ink", 590, 34.1, 22], ["Foil", 590, 52.1, 22], ["Plate", 676, 16.6, 29], ["Die", 676, 34.1, 29], ["Screen", 676, 52.1, 29], ["LM", 768, 16.6, 19]];
/** values on one line */
const VALUES: [SheetKey, number, number, number][] = [
  ["piNo", 198.5, 157.7, 44], ["salesNo", 309.5, 157.7, 37], ["artDate", 78.8, 174, 63], ["piDate", 198.5, 174, 44], ["salesDate", 309.5, 174, 37], ["poDate", 415.8, 174, 45],
  ["designer", 78.8, 189.6, 63], ["coordinator", 247.5, 189.6, 98], ["quantity", 415.8, 189.6, 45], ["marketing", 78.8, 204.6, 63], ["web2", 239, 204.6, 221], ["orderType", 78.8, 219.4, 63], ["web3", 239, 219.4, 221], ["marker", 78.8, 233, 118], ["panel", 239, 233, 221],
  ["teeth", 87.5, 397.3, 24], ["colours", 162, 397.3, 304], ["arUps", 509, 397.3, 31], ["colourCount", 87.5, 414.1, 24], ["foil", 162, 414.1, 131], ["circum", 361, 414.1, 106], ["arGap", 509, 414.1, 31],
  ["va1", 87.5, 431.2, 142], ["va2", 299, 431.2, 168], ["acUps", 509, 431.2, 31], ["awCodes", 104, 449, 126], ["coating", 299, 449, 168], ["acGap", 509, 449, 31],
  ["height", 648.5, 404.6, 135], ["closeWidth", 648.5, 422.2, 135], ["openWidth", 648.5, 437.7, 135], ["style", 648.5, 453.2, 135], ["notch", 648.5, 468.9, 135], ["sealing", 648.5, 483.5, 135], ["zipper", 648.5, 512.4, 135], ["gusset", 648.5, 526.9, 135],
];
/** values that may run over several lines */
const NOTES: [SheetKey, Box][] = [["client", [78.8, 125, 381, 22]], ["shade", [102.2, 256.5, 358, 10.5]], ["itemRemarks", [564.2, 127, 240, 46]], ["salesRemarks", [564.2, 180, 240, 50]], ["prodRemarks", [564.2, 237, 240, 27]]];

/** Code 39: nine bars and spaces a letter, w = wide. */
const CODE39 = Object.fromEntries("nnnwwnwnn wnnwnnnnw nnwwnnnnw wnwwnnnnn nnnwwnnnw wnnwwnnnn nnwwwnnnn nnnwnnwnw wnnwnnwnn nnwwnnwnn wnnnnwnnw nnwnnwnnw wnwnnwnnn nnnnwwnnw wnnnwwnnn nnwnwwnnn nnnnnwwnw wnnnnwwnn nnwnnwwnn nnnnwwwnn wnnnnnnww nnwnnnnww wnwnnnnwn nnnnwnnww wnnnwnnwn nnwnwnnwn nnnnnnwww wnnnnnwwn nnwnnnwwn nnnnwnwwn wwnnnnnnw nwwnnnnnw wwwnnnnnn nwnnwnnnw wwnnwnnnn nwwnwnnnn nwnnnnwnw wwnnnnwnn nwwnnnwnn nwnwnwnnn nwnwnnnwn nwnnnwnwn nnnwnwnwn nwnnwnwnn"
  .split(" ").map((bars, i) => ["0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%*"[i], bars]));

export async function productionOrderPdf(b: ProductionOrder): Promise<Buffer> {
  const d = new PDFDocument({ size: [...PAGE], margin: 0, info: { Title: `Production order ${b.po} ${b.item}` } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => { d.on("data", (c: Buffer) => chunks.push(c)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject); });
  for (const [k, data] of await fonts()) d.registerFont(k, data);
  d.scale(PAGE[0] / FORM_W);
  d.translate(0, 45);

  /** The form's own plain letters; a name in Hindi or Gujarati, or a letter those don't have, takes the shop's fonts. */
  const face = (s: string, bold: boolean, size: number) => d.font(/^[\x20-\x7e\xa0-\xff\n–—‘’“”•…]*$/.test(s) ? (bold ? "Helvetica-Bold" : "Helvetica") : fontFor(s, bold ? "bold" : "body")).fontSize(size);
  /** One line, its capitals centred on `mid`, made smaller and then cut to stay inside its box. */
  const line = (raw: string, x: number, mid: number, w: number, { bold = false, size = 6.6, align = "left" as "left" | "center" | "right" } = {}) => {
    let s = clean(raw), z = size;
    if (!s) return;
    while (z > 4 && face(s, bold, z).widthOfString(s) > w) z -= 0.2;
    while (s.length > 4 && face(s, bold, z).widthOfString(s) > w) s = `${s.replace(/\.\.\.$/, "").slice(0, -1).trimEnd()}...`;
    const spare = w - face(s, bold, z).widthOfString(s);
    d.fillColor(INK).text(s, x + (align === "center" ? spare / 2 : align === "right" ? spare : 0), mid + z * 0.36, { lineBreak: false, baseline: "alphabetic" });
  };
  const note = (raw: string, [x, y, w, h]: Box) => {
    const s = raw.split("\n").map(clean).filter(Boolean).join("\n");
    if (!s) return;
    let z = 6.6;
    while (z > 3.6 && face(s, false, z).heightOfString(s, { width: w }) > h) z -= 0.2;
    face(s, false, z).fillColor(INK).text(s, x, y, { width: w, height: h, ellipsis: true });
  };
  const barcode = (raw: string, x: number, w: number) => {
    const s = `*${raw.toUpperCase()}*`;
    // an item code with a letter that Code 39 doesn't have is only printed as text
    if ([...s].some(c => !CODE39[c]) || raw.includes("*")) return;
    const units = [...s].reduce((n, c) => n + [...CODE39[c]].reduce((m, k) => m + (k === "w" ? 3 : 1), 1), 0), u = Math.min(1, w / units);
    let at = x + (w - units * u) / 2;
    for (const c of s) {
      [...CODE39[c]].forEach((k, i) => { const t = u * (k === "w" ? 3 : 1); if (i % 2 === 0) d.rect(at, 22, t, 33); at += t; });
      at += u;
    }
    d.fill(INK);
  };

  for (const [[x, y, w, h], title, mid] of BANDS) { d.rect(x, y, w, h).fill(HEAD); line(title, mid ? mid - 100 : 554, y + h / 2, 200, { bold: true, size: 8.2, align: mid ? "center" : "left" }); }
  for (const [x, y, w, h] of OUTER) d.rect(x, y, w, h);
  for (const [x, y, x2, y2] of LINES) d.moveTo(x, y).lineTo(x2, y2);
  d.lineWidth(0.8).stroke(LINE);
  for (const [x, y, w, h] of [[9.5, 13.9, 563.7, 49.5] as const, ...TICKS]) d.rect(x, y, w, h);
  d.moveTo(273.5, 13.9).lineTo(273.5, 63.4).lineWidth(1).stroke(INK);

  barcode(b.po, 22, 170); barcode(b.item, 290, 185);
  line("PO No.", 194, 28, 77, { bold: true, size: 10.6, align: "center" }); line(b.po, 194, 43.5, 77, { size: 10.6, align: "center" });
  line("Item No.", 484, 28, 87, { bold: true, size: 10.6, align: "center" }); line(b.item, 484, 43.5, 87, { size: 10.6, align: "center" });
  for (const [s, x, mid, w] of TICK_LABELS) line(s, x, mid, w, { bold: true, size: 7.3, align: "center" });
  const at = (o: Intl.DateTimeFormatOptions) => b.printedAt.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", ...o });
  line(`Print Date & Time : ${at({ day: "2-digit", month: "2-digit", year: "2-digit" })}  ${at({ hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }).toUpperCase().replace(" ", "")}`, 600, 67, 178, { bold: true, align: "right" });

  const v = b.value;
  line(`Doc No: ${v.docNo}`, 26, 86.7, 113, { bold: true, size: 8.8 });
  line("DueDate:", 144.8, 86.7, 42, { bold: true, size: 8.8 }); line(v.dueDate, 190, 86.7, 56, { bold: true, size: 8.8 });
  line("Day Commited:", 251.8, 86.7, 66, { bold: true, size: 8.8 }); line(v.days, 322, 86.7, 23, { bold: true, size: 8.8 });
  line("Production Order - Laminates / Pouches", 351.5, 86.7, 300, { bold: true, size: 11 });

  for (const [s, x, mid, w] of LABELS) line(s, x, mid, w, { bold: true, size: 6.4 });
  for (const [s, x, mid, w] of COLUMNS) line(s, x + 4, mid, w - 8, { bold: true, size: 7.3, align: "center" });
  for (const [k, x, mid, w] of VALUES) line(v[k], x, mid, w);
  for (const [k, box] of NOTES) note(v[k], box);
  line(b.item, 78.8, 157.7, 63); line(b.po, 415.8, 157.7, 45);
  if (v.tolerance) line(`${v.tolerance} (%)`, 102.2, 247, 90, { size: 7 });

  b.layers.slice(0, 3).forEach((l, i) => {
    const mid = [315.2, 328.1, 341.6][i], n = (i + 1) as 1 | 2 | 3;
    line(`Layer ${n}`, 29.7, mid, 60, { bold: true });
    line(l.material, 98, mid, 174);
    for (const [s, x, w] of [[String(l.micron ?? ""), 277, 58], [v[`w${n}`], 339, 68], [v[`m${n}`], 411, 69], [v[`kg${n}`], 484, 55]] as const) line(s, x, mid, w, { align: "center" });
    line(v[`rm${n}`], 545, mid, 230);
  });
  d.end();
  return done;
}
