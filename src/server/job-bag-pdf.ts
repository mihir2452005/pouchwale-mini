import { layerText, totalMicron, type Layer } from "@/lib/production";
import { GREY, INK, WHITE, YELLOW, clean, pouchSheet } from "./pdf-pouch";

/**
 * The job bag sheet of one production order: one A4 page that travels with the job. Plain black on white so it prints
 * well on any printer, with room to sign off each stage by hand. It only draws what it is given (production.ts).
 */
export type JobBag = {
  company: string; po: string; code: string;
  facts: [label: string, value: string][]; spec: [label: string, value: string][];
  layers: Layer[]; stages: string[];
  /** JPEG pictures of the approved design */
  pictures: Buffer[];
};

const L = 36, R = 559, W = R - L, PAD = 8;

export async function jobBagPdf(b: JobBag): Promise<Buffer> {
  const { d, done, para, paraHeight, line, box, fit } = await pouchSheet({ title: `Job bag PO ${b.po} ${b.code}`, company: b.company, logo: null, tag: "", colors: { background: WHITE, top: WHITE } });
  const cell = (x: number, y: number, w: number, h: number, fill = WHITE) => { d.rect(x, y, w, h).lineWidth(1).fillAndStroke(fill, INK); };
  const title = (s: string, y: number) => { line(s, L, y + 8, W, "bold", 11); return y + 20; };

  // the two numbers everyone looks for
  line("Job bag", L, 48, 200, "head", 24);
  line(b.company, L, 68, 300, "body", 8.5, GREY);
  box(L, 84, W / 2 - 6, 58, 8, YELLOW);
  box(L + W / 2 + 6, 84, W / 2 - 6, 58, 8, YELLOW);
  line("Item code", L + 12, 98, 200, "bold", 8.5);
  line(b.code, L + 12, 121, W / 2 - 30, "head", 28);
  line("Production order", L + W / 2 + 18, 98, 200, "bold", 8.5);
  line(b.po, L + W / 2 + 18, 121, W / 2 - 30, "head", 28);

  let y = 154;
  const quarter = W / b.facts.length;
  b.facts.forEach(([label, value], i) => {
    cell(L + i * quarter, y, quarter, 40);
    line(label, L + i * quarter + PAD, y + 12, quarter - PAD * 2, "bold", 8, GREY);
    // a very long customer name is cut, never squeezed until it can't be read
    let v = clean(value);
    while (v.length > 3 && fit([v], quarter - PAD * 2, "bold", 11) < 7.5) v = `${v.replace(/\.\.\.$/, "").slice(0, -1).trimEnd()}...`;
    line(v, L + i * quarter + PAD, y + 28, quarter - PAD * 2, "bold", 11);
  });

  y = title("What to make", 206);
  for (const [label, value] of b.spec.filter(([, v]) => v)) {
    const h = Math.max(22, Math.min(46, paraHeight(value, W - 120 - PAD * 2, "bold", 10.5) + 9));
    cell(L, y, 120, h); cell(L + 120, y, W - 120, h);
    line(label, L + PAD, y + h / 2, 104, "body", 10);
    d.save().rect(L + 120, y, W - 120, h).clip();
    para(value, L + 120 + PAD, y + 5, W - 120 - PAD * 2, "bold", 10.5);
    d.restore();
    y += h;
  }

  y = title("Layers", y + 12);
  const lw = W / Math.max(b.layers.length, 1);
  b.layers.forEach((l, i) => {
    cell(L + i * lw, y, lw, 44);
    line(`Layer ${i + 1}`, L + i * lw + PAD, y + 13, lw - PAD * 2, "bold", 8, GREY);
    line(layerText(l), L + i * lw + PAD, y + 30, lw - PAD * 2, "bold", 11);
  });
  y += 44;
  const total = totalMicron(b.layers);
  if (total) { line(`${total} micron in all`, L, y + 11, W, "body", 9.5); y += 18; }

  // the sign-off table keeps its place at the foot; the design gets what is left
  const ROW = 25, table = 806 - (b.stages.length + 1) * ROW, top = title("Approved design", y + 10), room = table - 46 - top;
  if (b.pictures.length && room > 40) {
    const pw = (W - (b.pictures.length - 1) * 12) / b.pictures.length;
    b.pictures.forEach((p, i) => {
      try { d.image(p, L + i * (pw + 12), top, { fit: [pw, room], align: "center", valign: "center" }); } catch { /* a damaged picture leaves its place empty */ }
    });
    line("For recognising the job only. Print from the approved artwork file.", L, table - 34, W, "body", 8, GREY);
  } else line("Open the PO in the admin for the approved design.", L, top + 10, W, "body", 10);

  title("Sign-off", table - 21);
  const cols: [string, number][] = [["Stage", 95], ["Done by", 125], ["Date", 85], ["Quantity", 85], ["Notes", W - 390]];
  [cols.map(c => c[0]), ...b.stages.map(s => [s, "", "", "", ""])].forEach((row, r) => {
    let x = L;
    row.forEach((text, i) => {
      cell(x, table + r * ROW, cols[i][1], ROW, r ? WHITE : YELLOW);
      line(text, x + PAD, table + r * ROW + ROW / 2, cols[i][1] - PAD * 2, "bold", 10);
      x += cols[i][1];
    });
  });
  d.end();
  return done;
}
