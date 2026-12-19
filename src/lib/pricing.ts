import "server-only";
import { z } from "zod";
import { PRODUCTS, FINISHES, SIZES, maxVariants, variantsOf, type Config } from "./catalog";
import { getPricing, priceKey } from "@/server/site";
import { ShopError } from "@/server/messages";

/**
 * SERVER-ONLY pricing. The browser never computes a price (roadmap §05).
 * The price list lives in the database and is edited in Admin → Prices; until an admin saves one,
 * the sample list (src/server/site.ts) is used. All amounts are in paise to avoid floating-point money.
 */

export const ConfigSchema = z.object({
  product: z.enum(PRODUCTS.map(p => p.id) as [string, ...string[]]),
  finish: z.enum(FINISHES.map(f => f.id) as [string, ...string[]]),
  size: z.enum(SIZES.map(s => s.id) as [string, ...string[]]),
  // one of the quantities on offer (Admin → Prices & sizes); checked against the live list in priceFor
  qty: z.number().int().min(1).max(1_000_000),
  // how many designs the pieces are split into (one per Admin → Prices & sizes → pieces per design); same price
  variants: z.number().int().min(1).max(100).optional(),
});

export type Quote = {
  perPiece: number; subtotal: number; gst: number; shipping: number; total: number;
  gstRate: number; isSample: boolean;
};

export async function priceFor(input: unknown): Promise<Quote> {
  const c = ConfigSchema.parse(input) as Config;
  const p = await getPricing();
  const perPiece = p.perPiece[priceKey(c)];
  if (!p.quantities.includes(c.qty) || !perPiece) throw new ShopError("qtyGone");
  if (variantsOf(c) > maxVariants(c.qty, p.variantPcs)) throw new ShopError("tooManyDesigns", { max: maxVariants(c.qty, p.variantPcs) });
  const subtotal = perPiece * c.qty;
  const gst = Math.round((subtotal * p.gstRate) / 100) * 100; // rounded to whole rupees (to confirm with accountant)
  const total = subtotal + gst + p.shippingPaise;
  return { perPiece, subtotal, gst, shipping: p.shippingPaise, total, gstRate: p.gstRate, isSample: p.isSample };
}
