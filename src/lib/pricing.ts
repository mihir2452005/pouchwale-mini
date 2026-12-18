import "server-only";
import { z } from "zod";
import { PRODUCTS, FINISHES, SIZES, QUANTITIES, type Config } from "./catalog";
import { getPricing, priceKey } from "@/server/site";

/**
 * SERVER-ONLY pricing. The browser never computes a price (roadmap §05).
 * The price list lives in the database and is edited in Admin → Prices; until an admin saves one,
 * the sample list (src/server/site.ts) is used. All amounts are in paise to avoid floating-point money.
 */

export const ConfigSchema = z.object({
  product: z.enum(PRODUCTS.map(p => p.id) as [string, ...string[]]),
  finish: z.enum(FINISHES.map(f => f.id) as [string, ...string[]]),
  size: z.enum(SIZES.map(s => s.id) as [string, ...string[]]),
  qty: z.union(QUANTITIES.map(q => z.literal(q)) as unknown as [z.ZodLiteral<500>, z.ZodLiteral<1000>, z.ZodLiteral<2000>]),
});

export type Quote = {
  perPiece: number; subtotal: number; gst: number; shipping: number; total: number;
  gstRate: number; isSample: boolean;
};

export async function priceFor(input: unknown): Promise<Quote> {
  const c = ConfigSchema.parse(input) as Config;
  const p = await getPricing();
  const perPiece = p.perPiece[priceKey(c)];
  const subtotal = perPiece * c.qty;
  const gst = Math.round((subtotal * p.gstRate) / 100) * 100; // rounded to whole rupees (to confirm with accountant)
  const total = subtotal + gst + p.shippingPaise;
  return { perPiece, subtotal, gst, shipping: p.shippingPaise, total, gstRate: p.gstRate, isSample: p.isSample };
}
