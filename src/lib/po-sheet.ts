import type { SizeId } from "./catalog";
import type { Layer } from "./production";

/**
 * Every box of the production order PDF (src/server/po-pdf.ts) that can be corrected, and where its value comes from:
 *  order  the order, its artwork and the shop's rules
 *  setup  the same on every PO: Admin → Production setup
 *  size   the same for every pouch of that size: Admin → Production setup
 *  calc   worked out from other boxes (sheetValues)
 *  hand   not known to the system: empty until someone types it
 * Anyone who manages POs can type over any of them on one PO. Shared by the screens and the server.
 */
export type SheetSource = "order" | "setup" | "size" | "calc" | "hand";
type Field = { label: string; from: SheetSource; long?: true };
const f = (label: string, from: SheetSource, long?: true): Field => ({ label, from, ...(long && { long }) });

export const SHEET_GROUPS = {
  "Top line": {
    docNo: f("Doc No", "setup"), dueDate: f("Due date", "order"), days: f("Days committed", "order"),
  },
  "General information": {
    client: f("Client name", "order", true), designer: f("Designer", "order"), salesNo: f("Order no", "order"), salesDate: f("Order date", "order"),
    artDate: f("A/W app date", "order"), poDate: f("Pro. order date", "order"), quantity: f("Quantity", "order"), size: f("Size", "order"), zipper: f("Zipper", "order"),
  },
  Stores: {
    w1: f("Layer 1 width", "size"), m1: f("Layer 1 meters", "hand"), kg1: f("Layer 1 weight", "calc"), rm1: f("Layer 1 RM batch nos.", "hand"),
    w2: f("Layer 2 width", "size"), m2: f("Layer 2 meters", "calc"), kg2: f("Layer 2 weight", "calc"), rm2: f("Layer 2 RM batch nos.", "hand"),
    w3: f("Layer 3 width", "size"), m3: f("Layer 3 meters", "calc"), kg3: f("Layer 3 weight", "calc"), rm3: f("Layer 3 RM batch nos.", "hand"),
  },
} satisfies Record<string, Record<string, Field>>;

type KeysOf<T> = T extends unknown ? keyof T : never;
export type SheetKey = KeysOf<(typeof SHEET_GROUPS)[keyof typeof SHEET_GROUPS]>;
export const SHEET_FIELDS = Object.assign({}, ...Object.values(SHEET_GROUPS)) as Record<SheetKey, Field>;
export const SHEET_KEYS = Object.keys(SHEET_FIELDS) as SheetKey[];
export const SETUP_KEYS = SHEET_KEYS.filter(k => SHEET_FIELDS[k].from === "setup");
export const SIZE_KEYS = SHEET_KEYS.filter(k => SHEET_FIELDS[k].from === "size");
export const SHEET_TEXT_MAX = 300;

export type SheetText = Partial<Record<SheetKey, string>>;
/** The values set once in Admin → Production setup. */
export type SheetSetup = { all: SheetText; size: Record<SizeId, SheetText> };
/** Kept with a PO: the setup of the day it was made, and what was typed over by hand ("" = left empty on purpose). */
export type PoSheet = { setup: SheetText; typed: SheetText };

export const DEFAULT_SHEET: SheetText = { docNo: "F-PRD - 14.E" };

/** Only the boxes the PDF has now: an older PO may still hold some that were taken off it. */
export const knownBoxes = (saved: SheetText = {}) => Object.fromEntries(SHEET_KEYS.filter(k => saved[k] !== undefined).map(k => [k, saved[k]])) as SheetText;

/** Gram per cubic centimetre, by what the material's name says. None: the weight stays empty. */
const density = (material: string) => (/BOPP/i.test(material) ? 0.905 : /LDPE/i.test(material) ? 0.92 : /PET/i.test(material) ? 1.4 : null);
const num = (s: string | undefined) => (s?.trim() && Number.isFinite(Number(s)) ? Number(s) : null);

/** What each box shows without its own correction (`auto`), and what is printed (`value`). */
export function sheetValues(base: SheetText, typed: SheetText, layers: Layer[]) {
  const auto: SheetText = { ...base };
  const now = (k: SheetKey) => typed[k] ?? auto[k];
  auto.m2 = auto.m3 = now("m1") ?? "";
  for (const [i, kg, w, m] of [[0, "kg1", "w1", "m1"], [1, "kg2", "w2", "m2"], [2, "kg3", "w3", "m3"]] as const) {
    const l = layers[i], width = num(now(w)), meters = num(now(m)), d = l && density(l.material);
    // mm x m x micron x g/cm3, in kg
    auto[kg] = l?.micron && width && meters && d ? ((width / 1000) * meters * l.micron * d / 1000).toFixed(2) : "";
  }
  const value = Object.fromEntries(SHEET_KEYS.map(k => [k, now(k) ?? ""])) as Record<SheetKey, string>;
  return { auto, value };
}
