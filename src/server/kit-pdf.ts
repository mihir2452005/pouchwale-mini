import { CW, END, GREY, GUTTER, INK, L, PAD, R, RADIUS, SEAL, WHITE, YELLOW, big, clean, colW, colX, pouchSheet, small, type Font } from "./pdf-pouch";

/**
 * The PDF attached to the "we have your request" email for a free sample kit: one page drawn as a sealed pouch, like
 * the order confirmation, with what is in the kit, where it goes, what was paid and what to do next. It only draws:
 * every word comes in ready to print (see customer-mail.ts).
 */
export type KitPdf = {
  facts: [label: string, value: string][];
  name: string; address: string; mobile: string;
  kit: { title: string; body: string }[];
  sums: [label: string, value: string][];
  totalLabel: string; total: string;
  link: string; company: string; logo: Buffer | null; tag: string;
  colors: { background: string; top: string; cards: string; accent: string };
  text: { headline: string; stamp: string; kitTitle: string; deliverTo: string; nextTitle: string; steps: { title: string; body: string }[]; button: string; note: string };
};

const LINE = 20, TOTAL_BAR = 40, BUTTON = 34, CARD_HEAD = 34;

export async function kitPdf(o: KitPdf): Promise<Buffer> {
  const { text: t, colors: c } = o;
  const { d, done, para, paraHeight, fit, line, right, box, rule, band, pouch, logo } = await pouchSheet({ title: `${t.headline.replace(/\n/g, " ")} ${o.facts[0]?.[1] ?? ""}`, company: o.company, logo: o.logo, tag: o.tag, colors: c });

  /* ---------- how tall everything is, to share the space on the page out evenly ---------- */
  const facts = o.facts.filter(([a, b]) => a && b);
  const FACTS = facts.length ? 46 : 0;
  /** What the customer typed can be any length: cut to what is still readable on one line. */
  const short = (s: string, w: number) => {
    if (fit([s], w, "bold", 12.5) > 8.5) return s;
    let cut = clean(s);
    while (cut && fit([`${cut}...`], w, "bold", 12.5) <= 8.5) cut = cut.slice(0, -1);
    return `${cut.trimEnd()}...`;
  };
  const kit = o.kit.filter(k => k.title || k.body).slice(0, 3);
  const kn = Math.max(kit.length, 1), kitW = colW(kn) - PAD * 2;
  const steps = t.steps.filter(s => s.title || s.body).slice(0, 3);
  const n = Math.max(steps.length, 1), stepW = colW(n) - PAD * 2;
  const stepTitle = (s: { title: string }, i: number) => `${i + 1}. ${s.title.toUpperCase()}`;
  const stepSize = fit(steps.map(stepTitle), stepW, "bold", 9);
  const halfW = colW(2), inHalf = halfW - PAD * 2, HALF = colX(2, 1);
  const noteX = t.button ? colX(3, 1) + PAD : L, noteW = R - noteX;
  const noteH = paraHeight(t.note, noteW, "body", 8.5) + paraHeight(o.company, noteW, "bold", 8.5);
  const foot = Math.max(t.button ? BUTTON : 0, noteH);
  const kitTitle = t.kitTitle && kit.length ? 26 : 0, nextTitle = t.nextTitle && steps.length ? 26 : 0;
  /** A very long address or text gets smaller letters, so it is always one page. */
  const measure = (k: number) => {
    const who: [string, Font, number][] = [[o.name, "bold", 11.5 * k], [o.address, "body", 10 * k], [o.mobile, "body", 10 * k]];
    const kitH = kit.length ? CARD_HEAD + 10 + Math.max(...kit.map(x => paraHeight(x.body, kitW, "body", 9.5 * k))) + PAD - 2 : 0;
    const cards = Math.max(26 + who.reduce((a, [s, f, z]) => a + paraHeight(s, inHalf, f, z), 0) + PAD - 2, o.sums.length * LINE + 16 + TOTAL_BAR);
    const stepH = steps.length ? 24 + Math.max(...steps.map(s => paraHeight(s.body, stepW, "body", 9 * k))) + PAD - 2 : 0;
    const blocks = [FACTS, kitTitle + kitH, cards, nextTitle + stepH, foot].filter(Boolean);
    return { k, who, kitH, cards, stepH, gap: (END - SEAL - blocks.reduce((a, h) => a + h, 0)) / blocks.length };
  };
  let m = measure(1);
  for (let k = 0.95; m.gap < 8 && k >= 0.5; k -= 0.05) m = measure(k);
  // a short page: the kit's cards get some of the room, so the gaps don't grow too wide
  const extra = Math.min(40, Math.max(0, m.gap - 22) * 3), gap = m.gap - extra / [FACTS, m.kitH, m.cards, m.stepH, foot].filter(Boolean).length;
  const kitH = m.kitH && m.kitH + extra;

  /* ---------- the sealed top: logo, stamp, headline ---------- */
  pouch(SEAL);
  logo(L, 105, 42);
  if (t.stamp) {
    box(R - 102, 108, 102, 36, 18, c.accent, 4);
    line(t.stamp.toUpperCase(), R - 92, 126, 82, "head", 26, big(c.accent), "center");
  }
  const heads = t.headline.toUpperCase().split("\n").map(clean).filter(Boolean).slice(0, 2);
  const headSize = fit(heads, CW, "head", 47);
  heads.forEach((s, i) => line(s, L, heads.length === 1 ? 198 : 178 + i * 42, CW + 4, "head", headSize, small(c.top)));

  /* ---------- reference, date, what they will pack ---------- */
  let y = SEAL + gap;
  if (facts.length) {
    const k = facts.length;
    box(L, y, CW, FACTS, RADIUS, WHITE);
    facts.forEach(([a, b], i) => {
      const x = colX(k, i);
      if (i) d.moveTo(x - GUTTER / 2, y).lineTo(x - GUTTER / 2, y + FACTS).lineWidth(2).stroke(INK);
      line(a.toUpperCase(), x + PAD, y + 15, colW(k) - PAD * 2, "bold", 8, GREY);
      line(short(b, colW(k) - PAD * 2), x + PAD, y + 31, colW(k) - PAD * 2, "bold", 12.5);
    });
    y += FACTS + gap;
  }

  /* ---------- what is in the kit ---------- */
  if (kitTitle) { line(t.kitTitle.toUpperCase(), L, y + 8, CW, "head", 21); y += kitTitle; }
  const kitSize = fit(kit.map(k => k.title.toUpperCase()), kitW, "head", 15);
  kit.forEach((k, i) => {
    const x = colX(kn, i), w = colW(kn);
    d.roundedRect(x + 4, y + 4, w, kitH, RADIUS).fill(INK);
    d.roundedRect(x, y, w, kitH, RADIUS).fill(WHITE);
    band(x, y, w, kitH, y, y + CARD_HEAD, c.cards);
    rule(y + CARD_HEAD, x, w);
    d.roundedRect(x, y, w, kitH, RADIUS).lineWidth(2).stroke(INK);
    line(k.title.toUpperCase(), x + PAD, y + CARD_HEAD / 2, kitW, "head", kitSize, small(c.cards));
    const text = paraHeight(k.body, kitW, "body", 9.5 * m.k);
    para(k.body, x + PAD, y + CARD_HEAD + (kitH - CARD_HEAD - text) / 2, kitW, "body", 9.5 * m.k);
  });
  if (kitH) y += kitH + gap;

  /* ---------- where it goes, and what was paid ---------- */
  box(L, y, halfW, m.cards, RADIUS, WHITE);
  line(t.deliverTo.toUpperCase(), L + PAD, y + 16, inHalf, "bold", 8, GREY);
  let ly = y + 26;
  for (const [s, f, z] of m.who) ly = para(s, L + PAD, ly, inHalf, f, z);
  const bar = y + m.cards - TOTAL_BAR, Q = HALF + PAD, edge = R - PAD;
  box(HALF, y, halfW, m.cards, RADIUS, WHITE);
  band(HALF, y, halfW, m.cards, bar, y + m.cards, YELLOW);
  d.roundedRect(HALF, y, halfW, m.cards, RADIUS).lineWidth(2).stroke(INK);
  rule(bar, HALF, halfW);
  const each = Math.min(LINE + 4, (bar - y - 14) / o.sums.length);
  o.sums.forEach(([a, b], i) => {
    const mid = y + 8 + each * (i + 0.5);
    line(a, Q, mid, inHalf - 74, "bold", 10.5);
    right(b, edge, mid, 70, "bold", 10.5);
  });
  line(o.totalLabel.toUpperCase(), Q, bar + TOTAL_BAR / 2, 90, "bold", 10.5);
  right(o.total, edge, bar + TOTAL_BAR / 2, inHalf - 96, "black", 22);
  y += m.cards + gap;

  /* ---------- what happens next ---------- */
  if (nextTitle) { line(t.nextTitle.toUpperCase(), L, y + 8, CW, "head", 21); y += nextTitle; }
  steps.forEach((s, i) => {
    const x = colX(n, i);
    box(x, y, colW(n), m.stepH, RADIUS, i === 0 ? YELLOW : WHITE);
    line(stepTitle(s, i), x + PAD, y + 16, stepW, "bold", stepSize);
    para(s.body, x + PAD, y + 24, stepW, "body", 9 * m.k);
  });
  if (m.stepH) y += m.stepH + gap;
  if (t.button) {
    const by = y + (foot - BUTTON) / 2;
    box(L, by, colW(3), BUTTON, BUTTON / 2, c.accent, 3);
    line(t.button.toUpperCase(), L + PAD, by + BUTTON / 2, colW(3) - PAD * 2, "bold", 10, small(c.accent), "center");
    d.link(L, by, colW(3), BUTTON, o.link);
  }
  const ny = y + (foot - noteH) / 2;
  para(o.company, noteX, para(t.note, noteX, ny, noteW, "body", 8.5), noteW, "bold", 8.5);
  d.end();
  return done;
}
