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
    client: f("Client name", "order", true), salesNo: f("Sales order no", "order"), salesDate: f("Sales order date", "order"),
    piNo: f("PI no", "hand"), piDate: f("PI date", "hand"), artDate: f("A/W app date", "order"), poDate: f("Pro. order date", "order"),
    designer: f("Designer", "order"), coordinator: f("Co-ordinator", "setup"), marketing: f("Marketing", "setup"),
    quantity: f("Quantity", "order"), tolerance: f("Quantity tolerance (%)", "order"), orderType: f("Order type", "setup"),
    web2: f("2nd web item no & name", "hand"), web3: f("3rd web item no & name", "hand"), marker: f("Marker", "hand"), panel: f("Panel", "hand"),
    shade: f("Shade reference", "setup", true),
  },
  Other: {
    itemRemarks: f("Item remarks", "order", true), salesRemarks: f("Sales remarks", "order", true), prodRemarks: f("Production remarks", "hand", true),
  },
  Stores: {
    w1: f("Layer 1 width", "size"), m1: f("Layer 1 meters", "hand"), kg1: f("Layer 1 weight", "calc"), rm1: f("Layer 1 RM batch nos.", "hand"),
    w2: f("Layer 2 width", "size"), m2: f("Layer 2 meters", "calc"), kg2: f("Layer 2 weight", "calc"), rm2: f("Layer 2 RM batch nos.", "hand"),
    w3: f("Layer 3 width", "size"), m3: f("Layer 3 meters", "calc"), kg3: f("Layer 3 weight", "calc"), rm3: f("Layer 3 RM batch nos.", "hand"),
  },
  Printing: {
    teeth: f("Cylinder teeth", "size"), circum: f("Cylinder circum", "calc"), colours: f("All colours", "setup"), colourCount: f("No. of colours", "calc"),
    foil: f("Foil colours", "setup"), va1: f("Value addition 1", "setup"), va2: f("Value addition 2", "setup"), coating: f("Coating type", "setup"),
    awCodes: f("Common A/W codes", "hand"), arUps: f("AR UPS", "size"), arGap: f("AR GAP", "size"), acUps: f("AC UPS", "size"), acGap: f("AC GAP", "size"),
  },
  Pouching: {
    height: f("Pouch height", "order"), closeWidth: f("Pouch close width", "order"), openWidth: f("Pouch open width", "size"), style: f("Pouch style", "order"),
    notch: f("Notch", "setup"), sealing: f("Sealing width", "setup"), zipper: f("Zipper", "order"), gusset: f("Gusset height", "order"),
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

export const DEFAULT_SHEET: SheetText = {
  docNo: "F-PRD - 14.E", orderType: "New Order", colours: "CYAN,MAGENTA,YELLOW,BLACK,WHITE-1", foil: "NA", va1: "None", va2: "None", coating: "None",
  notch: "V Notch + Round Corner", sealing: "7",
};

/** Gram per cubic centimetre, by what the material's name says. None: the weight stays empty. */
const density = (material: string) => (/BOPP/i.test(material) ? 0.905 : /LDPE/i.test(material) ? 0.92 : /PET/i.test(material) ? 1.4 : null);
const num = (s: string | undefined) => (s?.trim() && Number.isFinite(Number(s)) ? Number(s) : null);
/** One cylinder tooth is an eighth of an inch. */
const TOOTH_MM = 3.175;

/** What each box shows without its own correction (`auto`), and what is printed (`value`). */
export function sheetValues(base: SheetText, typed: SheetText, layers: Layer[]) {
  const auto: SheetText = { ...base };
  const now = (k: SheetKey) => typed[k] ?? auto[k];
  auto.colourCount = String(now("colours")?.split(",").filter(c => c.trim()).length || "");
  const teeth = num(now("teeth"));
  auto.circum = teeth ? (teeth * TOOTH_MM).toFixed(3) : "";
  auto.m2 = auto.m3 = now("m1") ?? "";
  for (const [i, kg, w, m] of [[0, "kg1", "w1", "m1"], [1, "kg2", "w2", "m2"], [2, "kg3", "w3", "m3"]] as const) {
    const l = layers[i], width = num(now(w)), meters = num(now(m)), d = l && density(l.material);
    // mm x m x micron x g/cm3, in kg
    auto[kg] = l?.micron && width && meters && d ? ((width / 1000) * meters * l.micron * d / 1000).toFixed(2) : "";
  }
  const value = Object.fromEntries(SHEET_KEYS.map(k => [k, now(k) ?? ""])) as Record<SheetKey, string>;
  return { auto, value };
}
