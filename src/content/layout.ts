import { z } from "zod";

/**
 * The visual editor's changes (Admin → Visual editor), applied to the shop as one small stylesheet:
 *  - colours: the brand colours every page uses (tints and shades follow automatically)
 *  - layout:  any part of the shop moved, resized, turned, recoloured, restyled, reordered or hidden, separately for
 *             computers (961 px wide and up) and phones and tablets (the shop's own break point).
 * A part is named either by its data-move="…" mark (the main parts, with labels below), or by a path from the nearest
 * mark or page id down to it, e.g. "sampleKit.form/label:2/span:1" or "#checkout/div:1/h2:1" (tag : nth of its kind).
 * Pure functions only: the shop's server renders the stylesheet, and the editor redraws it live in its preview.
 */

/**
 * One screen type's change to one part. Moves are in screen pixels; size is a factor; turn is in degrees;
 * f text size (px), w boldness (100–900), o see-through (0–1 opacity), k corner rounding (px), n order among its neighbours;
 * t the part's own offset from its classes (e.g. "-50% 0px" for a centred part), kept under the move.
 */
export type Adjust = { t?: string; x?: number; y?: number; s?: number; r?: number; c?: string; b?: string; h?: boolean; f?: number; w?: number; o?: number; k?: number; n?: number };
export type Device = "d" | "m";
export type LayoutMap = Record<string, Partial<Record<Device, Adjust>>>;

export const DESKTOP_MIN = 961; // the intro slide's two-column break point
export const DEVICES: Record<Device, { label: string; media: string }> = {
  d: { label: "Computer", media: `(min-width: ${DESKTOP_MIN}px)` },
  m: { label: "Phone & tablet", media: `(max-width: ${DESKTOP_MIN - 0.02}px)` },
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const NAMED = "[a-z][a-zA-Z0-9]*(?:\\.[a-zA-Z0-9-]+){1,3}";
/** A page id the shop gives a whole area (letters and dashes only, so generated ids never qualify). */
export const PAGE_ID = /^[a-z][a-z-]{1,30}$/;
export const ELEMENT_ID = new RegExp(`^(?:${NAMED}|#[a-z][a-z-]{1,30})(?:/[a-z][a-z0-9]{0,9}:[1-9][0-9]{0,2}){0,14}$`);

/** The CSS selector for a part name (only called with names that passed ELEMENT_ID). */
export function selectorOf(id: string) {
  const [anchor, ...steps] = id.split("/");
  return (anchor.startsWith("#") ? anchor : `[data-move="${anchor}"]`) + steps.map(st => { const [tag, n] = st.split(":"); return `>${tag}:nth-of-type(${n})`; }).join("");
}

/** A part's own translate, as the browser reports it: one or two lengths in px or %. */
const OWN_OFFSET = /^-?\d{1,5}(\.\d{1,4})?(px|%)( -?\d{1,5}(\.\d{1,4})?(px|%))?$/;
/** The browser's translate for a part, if it is one the shop can keep under a move ("-50%", "-50% 0px"), else undefined. */
export const ownOffset = (computed: string) => (computed !== "none" && OWN_OFFSET.test(computed.trim()) ? computed.trim() : undefined);
/** Big areas (whole slides, the cart…): picked only on purpose, with "Pick the bigger part", never by a plain click. */
export const AREAS = new Set(["header.bar", "footer.all", "order.designer", "cart.panel", "legal.panel", "account.page", "account.list"]);
const AdjustSchema = z.object({
  t: z.string().regex(OWN_OFFSET).optional(),
  x: z.number().finite().min(-3000).max(3000).optional(),
  y: z.number().finite().min(-3000).max(3000).optional(),
  s: z.number().finite().min(0.1).max(5).optional(),
  r: z.number().finite().min(-360).max(360).optional(),
  c: z.string().regex(HEX).optional(),
  b: z.string().regex(HEX).optional(),
  h: z.boolean().optional(),
  f: z.number().finite().min(6).max(400).optional(),
  w: z.number().int().min(100).max(900).optional(),
  o: z.number().finite().min(0).max(1).optional(),
  k: z.number().finite().min(0).max(999).optional(),
  n: z.number().int().min(-50).max(50).optional(),
});
export const LayoutSchema = z.record(z.string().regex(ELEMENT_ID).max(240), z.object({ d: AdjustSchema.optional(), m: AdjustSchema.optional() }))
  .refine(m => Object.keys(m).length <= 300, "Too many parts.");
export const ColorSchema = z.string().regex(HEX);

/**
 * The parts of the shop the editor can move, by their data-move name. The shop marks each with data-move="name";
 * a part marked in the page but missing here still works, under its plain name.
 */
export const MOVABLE: Record<string, string> = {
  "header.logo": "Menu bar: logo",
  "header.links": "Menu bar: slide links",
  "header.ticket": "Menu bar: free samples link",
  "header.phoneBar": "Phone menu bar",
  "hero.kicker": "Slide 1: small label",
  "hero.line1": "Slide 1: headline line 1",
  "hero.line2": "Slide 1: headline line 2",
  "hero.line3": "Slide 1: headline line 3",
  "hero.stamp": "Slide 1: yellow stamp word",
  "hero.copy": "Slide 1: text under the headline",
  "hero.ctaPrimary": "Slide 1: main button",
  "hero.ctaSecondary": "Slide 1: second button",
  "hero.pouch": "Slide 1: 3D pouch and blob",
  "hero.blob": "Slide 1: orange blob",
  "hero.seal": "Slide 1: guarantee seal",
  "hero.ticker": "Slide 1: black ticker",
  "sampleKit.chip": "Slide 2: small label",
  "sampleKit.head": "Slide 2: headline",
  "sampleKit.lead": "Slide 2: line under the headline",
  "sampleKit.kit": "Slide 2: kit list",
  "sampleKit.kit-1": "Slide 2: kit item 1",
  "sampleKit.kit-2": "Slide 2: kit item 2",
  "sampleKit.kit-3": "Slide 2: kit item 3",
  "sampleKit.form": "Slide 2: form card",
  "order.chip": "Slide 3: small label",
  "order.title": "Slide 3: headline",
  "order.lead": "Slide 3: line under the headline",
  "footer.logo": "Footer: logo",
  "footer.faq": "Footer: FAQ",
  "footer.company": "Footer: company line",
  "header.bar": "Menu bar",
  "footer.all": "Footer",
  "order.designer": "Slide 3: designer",
  "cart.panel": "Cart",
  "legal.panel": "Policy page",
  "account.page": "Your orders: top",
  "account.list": "Your orders: list",
  "#intro": "Slide 1",
  "#sample-kit": "Slide 2",
  "#order": "Slide 3",
  "#checkout": "Checkout",
  "#site-menu": "Phone menu",
};
const TAGS: Record<string, string> = {
  a: "link", button: "button", input: "field", textarea: "field", select: "drop-down", label: "field", img: "picture", svg: "drawing",
  canvas: "3D view", p: "text", span: "words", li: "list item", ul: "list", ol: "list", h1: "heading", h2: "heading", h3: "heading",
  h4: "heading", figure: "picture", form: "form", nav: "links", section: "area", fieldset: "group", strong: "words", em: "words",
};
/** A readable name for any part: the mark's label, or the label of the area it is in and what kind of thing it is. */
export function movableLabel(id: string) {
  if (MOVABLE[id]) return MOVABLE[id];
  const [anchor, ...steps] = id.split("/");
  if (!steps.length) return anchor;
  const tag = steps[steps.length - 1].split(":")[0];
  return `${MOVABLE[anchor] ?? anchor} › ${TAGS[tag] ?? "box"}`;
}

/** The brand colours the editor can change: CSS variable, built-in value, label. */
export const THEME_COLORS = {
  yellow: { v: "--pw-yellow", def: "#F3E33F", label: "Yellow" },
  pink: { v: "--pw-pink", def: "#FE4587", label: "Pink" },
  blue: { v: "--pw-blue", def: "#149EDA", label: "Blue" },
  orange: { v: "--pw-orange", def: "#FF561D", label: "Orange" },
  ink: { v: "--pw-ink", def: "#111111", label: "Ink (text, lines and shadows)" },
  paper: { v: "--pw-paper", def: "#FFFFFF", label: "Page background" },
  fg2: { v: "--pw-fg2", def: "#4A4A4A", label: "Soft text" },
} as const;
export type ThemeKey = keyof typeof THEME_COLORS;
export type Theme = Record<ThemeKey, string>;

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c: number[]) => `#${c.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
/** Lighter version (the brand's tints are about 60% white). */
export const tintOf = (hex: string) => toHex(rgb(hex).map(v => v + (255 - v) * 0.6));
/** Darker version (the brand's shades are about 16% darker). */
export const shadeOf = (hex: string) => toHex(rgb(hex).map(v => v * 0.84));

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function themeCss(theme: Partial<Theme>) {
  const out: string[] = [];
  for (const [k, { v, def }] of Object.entries(THEME_COLORS) as [ThemeKey, (typeof THEME_COLORS)[ThemeKey]][]) {
    const c = theme[k];
    if (!c || !HEX.test(c) || same(c, def)) continue;
    out.push(`${v}:${c}`);
    if (["yellow", "pink", "blue", "orange"].includes(k)) out.push(`${v}-tint:${tintOf(c)}`, `${v}-shade:${shadeOf(c)}`);
    if (k === "ink") {
      out.push(`--pw-line:${c}`, `--pw-line-strong:${c}`);
      for (const [n, d] of [["sm", 2], ["md", 4], ["lg", 8], ["pop", 6]] as const) out.push(`--pw-shadow-${n}:${d}px ${d}px 0 0 ${c}`);
    }
  }
  return out.length ? `:root{${out.join(";")}}` : "";
}

const num = (n: number) => Number(n.toFixed(2));

function adjustCss(a: Adjust, editing: boolean) {
  const out: string[] = [];
  if (a.x || a.y) {
    // added to the part's own offset, so a part centred by its classes stays centred
    const [tx = "0px", ty = "0px"] = a.t && OWN_OFFSET.test(a.t) ? a.t.split(" ") : [];
    out.push(`translate:calc(${tx} + ${num(a.x ?? 0)}px) calc(${ty} + ${num(a.y ?? 0)}px)`);
  }
  if (a.s !== undefined && a.s !== 1) out.push(`scale:${num(a.s)}`);
  if (a.r) out.push(`rotate:${num(a.r)}deg`);
  if (a.f) out.push(`font-size:${num(a.f)}px`);
  if (a.w) out.push(`font-weight:${Math.round(a.w)}`);
  if (a.o !== undefined && a.o !== 1) out.push(`opacity:${num(a.o)}`);
  if (a.k !== undefined) out.push(`border-radius:${num(a.k)}px`);
  if (a.n) out.push(`order:${Math.round(a.n)}`);
  if (a.c && HEX.test(a.c)) out.push(`color:${a.c}`);
  if (a.b && HEX.test(a.b)) out.push(`background-color:${a.b}`);
  // in the editor a hidden part stays faintly visible, so it can be picked and shown again
  if (a.h) out.push(editing ? "opacity:.25!important" : "display:none!important");
  return out.join(";");
}

/**
 * The stylesheet for the shop. Empty when nothing was changed. Only checked values reach it
 * (numbers, #rrggbb colours, names matching ELEMENT_ID), so admin input can't break out of the style.
 */
export function siteCss(theme: Partial<Theme> | undefined, layout: LayoutMap | undefined, { editing = false } = {}) {
  const parts = [themeCss(theme ?? {})];
  for (const dev of ["d", "m"] as Device[]) {
    const rules = Object.entries(layout ?? {})
      .filter(([id]) => ELEMENT_ID.test(id))
      .map(([id, per]) => { const css = per[dev] ? adjustCss(per[dev]!, editing) : ""; return css ? `${selectorOf(id)}{${css}}` : ""; })
      .filter(Boolean);
    if (rules.length) parts.push(`@media ${DEVICES[dev].media}{${rules.join("")}}`);
  }
  // slides can only change places when the page lays them out in a column: switched on only when something is reordered
  if (Object.values(layout ?? {}).some(per => per.d?.n || per.m?.n)) parts.push("main{display:flex;flex-direction:column}");
  return parts.filter(Boolean).join("\n");
}

/** Drops empty adjustments, so "reset" really leaves nothing behind. */
export function tidyLayout(layout: LayoutMap): LayoutMap {
  const out: LayoutMap = {};
  for (const [id, per] of Object.entries(layout)) {
    const kept: Partial<Record<Device, Adjust>> = {};
    for (const dev of ["d", "m"] as Device[]) {
      const a = per[dev];
      if (!a) continue;
      const clean: Adjust = {};
      if (a.t && (a.x || a.y)) clean.t = a.t;
      if (a.x) clean.x = num(a.x);
      if (a.y) clean.y = num(a.y);
      if (a.s !== undefined && a.s !== 1) clean.s = num(a.s);
      if (a.r) clean.r = num(a.r);
      if (a.c) clean.c = a.c;
      if (a.b) clean.b = a.b;
      if (a.h) clean.h = true;
      if (a.f) clean.f = num(a.f);
      if (a.w) clean.w = Math.round(a.w);
      if (a.o !== undefined && a.o !== 1) clean.o = num(a.o);
      if (a.k !== undefined) clean.k = num(a.k);
      if (a.n) clean.n = Math.round(a.n);
      if (Object.keys(clean).length) kept[dev] = clean;
    }
    if (Object.keys(kept).length) out[id] = kept;
  }
  return out;
}
