import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, hasDatabase, schema } from "./db";
import { log } from "./errors";
import { FINISHES, PRODUCTS, QUANTITIES, SIZES, type Config } from "@/lib/catalog";
import { mergeContent } from "@/content/validate";
import type { Content } from "@/content/registry";

/**
 * The shop's catalog (pouches, finishes, sizes, quantities, company details) is part of the frontend
 * (src/lib/catalog.ts) and is read from there unchanged. What the admin panel controls is the price list:
 * every quote, cart total and order is priced on the server from it.
 */

export const priceKey = (c: Pick<Config, "product" | "finish" | "size" | "qty">) => `${c.product}|${c.finish}|${c.size}|${c.qty}`;
export const ALL_PRICE_KEYS = PRODUCTS.flatMap(p => FINISHES.flatMap(f => SIZES.flatMap(s => QUANTITIES.map(q =>
  priceKey({ product: p.id, finish: f.id, size: s.id, qty: q })))));

export type PricingData = { perPiece: Record<string, number>; gstRate: number; shippingPaise: number; isSample: boolean };

export const PricingSchema = z.object({
  perPiece: z.record(z.string(), z.number().int().min(1).max(10_000_00))
    .refine(m => ALL_PRICE_KEYS.every(k => k in m), "Every combination needs a price."),
  gstRate: z.number().min(0).max(0.5),
  shippingPaise: z.number().int().min(0).max(10_000_000),
});

/** The sample price list the frontend shipped with (paise per piece). It stays in use until an admin saves real prices. */
export const DEFAULT_PRICING: PricingData = (() => {
  const base = { s: 520, m: 690, l: 890 } as const;
  const qtyFactor = { 500: 1, 1000: 0.84, 2000: 0.72 } as const;
  const perPiece: Record<string, number> = {};
  for (const p of PRODUCTS) for (const f of FINISHES) for (const s of SIZES) for (const q of QUANTITIES) {
    // matte and gloss cost the same
    const raw = (base[s.id] + (p.zipper ? 140 : 0)) * qtyFactor[q];
    perPiece[priceKey({ product: p.id, finish: f.id, size: s.id, qty: q })] = Math.round(raw);
  }
  return { perPiece, gstRate: 0.18, shippingPaise: 0, isSample: true };
})();

export const TAGS = { pricing: "site-pricing", content: "site-content" } as const;

/**
 * Cached price list, refreshed the moment an admin saves. Falls back to the sample list when the database is
 * missing or unreachable (for example while building), and then keeps that fallback only for about a minute.
 */
export async function getPricing(): Promise<PricingData> {
  "use cache";
  cacheTag(TAGS.pricing);
  if (!hasDatabase()) { cacheLife("minutes"); return DEFAULT_PRICING; }
  try {
    const [row] = await getDb().select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, "pricing")).limit(1);
    const parsed = PricingSchema.safeParse(row?.value);
    cacheLife("hours");
    return parsed.success ? { ...parsed.data, isSample: false } : DEFAULT_PRICING;
  } catch (err) {
    log("warn", "pricing: database unavailable, using the sample list", { err: String(err) });
    cacheLife("minutes");
    return DEFAULT_PRICING;
  }
}

/**
 * Website text and logo (Admin → Website content): today's wording overlaid with what admins saved.
 * Cached, and refreshed the moment an admin saves; falls back to the built-in wording without a database.
 */
export async function getContent(): Promise<Content> {
  "use cache";
  cacheTag(TAGS.content);
  if (!hasDatabase()) { cacheLife("minutes"); return mergeContent({}); }
  try {
    const rows = await getDb().select({ section: schema.contentSections.section, data: schema.contentSections.data }).from(schema.contentSections);
    cacheLife("hours");
    return mergeContent(Object.fromEntries(rows.map(r => [r.section, r.data])));
  } catch (err) {
    log("warn", "content: database unavailable, using the built-in wording", { err: String(err) });
    cacheLife("minutes");
    return mergeContent({});
  }
}
