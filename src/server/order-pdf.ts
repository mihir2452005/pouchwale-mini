import { CW, END, GREY, GUTTER, INK, L, PAD, R, RADIUS, SEAL, WHITE, YELLOW, big, clean, colW, colX, pouchSheet, small, type Font } from "./pdf-pouch";

/**
 * The order confirmation PDF attached to the "your order is confirmed" email once an order is paid. The page is
 * drawn as a sealed pouch (see pdf-pouch.ts) with the order inside. It only draws: every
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

/** table columns: Quantity starts on the same line as the amounts under it, Amount ends on their right edge */
const HALF = colX(2, 1), Q = HALF + PAD, AMOUNT = R - PAD, RATE = AMOUNT - 76;
const TABLE_HEAD = 26, ROW = 42, LINE = 18, TOTAL_BAR = 40, BUTTON = 34;

export async function orderPdf(o: OrderPdf): Promise<Buffer> {
  const { text: t, colors: c } = o;
  const { d, done, para, paraHeight, fit, line, right, box, rule, band, pouch, logo } = await pouchSheet({ title: `${t.headline} ${o.code}`, company: o.company, logo: o.logo, tag: o.tag, colors: c });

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
