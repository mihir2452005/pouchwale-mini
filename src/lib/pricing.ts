import "server-only";
import { z } from "zod";
import { PRODUCTS, FINISHES, SIZES, QUANTITIES, type Config } from "./catalog";

/**
 * SERVER-ONLY pricing. The browser never computes a price (roadmap §05).
 *
 * SAMPLE_PRICE_LIST is a stand-in for the real 36-price list
 * (2 products × 2 finishes × 3 sizes × 3 quantities) that arrives in Phase 3.
 * All amounts are in paise to avoid floating-point money.
 */
const PER_PIECE_PAISE: Record<string, number> = (() => {
  const base = { s: 520, m: 690, l: 890 } as const;            // per piece, 500 pcs, matte, stand-up
  const zipper = 140, gloss = 0;                                // sample adjustments: matte and gloss cost the same
  const qtyFactor = { 500: 1, 1000: 0.84, 2000: 0.72 } as const;
  const out: Record<string, number> = {};
  for (const p of PRODUCTS) for (const f of FINISHES) for (const s of SIZES) for (const q of QUANTITIES) {
    const raw = (base[s.id] + (p.zipper ? zipper : 0) + (f.id === "gloss" ? gloss : 0)) * qtyFactor[q];
    out[`${p.id}|${f.id}|${s.id}|${q}`] = Math.round(raw);
  }
  return out;
})();

const GST_RATE = 0.18;          // TO CONFIRM with the accountant (Phase 3)
const SHIPPING_PAISE = 0;       // TO CONFIRM: amount per quantity, or 0 for free shipping

export const ConfigSchema = z.object({
  product: z.enum(PRODUCTS.map(p => p.id) as [string, ...string[]]),
  finish: z.enum(FINISHES.map(f => f.id) as [string, ...string[]]),
  size: z.enum(SIZES.map(s => s.id) as [string, ...string[]]),
  qty: z.union(QUANTITIES.map(q => z.literal(q)) as unknown as [z.ZodLiteral<500>, z.ZodLiteral<1000>, z.ZodLiteral<2000>]),
});

export type Quote = {
  perPiece: number; subtotal: number; gst: number; shipping: number; total: number;
  gstRate: number; isSample: true;
};

export function priceFor(input: unknown): Quote {
  const c = ConfigSchema.parse(input) as Config;
  const perPiece = PER_PIECE_PAISE[`${c.product}|${c.finish}|${c.size}|${c.qty}`];
  const subtotal = perPiece * c.qty;
  const gst = Math.round((subtotal * GST_RATE) / 100) * 100; // rounded to whole rupees (to confirm with accountant)
  const total = subtotal + gst + SHIPPING_PAISE;
  return { perPiece, subtotal, gst, shipping: SHIPPING_PAISE, total, gstRate: GST_RATE, isSample: true };
}
