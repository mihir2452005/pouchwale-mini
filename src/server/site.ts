import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, hasDatabase, schema } from "./db";
import { log } from "./errors";
import { mergeContent } from "@/content/validate";
import type { Content } from "@/content/registry";
import {
  ALL_PRICE_KEYS, DEFAULT_CATALOG, FINISH_IDS, PRODUCT_IDS, QUANTITIES, SIZE_IDS, priceKey, type CatalogData,
} from "@/lib/catalog";

/* ---------- Validation for what admins save ---------- */

const name = z.string().trim().min(1).max(120);
const mm = z.number().int().min(10).max(2000);

export const CatalogSchema = z.object({
  products: z.array(z.object({
    id: z.enum(PRODUCT_IDS), name, short: name, tagline: z.string().trim().max(200), bestFor: z.string().trim().max(200), zipper: z.boolean(),
  })).length(PRODUCT_IDS.length),
  finishes: z.array(z.object({ id: z.enum(FINISH_IDS), name, note: z.string().trim().max(200) })).length(FINISH_IDS.length),
  sizes: z.array(z.object({ id: z.enum(SIZE_IDS), name, dims: z.object({ w: mm, h: mm, g: mm }) })).length(SIZE_IDS.length),
  company: z.object({
    legal: name, address: z.string().trim().min(5).max(300), email: z.email().max(200), phone: z.string().trim().min(6).max(40),
  }),
  qtyTolerance: z.number().int().min(0).max(5000),
  dispatchDays: z.number().int().min(1).max(60),
}).refine(c => PRODUCT_IDS.every(id => c.products.some(p => p.id === id))
  && FINISH_IDS.every(id => c.finishes.some(f => f.id === id))
  && SIZE_IDS.every(id => c.sizes.some(s => s.id === id)), "Every product, finish and size must be present once.");

export type PricingData = { perPiece: Record<string, number>; gstRate: number; shippingPaise: number };

export const PricingSchema = z.object({
  perPiece: z.record(z.string(), z.number().int().min(1).max(10_000_00))
    .refine(m => ALL_PRICE_KEYS.every(k => k in m), "Every combination needs a price."),
  gstRate: z.number().min(0).max(0.5),
  shippingPaise: z.number().int().min(0).max(10_000_000),
});

/** Sample prices (paise per piece) until the real 36-price list arrives. Admins replace them in Products & prices. */
export const DEFAULT_PRICING: PricingData = (() => {
  const base = { s: 520, m: 690, l: 890 } as const;
  const qtyFactor = { 500: 1, 1000: 0.84, 2000: 0.72 } as const;
  const perPiece: Record<string, number> = {};
  for (const p of PRODUCT_IDS) for (const f of FINISH_IDS) for (const s of SIZE_IDS) for (const q of QUANTITIES) {
    const raw = (base[s] + (p === "standup-zipper" ? 140 : 0) + (f === "gloss" ? -40 : 0)) * qtyFactor[q];
    perPiece[priceKey({ product: p, finish: f, size: s, qty: q })] = Math.round(raw);
  }
  return { perPiece, gstRate: 0.18, shippingPaise: 0 };
})();

/* ---------- Cached reads (refreshed the moment an admin saves) ---------- */

export const TAGS = { content: "site-content", catalog: "site-catalog", pricing: "site-pricing" } as const;

async function settingValue(key: string): Promise<unknown> {
  const [row] = await getDb().select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, key)).limit(1);
  return row?.value;
}

/**
 * Each getter falls back to the defaults in code when the database is missing or unreachable (for example while
 * building), and then keeps that fallback only for about a minute so the real values arrive as soon as the database answers.
 */
export async function getCatalog(): Promise<CatalogData> {
  "use cache";
  cacheTag(TAGS.catalog);
  if (!hasDatabase()) { cacheLife("minutes"); return DEFAULT_CATALOG; }
  try {
    const parsed = CatalogSchema.safeParse(await settingValue("catalog"));
    cacheLife("hours");
    return parsed.success ? (parsed.data as CatalogData) : DEFAULT_CATALOG;
  } catch (err) {
    log("warn", "catalog: database unavailable, using defaults", { err: String(err) });
    cacheLife("minutes");
    return DEFAULT_CATALOG;
  }
}

export async function getPricing(): Promise<PricingData> {
  "use cache";
  cacheTag(TAGS.pricing);
  if (!hasDatabase()) { cacheLife("minutes"); return DEFAULT_PRICING; }
  try {
    const parsed = PricingSchema.safeParse(await settingValue("pricing"));
    cacheLife("hours");
    return parsed.success ? parsed.data : DEFAULT_PRICING;
  } catch (err) {
    log("warn", "pricing: database unavailable, using defaults", { err: String(err) });
    cacheLife("minutes");
    return DEFAULT_PRICING;
  }
}

export async function getContent(): Promise<Content> {
  "use cache";
  cacheTag(TAGS.content);
  if (!hasDatabase()) { cacheLife("minutes"); return mergeContent({}); }
  try {
    const rows = await getDb().select({ section: schema.contentSections.section, data: schema.contentSections.data }).from(schema.contentSections);
    cacheLife("hours");
    return mergeContent(Object.fromEntries(rows.map(r => [r.section, r.data])));
  } catch (err) {
    log("warn", "content: database unavailable, using defaults", { err: String(err) });
    cacheLife("minutes");
    return mergeContent({});
  }
}
