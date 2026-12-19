import { connection } from "next/server";
import { getContent, getPricing, publicCacheHeader, priceKeysFor } from "@/server/site";
import { namesFrom } from "@/content/text";
import { FINISHES, PRODUCTS, SIZES } from "@/lib/catalog";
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
  const prices = priceKeysFor(pricing.quantities).map(key => {
    const [product, finish, size, qty] = key.split("|");
    return { product, finish, size, qty: Number(qty), perPiecePaise: pricing.perPiece[key] };
  });
  return json(
    {
      data: {
        products: PRODUCTS.map(p => ({ id: p.id, zipper: p.zipper, ...names.product(p.id) })),
        finishes: FINISHES.map(f => ({ id: f.id, ...names.finish(f.id) })),
        sizes: SIZES.map(s => ({ id: s.id, name: names.size(s.id), dims: pricing.dims[s.id] })),
        quantities: pricing.quantities, company: { legal, address, email, phone },
        rules: { quantityTolerance: pricing.tolerance, dispatchWorkingDays: pricing.dispatchDays },
        gstRate: pricing.gstRate, shippingPaise: pricing.shippingPaise, samplePrices: pricing.isSample, prices,
      },
    },
    { headers: await publicCacheHeader() },
  );
});
