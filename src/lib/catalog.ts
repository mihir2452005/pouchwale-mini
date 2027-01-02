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

// Shown as height × width × bottom gusset, in mm — placeholder values, to be replaced by production-checked numbers.
export const SIZES = [
  { id: "s", name: "Small", dims: { h: 180, w: 120, g: 70 } },
  { id: "m", name: "Medium", dims: { h: 240, w: 160, g: 90 } },
  { id: "l", name: "Large", dims: { h: 300, w: 210, g: 110 } },
] as const;

/** The built-in pack sizes (pieces). The shop uses the ones set in Admin → Prices & sizes. */
export const QUANTITIES = [500, 1000, 2000] as const;

export type ProductId = (typeof PRODUCTS)[number]["id"];
export type FinishId = (typeof FINISHES)[number]["id"];
export type SizeId = (typeof SIZES)[number]["id"];
/** Pieces in one order line: one of the quantities on offer (Admin → Prices & sizes). */
export type Quantity = number;

/** `variants`: how many different designs (artworks) the pieces are split into; 1 when not given. */
export type Config = { product: ProductId; finish: FinishId; size: SizeId; qty: Quantity; variants?: number };

/** Height (h), width (w) and bottom gusset (g) in mm, always shown in that order. The shop uses the ones set in Admin → Prices; these are the built-in ones. */
export type Dims = { w: number; h: number; g: number };
export type SizeDims = Record<SizeId, Dims>;
export const DEFAULT_DIMS = Object.fromEntries(SIZES.map(s => [s.id, { ...s.dims }])) as SizeDims;

export const DEFAULT_CONFIG: Config = { product: "standup", finish: "matte", size: "m", qty: 1000, variants: 1 };

export const QTY_TOLERANCE = 200;
export const DISPATCH_WORKING_DAYS = 9;
/** The largest artwork file a customer may upload, in MB, until an admin sets another. */
export const ARTWORK_MAX_MB = 50;

/** Pieces for each design: 500 pieces may have 1 design, 1,000 pieces 2, 2,000 pieces 4. */
export const VARIANT_PCS = 500;
/** Days (calendar) from the order to the artwork approval within which the dispatch time is guaranteed. */
export const APPROVAL_DAYS = 5;
/** The most designs one order line can have, whatever the quantity. */
/** Variants (designs) on one line: as many as the customer wants, up to this safety cap. */
/** the most lines in one cart, and so in one order */
export const MAX_CART = 20;
export const MAX_VARIANTS = 100;

/**
 * Order rules set in Admin → Prices & sizes: the quantities on offer, the ± pieces allowance, the dispatch time,
 * the largest artwork file, the pieces each design needs, and the days the artwork must be approved within for the
 * dispatch time to be guaranteed.
 */
export type ShopRules = { quantities: number[]; tolerance: number; dispatchDays: number; artworkMaxMb: number; variantPcs: number; approvalDays: number;
  /** the working days after the approval on which an order moves to In production and to Quality checked by itself */
  productionDay: number; qualityDay: number;
  /** what the free sample kit costs to send, in paise, GST included; 0 = nothing to pay */
  kitShippingPaise: number };
export const DEFAULT_RULES: ShopRules = {
  quantities: [...QUANTITIES], tolerance: QTY_TOLERANCE, dispatchDays: DISPATCH_WORKING_DAYS, artworkMaxMb: ARTWORK_MAX_MB,
  variantPcs: VARIANT_PCS, approvalDays: APPROVAL_DAYS, productionDay: 1, qualityDay: 7, kitShippingPaise: 199_00,
};

/** The designs of an order line: 1 when not given. */
export const variantsOf = (c: { variants?: number | null }) => Math.max(1, Math.floor(c.variants ?? 1));

/** Pieces made for a line: `qty` for each variant. */
export const piecesOf = (c: { qty: number; variants?: number | null }) => c.qty * variantsOf(c);

/** Pieces of a saved order line, read from what was charged (orders placed before variants were priced charged `qty` only). */
export const linePieces = (it: { qty: number; variants?: number | null; perPiece: number; subtotal: number }) =>
  it.perPiece > 0 ? Math.round(it.subtotal / it.perPiece) : piecesOf(it);

/** The quantity a new design starts on: 1,000 when offered, else the middle one. */
export const defaultQty = (quantities: number[]) =>
  quantities.includes(DEFAULT_CONFIG.qty) ? DEFAULT_CONFIG.qty : quantities[Math.floor((quantities.length - 1) / 2)] ?? DEFAULT_CONFIG.qty;

export const productOf = (id: ProductId) => PRODUCTS.find(p => p.id === id)!;
export const finishOf = (id: FinishId) => FINISHES.find(f => f.id === id)!;
export const sizeOf = (id: SizeId) => SIZES.find(s => s.id === id)!;

export const describe = (c: Config) =>
  `${productOf(c.product).short} · ${sizeOf(c.size).name} · ${finishOf(c.finish).name} · ${c.qty.toLocaleString("en-IN")} pouches${variantsOf(c) > 1 ? ` × ${variantsOf(c)} variants` : ""}`;

/** What became of a payment, and its word in Admin and the Excel files. */
export const paymentState = (r: { paid: boolean; amount: number; refunded: number }) =>
  !r.paid ? "unpaid" : r.refunded <= 0 ? "paid" : r.refunded < r.amount ? "part_refunded" : "refunded";
export const PAYMENT_WORD = { unpaid: "Not paid", paid: "Paid", refunded: "Refunded", part_refunded: "Part refunded" };

export const inr = (paise: number) => {
  const whole = paise % 100 === 0;
  return "₹" + (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
};

/** Monday to Saturday: how it is until the team picks other days. */
export const SUNDAY_OFF: ReadonlySet<string> = new Set(["0"]);

/** Adds working days, counted on the India calendar whatever the server's time zone (Render runs in UTC).
 *  `closed` holds the days that don't count (Admin → Holidays): weekdays as "0" (Sunday) to "6", and dates as 2027-01-14. */
export function addWorkingDays(from: Date, days: number, closed: ReadonlySet<string> = SUNDAY_OFF) {
  const d = new Date(from.getTime() + 330 * 60000); // India time, read with the UTC getters
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (!closed.has(String(d.getUTCDay())) && !closed.has(d.toISOString().slice(0, 10))) left--;
  }
  return new Date(d.getTime() - 330 * 60000);
}

/** The date in India, as 2027-01-14. */
export const indiaDate = (d: Date) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);

/** The last moment of that day in India (23:59:59 IST), so a "dispatch by" date counts the whole day. */
export function endOfDayIndia(d: Date) {
  const ist = new Date(d.getTime() + 330 * 60000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 23, 59, 59, 999) - 330 * 60000);
}

/** The last moment to approve the artwork for a guaranteed dispatch time: the end of the `approvalDays`-th day after the order. */
export const approvalDeadline = (placedAt: Date, approvalDays: number) => endOfDayIndia(new Date(placedAt.getTime() + approvalDays * 86400000));

/** What approving the artwork now promises: dispatch by the end of the `dispatchDays`-th working day, guaranteed when
 *  approved by the deadline above. */
export function dispatchPromise(placedAt: Date, approvedAt: Date, r: Pick<ShopRules, "dispatchDays" | "approvalDays">, closed?: ReadonlySet<string>) {
  return {
    dueAt: endOfDayIndia(addWorkingDays(approvedAt, r.dispatchDays, closed)),
    guaranteed: approvedAt.getTime() <= approvalDeadline(placedAt, r.approvalDays).getTime(),
  };
}

export const fmtDate = (d: Date) => d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

export const COMPANY = {
  legal: "Gujarat Print Pack Publications Pvt Ltd",
  address: "232 GIDC Phase 2, Mehsana 384002, Gujarat",
};
