import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";
import { inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, hasDatabase, schema } from "./db";
import { log } from "./errors";
import { fetchLiveSnapshot, isLiveMirror } from "./live";
import { DEFAULT_DIMS, FINISHES, PRODUCTS, QUANTITIES, SIZES, type Config, type SizeDims } from "@/lib/catalog";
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

export type PricingData = { perPiece: Record<string, number>; gstRate: number; shippingPaise: number; dims: SizeDims; isSample: boolean };

const mm = (label: string, min: number, max: number) =>
  z.number({ error: `Enter the ${label} in mm.` }).int(`The ${label} is a whole number of mm.`).min(min, `The ${label} is at least ${min} mm.`).max(max, `The ${label} is at most ${max} mm.`);
const DimsSchema = z.object({ w: mm("width", 40, 800), h: mm("height", 40, 1000), g: mm("gusset", 0, 400) });

export const PricingSchema = z.object({
  perPiece: z.record(z.string(), z.number().int().min(1).max(10_000_00))
    .refine(m => ALL_PRICE_KEYS.every(k => k in m), "Every combination needs a price."),
  gstRate: z.number().min(0).max(0.5),
  shippingPaise: z.number().int().min(0).max(10_000_000),
  // pouch sizes; lists saved before sizes were editable have none and use the built-in ones
  dims: z.object({ s: DimsSchema, m: DimsSchema, l: DimsSchema }).optional(),
});

/** A stored price list as the shop uses it: built-in sizes where none were saved. */
const toPricing = (p: z.infer<typeof PricingSchema>): PricingData => ({ ...p, dims: p.dims ?? DEFAULT_DIMS, isSample: false });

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
  return { perPiece, gstRate: 0.18, shippingPaise: 0, dims: DEFAULT_DIMS, isSample: true };
})();

export const TAGS = { pricing: "site-pricing", content: "site-content" } as const;

/**
 * The live site (no database): refresh the replica's snapshot in the background every 15 minutes, serving the
 * copy it has meanwhile, so visitors never wait for the replica. "Publish to live site" refreshes it at once.
 */
const LIVE_LIFE = { stale: 60, revalidate: 900, expire: 60 * 60 * 24 * 365 };

/**
 * Cached price list, refreshed the moment an admin saves. Falls back to the sample list when the database is
 * missing or unreachable (for example while building), and then keeps that fallback only for about a minute.
 */
/**
 * The price list quotes, carts and orders use. In preview (an admin's draft mode) it is the saved draft,
 * when there is one; everyone else gets the published list. Draft mode skips this cache by itself.
 */
export async function getPricing(): Promise<PricingData> {
  "use cache";
  cacheTag(TAGS.pricing);
  if (!hasDatabase()) {
    if (isLiveMirror()) {
      const snap = await fetchLiveSnapshot();
      const parsed = PricingSchema.safeParse(snap?.pricing);
      if (snap) cacheLife(LIVE_LIFE); else cacheLife("minutes");
      return parsed.success ? toPricing(parsed.data) : DEFAULT_PRICING;
    }
    cacheLife("minutes");
    return DEFAULT_PRICING;
  }
  try {
    const { isEnabled: preview } = await draftMode();
    const rows = await getDb().select({ key: schema.settings.key, value: schema.settings.value }).from(schema.settings)
      .where(inArray(schema.settings.key, preview ? ["pricing", "pricing_draft"] : ["pricing"]));
    const pick = (k: string) => rows.find(r => r.key === k)?.value;
    const parsed = PricingSchema.safeParse(pick("pricing_draft") ?? pick("pricing"));
    cacheLife("hours");
    return parsed.success ? toPricing(parsed.data) : DEFAULT_PRICING;
  } catch (err) {
    log("warn", "pricing: database unavailable, using the sample list", { err: String(err) });
    cacheLife("minutes");
    return DEFAULT_PRICING;
  }
}

/**
 * Website text and logo (Admin → Website content): today's wording overlaid with what admins published.
 * In preview (an admin's draft mode) saved drafts win, so the whole shop can be checked before publishing.
 * Cached, and refreshed the moment an admin publishes; falls back to the built-in wording without a database.
 */
export async function getContent(): Promise<Content> {
  "use cache";
  cacheTag(TAGS.content);
  if (!hasDatabase()) {
    if (isLiveMirror()) {
      const snap = await fetchLiveSnapshot();
      if (snap) cacheLife(LIVE_LIFE); else cacheLife("minutes");
      return mergeContent(snap?.content ?? {});
    }
    cacheLife("minutes");
    return mergeContent({});
  }
  try {
    const { isEnabled: preview } = await draftMode();
    const c = schema.contentSections;
    // visitors: published wording only (works before the draft column exists, e.g. while building)
    const rows: { section: string; data: unknown; draft?: unknown }[] = preview
      ? await getDb().select({ section: c.section, data: c.data, draft: c.draft }).from(c)
      : await getDb().select({ section: c.section, data: c.data }).from(c);
    cacheLife("hours");
    return mergeContent(Object.fromEntries(rows.map(r => [r.section, r.draft ?? r.data])));
  } catch (err) {
    log("warn", "content: database unavailable, using the built-in wording", { err: String(err) });
    cacheLife("minutes");
    return mergeContent({});
  }
}

/** Cache header for public reads: a preview (unpublished drafts) is never stored by a browser or a shared cache. */
export async function publicCacheHeader() {
  return { "cache-control": (await draftMode()).isEnabled ? "private, no-store" : "public, max-age=60" };
}

/** For the admin screens (never cached): live and draft content, and which sections have unpublished changes. */
export async function getContentForAdmin() {
  const rows = await getDb().select().from(schema.contentSections);
  const live = mergeContent(Object.fromEntries(rows.map(r => [r.section, r.data])));
  const draft = mergeContent(Object.fromEntries(rows.map(r => [r.section, r.draft ?? r.data])));
  // a saved draft that ends up the same as the live wording is not a change
  const drafted = (Object.keys(live) as (keyof Content)[]).filter(k => JSON.stringify(live[k]) !== JSON.stringify(draft[k]));
  return { live, draft, drafted };
}

/** For the Prices screen (never cached): the published list and the saved draft, if any. */
export async function getPricingForAdmin() {
  const rows = await getDb().select().from(schema.settings).where(inArray(schema.settings.key, ["pricing", "pricing_draft"]));
  const parse = (k: string) => { const p = PricingSchema.safeParse(rows.find(r => r.key === k)?.value); return p.success ? toPricing(p.data) : null; };
  const live = parse("pricing") ?? DEFAULT_PRICING;
  const draft = parse("pricing_draft");
  const drafted = Boolean(draft) && JSON.stringify({ ...draft, isSample: false }) !== JSON.stringify({ ...live, isSample: false });
  return { live, draft, drafted, current: draft ?? live };
}
