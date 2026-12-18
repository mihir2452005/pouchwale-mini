import { connection } from "next/server";
import { getContent, getPricing, publicCacheHeader, ALL_PRICE_KEYS } from "@/server/site";
import { namesFrom } from "@/content/text";
import { DISPATCH_WORKING_DAYS, FINISHES, PRODUCTS, QTY_TOLERANCE, QUANTITIES, SIZES } from "@/lib/catalog";
import { json, route } from "@/server/http";

/**
 * GET /api/v1/catalog — products, finishes, sizes, quantities, company details and the price list (public:
 * it is what the shop already shows). Prices are in paise per piece; GST and shipping as set in the admin panel.
 */
export const GET = route(async () => {
  await connection();
  const [pricing, content] = await Promise.all([getPricing(), getContent()]);
  const names = namesFrom(content);
  const { legal, address, email, phone } = content.brand;
  const prices = ALL_PRICE_KEYS.map(key => {
    const [product, finish, size, qty] = key.split("|");
    return { product, finish, size, qty: Number(qty), perPiecePaise: pricing.perPiece[key] };
  });
  return json(
    {
      data: {
        products: PRODUCTS.map(p => ({ id: p.id, zipper: p.zipper, ...names.product(p.id) })),
        finishes: FINISHES.map(f => ({ id: f.id, ...names.finish(f.id) })),
        sizes: SIZES.map(s => ({ id: s.id, name: names.size(s.id), dims: pricing.dims[s.id] })),
        quantities: QUANTITIES, company: { legal, address, email, phone },
        rules: { quantityTolerance: QTY_TOLERANCE, dispatchWorkingDays: DISPATCH_WORKING_DAYS },
        gstRate: pricing.gstRate, shippingPaise: pricing.shippingPaise, samplePrices: pricing.isSample, prices,
      },
    },
    { headers: await publicCacheHeader() },
  );
});
