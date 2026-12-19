/**
 * Catalog for Pouchwale Mini (roadmap §01): 2 products × 2 finishes × 3 sizes × 3 quantities.
 * In Phase 3 this moves to the database and is edited from the admin panel.
 * Dimensions are PLACEHOLDERS until production sends the six checked dimension records.
 */

export const PRODUCTS = [
  {
    id: "standup",
    name: "Stand-Up Pouch",
    short: "Stand-Up",
    tagline: "Stands tall on any shelf.",
    bestFor: "Rice | Grains | Snacks | Tea | Spices",
    zipper: false,
  },
  {
    id: "standup-zipper",
    name: "Stand-Up Pouch + Zipper",
    short: "Stand-Up + Zipper",
    tagline: "Reseal it. Reuse it. Keep it fresh.",
    bestFor: "Dry Fruits | Pet Food | Coffee | Namkeen",
    zipper: true,
  },
] as const;

export const FINISHES = [
  { id: "matte", name: "Matte", note: "Soft, premium, no glare." },
  { id: "gloss", name: "Gloss", note: "Bright, punchy colours that pop." },
] as const;

// Width × height × bottom gusset in mm — placeholder values, to be replaced by production-checked numbers.
export const SIZES = [
  { id: "s", name: "Small", dims: { w: 120, h: 180, g: 70 } },
  { id: "m", name: "Medium", dims: { w: 160, h: 240, g: 90 } },
  { id: "l", name: "Large", dims: { w: 210, h: 300, g: 110 } },
] as const;

/** The built-in pack sizes (pieces). The shop uses the ones set in Admin → Prices & sizes. */
export const QUANTITIES = [500, 1000, 2000] as const;

export type ProductId = (typeof PRODUCTS)[number]["id"];
export type FinishId = (typeof FINISHES)[number]["id"];
export type SizeId = (typeof SIZES)[number]["id"];
/** Pieces in one order line: one of the quantities on offer (Admin → Prices & sizes). */
export type Quantity = number;

export type Config = { product: ProductId; finish: FinishId; size: SizeId; qty: Quantity };

/** Width, height and bottom gusset in mm. The shop uses the ones set in Admin → Prices; these are the built-in ones. */
export type Dims = { w: number; h: number; g: number };
export type SizeDims = Record<SizeId, Dims>;
export const DEFAULT_DIMS = Object.fromEntries(SIZES.map(s => [s.id, { ...s.dims }])) as SizeDims;

export const DEFAULT_CONFIG: Config = { product: "standup", finish: "matte", size: "m", qty: 1000 };

export const QTY_TOLERANCE = 200;
export const DISPATCH_WORKING_DAYS = 9;
/** The largest artwork file a customer may upload, in MB, until an admin sets another. */
export const ARTWORK_MAX_MB = 50;

/** Order rules set in Admin → Prices & sizes: the quantities on offer, the ± pieces allowance, the dispatch time and the largest artwork file. */
export type ShopRules = { quantities: number[]; tolerance: number; dispatchDays: number; artworkMaxMb: number };
export const DEFAULT_RULES: ShopRules = { quantities: [...QUANTITIES], tolerance: QTY_TOLERANCE, dispatchDays: DISPATCH_WORKING_DAYS, artworkMaxMb: ARTWORK_MAX_MB };

/** The quantity a new design starts on: 1,000 when offered, else the middle one. */
export const defaultQty = (quantities: number[]) =>
  quantities.includes(DEFAULT_CONFIG.qty) ? DEFAULT_CONFIG.qty : quantities[Math.floor((quantities.length - 1) / 2)] ?? DEFAULT_CONFIG.qty;

export const productOf = (id: ProductId) => PRODUCTS.find(p => p.id === id)!;
export const finishOf = (id: FinishId) => FINISHES.find(f => f.id === id)!;
export const sizeOf = (id: SizeId) => SIZES.find(s => s.id === id)!;

export const describe = (c: Config) =>
  `${productOf(c.product).short} · ${sizeOf(c.size).name} · ${finishOf(c.finish).name} · ${c.qty.toLocaleString("en-IN")} pcs`;

export const inr = (paise: number) => {
  const whole = paise % 100 === 0;
  return "₹" + (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
};

/** Adds working days. ASSUMPTION until the working-days rule and holiday list are confirmed (Phase 6): Mon–Sat. */
export function addWorkingDays(from: Date, days: number) {
  const d = new Date(from);
  let left = days;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0) left--;
  }
  return d;
}

export const fmtDate = (d: Date) => d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

export const COMPANY = {
  legal: "Gujarat Print Pack Publications Pvt Ltd",
  address: "232 GIDC Phase 2, Mehsana 384002, Gujarat",
  email: "info@pouchwale.com",
  phone: "+91 78319 44444",
  phoneHref: "tel:+917831944444",
};
