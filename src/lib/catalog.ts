/**
 * Catalog for Pouchwale Mini (roadmap §01): 2 products × 2 finishes × 3 sizes × 3 quantities.
 *
 * The structure (which products, finishes, sizes and quantities exist) is fixed here in code, because the 3D pouch,
 * the configurator and the price grid are built around it. Everything people read — names, taglines, notes,
 * dimensions, company details, the ±tolerance and the dispatch days — is edited in Admin → Products & prices
 * and reaches the pages through useCatalog() (client) or getCatalog() (server).
 * DEFAULT_CATALOG is the starting point and the fallback when the database can't be reached.
 */

export const PRODUCT_IDS = ["standup", "standup-zipper"] as const;
export const FINISH_IDS = ["matte", "gloss"] as const;
export const SIZE_IDS = ["s", "m", "l"] as const;
export const QUANTITIES = [500, 1000, 2000] as const;

export type ProductId = (typeof PRODUCT_IDS)[number];
export type FinishId = (typeof FINISH_IDS)[number];
export type SizeId = (typeof SIZE_IDS)[number];
export type Quantity = (typeof QUANTITIES)[number];

export type Config = { product: ProductId; finish: FinishId; size: SizeId; qty: Quantity };
export const DEFAULT_CONFIG: Config = { product: "standup", finish: "matte", size: "m", qty: 1000 };

export type Product = { id: ProductId; name: string; short: string; tagline: string; bestFor: string; zipper: boolean };
export type Finish = { id: FinishId; name: string; note: string };
/** Width × height × bottom gusset in mm. */
export type Size = { id: SizeId; name: string; dims: { w: number; h: number; g: number } };
export type Company = { legal: string; address: string; email: string; phone: string };

export type CatalogData = {
  products: Product[];
  finishes: Finish[];
  sizes: Size[];
  company: Company;
  qtyTolerance: number;
  dispatchDays: number;
};

export const DEFAULT_CATALOG: CatalogData = {
  products: [
    { id: "standup", name: "Stand-Up Pouch", short: "Stand-Up", tagline: "Stands tall on any shelf.", bestFor: "Rice | Grains | Snacks | Tea | Spices", zipper: false },
    { id: "standup-zipper", name: "Stand-Up Pouch + Zipper", short: "Stand-Up + Zipper", tagline: "Reseal it. Reuse it. Keep it fresh.", bestFor: "Dry Fruits | Pet Food | Coffee | Namkeen", zipper: true },
  ],
  finishes: [
    { id: "matte", name: "Matte", note: "Soft, premium, no glare." },
    { id: "gloss", name: "Gloss", note: "Bright, punchy colours that pop." },
  ],
  // placeholder dimensions until production sends the checked numbers
  sizes: [
    { id: "s", name: "Small", dims: { w: 120, h: 180, g: 70 } },
    { id: "m", name: "Medium", dims: { w: 160, h: 240, g: 90 } },
    { id: "l", name: "Large", dims: { w: 210, h: 300, g: 110 } },
  ],
  company: {
    legal: "Gujarat Print Pack Publications Pvt Ltd",
    address: "232 GIDC Phase 2, Mehsana 384002, Gujarat",
    email: "info@pouchwale.com",
    phone: "+91 78319 44444",
  },
  qtyTolerance: 200,
  dispatchDays: 9,
};

/** Lookups and text helpers bound to one catalog (the live one from useCatalog/getCatalog). */
export function withHelpers(c: CatalogData) {
  const productOf = (id: ProductId) => c.products.find(p => p.id === id)!;
  const finishOf = (id: FinishId) => c.finishes.find(f => f.id === id)!;
  const sizeOf = (id: SizeId) => c.sizes.find(s => s.id === id)!;
  return {
    ...c,
    quantities: QUANTITIES,
    phoneHref: "tel:" + c.company.phone.replace(/[^\d+]/g, ""),
    productOf, finishOf, sizeOf,
    describe: (x: Pick<Config, "product" | "finish" | "size" | "qty">) =>
      `${productOf(x.product).short} · ${finishOf(x.finish).name} · ${sizeOf(x.size).name} · ${x.qty.toLocaleString("en-IN")} pcs`,
  };
}
export type Catalog = ReturnType<typeof withHelpers>;

export const priceKey = (c: Pick<Config, "product" | "finish" | "size" | "qty">) => `${c.product}|${c.finish}|${c.size}|${c.qty}`;
export const ALL_PRICE_KEYS = PRODUCT_IDS.flatMap(p => FINISH_IDS.flatMap(f => SIZE_IDS.flatMap(s => QUANTITIES.map(q => priceKey({ product: p, finish: f, size: s, qty: q })))));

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
