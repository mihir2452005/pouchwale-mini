import "server-only";
import { createHash } from "node:crypto";
import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";
import { inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, hasDatabase, schema } from "./db";
import { log } from "./errors";
import { fetchLiveSnapshot, isLiveMirror, liveSiteUrl, readLiveSnapshot } from "./live";
import { bridgeContext } from "./bridge";
import { DEFAULT_DIMS, DEFAULT_RULES, FINISHES, PRODUCTS, QUANTITIES, SIZES, type Config, type ShopRules, type SizeDims } from "@/lib/catalog";
import { mergeContent } from "@/content/validate";
import type { Content } from "@/content/registry";

/**
 * The shop's catalog (pouches, finishes, sizes, quantities, company details) is part of the frontend
 * (src/lib/catalog.ts) and is read from there unchanged. What the admin panel controls is the price list:
 * every quote, cart total and order is priced on the server from it.
 */

export const priceKey = (c: Pick<Config, "product" | "finish" | "size" | "qty">) => `${c.product}|${c.finish}|${c.size}|${c.qty}`;
/** Every product × finish × size × quantity combination that needs a price, for the given quantities. */
export const priceKeysFor = (quantities: readonly number[]) => PRODUCTS.flatMap(p => FINISHES.flatMap(f => SIZES.flatMap(s => quantities.map(q =>
  priceKey({ product: p.id, finish: f.id, size: s.id, qty: q })))));
export const ALL_PRICE_KEYS = priceKeysFor(QUANTITIES);

export type PricingData = { perPiece: Record<string, number>; gstRate: number; shippingPaise: number; dims: SizeDims; isSample: boolean;
  /** the database could not be read: the sample list stands in for showing prices, but nothing may be charged from it */
  unavailable?: true } & ShopRules;

const mm = (label: string, min: number, max: number) =>
  z.number({ error: `Enter the ${label} in mm.` }).int(`The ${label} is a whole number of mm.`).min(min, `The ${label} is at least ${min} mm.`).max(max, `The ${label} is at most ${max} mm.`);
const DimsSchema = z.object({ h: mm("height", 40, 1000), w: mm("width", 40, 800), g: mm("gusset", 0, 400) });

const QuantitiesSchema = z.array(
  z.number({ error: "Enter each quantity in pouches." }).int("A quantity is a whole number of pouches.")
    .min(1, "A quantity is at least 1 pouch.").max(1_000_000, "A quantity is at most 10,00,000 pouches."),
).min(1, "Offer at least one quantity.").max(6, "Offer at most 6 quantities.")
  .refine(q => q.every((n, i) => i === 0 || n > q[i - 1]), "List the quantities from smallest to largest, each one different.");

export const PricingSchema = z.object({
  perPiece: z.record(z.string(), z.number().int().min(1).max(10_000_00)),
  gstRate: z.number().min(0).max(0.5),
  shippingPaise: z.number().int().min(0).max(10_000_000),
  // pouch sizes; lists saved before sizes were editable have none and use the built-in ones
  dims: z.object({ s: DimsSchema, m: DimsSchema, l: DimsSchema }).optional(),
  // order rules; lists saved before these were editable have none and use the built-in ones
  quantities: QuantitiesSchema.optional(),
  tolerance: z.number({ error: "Enter the allowance in pouches." }).int("The allowance is a whole number of pouches.")
    .min(0, "The allowance can't be below 0.").max(100_000, "The allowance is at most 1,00,000 pouches.").optional(),
  dispatchDays: z.number({ error: "Enter the dispatch time in working days." }).int("The dispatch time is a whole number of days.")
    .min(1, "The dispatch time is at least 1 working day.").max(90, "The dispatch time is at most 90 working days.").optional(),
  artworkMaxMb: z.number({ error: "Enter the largest artwork file in MB." }).int("The artwork file size is a whole number of MB.")
    .min(1, "The artwork file size is at least 1 MB.").max(2000, "The artwork file size is at most 2,000 MB.").optional(),
  variantPcs: z.number({ error: "Enter the pouches needed for each design." }).int("The pouches for each design is a whole number.")
    .min(1, "Each design needs at least 1 pouch.").max(1_000_000, "Each design needs at most 10,00,000 pouches.").optional(),
  approvalDays: z.number({ error: "Enter the days to approve the artwork in." }).int("The approval time is a whole number of days.")
    .min(1, "The approval time is at least 1 day.").max(90, "The approval time is at most 90 days.").optional(),
  productionDay: z.number({ error: "Enter the working day production starts on." }).int("The production day is a whole number.").min(1, "Production starts on working day 1 at the earliest.").max(90).optional(),
  qualityDay: z.number({ error: "Enter the working day of the quality check." }).int("The quality check day is a whole number.").min(1, "The quality check is on working day 1 at the earliest.").max(90).optional(),
  // Razorpay takes no less than ₹1
  kitShippingPaise: z.number({ error: "Enter the sample kit shipping in rupees." }).int("The sample kit shipping has at most 2 decimals.")
    .min(0, "The sample kit shipping can't be below 0.").max(10_000_00, "The sample kit shipping is at most ₹10,000.")
    .refine(n => n === 0 || n >= 100, "The sample kit shipping is 0 (free) or at least ₹1.").optional(),
}).refine(p => priceKeysFor(p.quantities ?? QUANTITIES).every(k => k in p.perPiece),
  { message: "Every combination needs a price.", path: ["perPiece"] })
  .refine(p => p.productionDay === undefined || p.qualityDay === undefined || p.productionDay <= p.qualityDay,
    { message: "Production must start before the quality check, or on the same day.", path: ["productionDay"] })
  .refine(p => p.qualityDay === undefined || p.qualityDay <= (p.dispatchDays ?? DEFAULT_RULES.dispatchDays),
    { message: "The quality check can't be after the dispatch day.", path: ["qualityDay"] });

/** A stored price list as the shop uses it: built-in sizes and rules where none were saved; prices for quantities no longer offered dropped. */
const toPricing = (p: z.infer<typeof PricingSchema>): PricingData => {
  const quantities = p.quantities ?? DEFAULT_RULES.quantities;
  const keys = priceKeysFor(quantities);
  const dispatchDays = p.dispatchDays ?? DEFAULT_RULES.dispatchDays;
  return {
    perPiece: Object.fromEntries(keys.map(k => [k, p.perPiece[k]])), gstRate: p.gstRate, shippingPaise: p.shippingPaise,
    dims: p.dims ?? DEFAULT_DIMS, quantities, tolerance: p.tolerance ?? DEFAULT_RULES.tolerance,
    dispatchDays, artworkMaxMb: p.artworkMaxMb ?? DEFAULT_RULES.artworkMaxMb,
    variantPcs: p.variantPcs ?? DEFAULT_RULES.variantPcs, approvalDays: p.approvalDays ?? DEFAULT_RULES.approvalDays,
    productionDay: p.productionDay ?? 1, qualityDay: p.qualityDay ?? Math.max(1, dispatchDays - 2),
    kitShippingPaise: p.kitShippingPaise ?? DEFAULT_RULES.kitShippingPaise, isSample: false,
  };
};

/** The order rules from a price list, for the shop's pages. */
export const rulesOf = ({ quantities, tolerance, dispatchDays, artworkMaxMb, variantPcs, approvalDays, productionDay, qualityDay, kitShippingPaise }: PricingData): ShopRules =>
  ({ quantities, tolerance, dispatchDays, artworkMaxMb, variantPcs, approvalDays, productionDay, qualityDay, kitShippingPaise });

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
  return { perPiece, gstRate: 0.18, shippingPaise: 0, dims: DEFAULT_DIMS, ...DEFAULT_RULES, isSample: true };
})();

/** The sample list, where no prices were ever saved. A saved list that can't be used is an error: it may be shown, never charged. */
function standIn(saved: unknown): PricingData {
  if (saved === undefined || saved === null) return DEFAULT_PRICING;
  log("error", "pricing: the saved price list is damaged, so orders are refused. Save the prices again in Admin > Prices & sizes");
  return { ...DEFAULT_PRICING, unavailable: true };
}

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
      return parsed.success ? toPricing(parsed.data) : standIn(snap?.pricing);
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
    return parsed.success ? toPricing(parsed.data) : standIn(pick("pricing_draft") ?? pick("pricing"));
  } catch (err) {
    log("warn", "pricing: database unavailable, using the sample list", { err: String(err) });
    // asked again after 30 seconds. "expire" stays at 5 minutes: anything shorter (such as "seconds") can't be part of a
    // prebuilt page, so a build while the database restarts would fail
    cacheLife({ stale: 30, revalidate: 30, expire: 300 });
    return { ...DEFAULT_PRICING, unavailable: true };
  }
}

/**
 * Website text and logo (Admin → Website content): today's wording overlaid with what admins published.
 * In preview (an admin's draft mode) saved drafts win, so the whole shop can be checked before publishing.
 * Cached, and refreshed the moment an admin publishes; falls back to the built-in wording without a database.
 */
/**
 * The price list an order is charged from. A call bridged from the live shop is priced from what the live shop
 * shows (the last "Publish to live site", or the sample list when nothing was published), so the customer pays
 * exactly what they saw there, even when Admin → Prices has newer prices that are not published to it yet.
 */
export async function pricingForOrder(): Promise<PricingData> {
  if (hasDatabase() && bridgeContext()) {
    const { pricing } = await readLiveSnapshot();
    const parsed = PricingSchema.safeParse(pricing);
    const p = parsed.success ? toPricing(parsed.data) : standIn(pricing);
    if (p.unavailable) throw new Error("pricing: the published price list is damaged");
    return p;
  }
  const p = await getPricing();
  // never charge from the stand-in list a database hiccup produced
  if (p.unavailable) throw new Error("pricing: the price list could not be read");
  return p;
}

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

/**
 * What the live website shows right now, for the admin screens (never cached): what was last sent to it, or what is
 * published here when this server is the only site.
 */
export async function getLiveForAdmin() {
  if (!liveSiteUrl()) return { content: (await getContentForAdmin()).live, pricing: (await getPricingForAdmin()).live };
  const sent = await readLiveSnapshot();
  const p = PricingSchema.safeParse(sent.pricing);
  return { content: mergeContent(sent.content), pricing: p.success ? toPricing(p.data) : DEFAULT_PRICING };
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

/**
 * A fingerprint of everything an admin can publish (words, logo, colours, prices, sizes), so an open page can tell that
 * it is out of date. null while the price list can't be read: a page must not swap its real prices for the stand-in list.
 */
export async function siteVersion(): Promise<string | null> {
  const [content, pricing] = await Promise.all([getContent(), getPricing()]);
  if (pricing.unavailable) return null;
  return createHash("sha256").update(JSON.stringify([content, pricing])).digest("base64url").slice(0, 16);
}
