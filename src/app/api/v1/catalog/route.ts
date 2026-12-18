import { connection } from "next/server";
import { getPricing, ALL_PRICE_KEYS } from "@/server/site";
import { COMPANY, DISPATCH_WORKING_DAYS, FINISHES, PRODUCTS, QTY_TOLERANCE, QUANTITIES, SIZES } from "@/lib/catalog";
import { json, route } from "@/server/http";

/**
 * GET /api/v1/catalog — products, finishes, sizes, quantities, company details and the price list (public:
 * it is what the shop already shows). Prices are in paise per piece; GST and shipping as set in the admin panel.
 */
export const GET = route(async () => {
  await connection();
  const pricing = await getPricing();
  const prices = ALL_PRICE_KEYS.map(key => {
    const [product, finish, size, qty] = key.split("|");
    return { product, finish, size, qty: Number(qty), perPiecePaise: pricing.perPiece[key] };
  });
  return json(
    {
      data: {
        products: PRODUCTS, finishes: FINISHES, sizes: SIZES, quantities: QUANTITIES, company: COMPANY,
        rules: { quantityTolerance: QTY_TOLERANCE, dispatchWorkingDays: DISPATCH_WORKING_DAYS },
        gstRate: pricing.gstRate, shippingPaise: pricing.shippingPaise, samplePrices: pricing.isSample, prices,
      },
    },
    { headers: { "cache-control": "public, max-age=60" } },
  );
});
