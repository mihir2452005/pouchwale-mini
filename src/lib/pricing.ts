import "server-only";
import { z } from "zod";
import { FINISH_IDS, PRODUCT_IDS, QUANTITIES, SIZE_IDS, priceKey, type Config } from "./catalog";
import { getPricing } from "@/server/site";

/**
 * SERVER-ONLY pricing. The browser never computes a price (roadmap §05).
 * The price list, GST rate and shipping come from Admin → Products & prices (sample values until the real list is entered).
 * All amounts are in paise to avoid floating-point money.
 */

export const ConfigSchema = z.object({
  product: z.enum(PRODUCT_IDS),
  finish: z.enum(FINISH_IDS),
  size: z.enum(SIZE_IDS),
  qty: z.union([z.literal(QUANTITIES[0]), z.literal(QUANTITIES[1]), z.literal(QUANTITIES[2])]),
});

export type Quote = {
  perPiece: number; subtotal: number; gst: number; shipping: number; total: number;
  gstRate: number; isSample: boolean;
};

export async function priceFor(input: unknown): Promise<Quote> {
  const c = ConfigSchema.parse(input) as Config;
  const pricing = await getPricing();
  const perPiece = pricing.perPiece[priceKey(c)];
  const subtotal = perPiece * c.qty;
  const gst = Math.round((subtotal * pricing.gstRate) / 100) * 100; // rounded to whole rupees (to confirm with accountant)
  const total = subtotal + gst + pricing.shippingPaise;
  return { perPiece, subtotal, gst, shipping: pricing.shippingPaise, total, gstRate: pricing.gstRate, isSample: true };
}
