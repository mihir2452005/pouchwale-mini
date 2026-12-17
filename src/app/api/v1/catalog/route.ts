import { connection } from "next/server";
import { getCatalog, getPricing } from "@/server/site";
import { ALL_PRICE_KEYS, QUANTITIES } from "@/lib/catalog";
import { json, route } from "@/server/http";

/**
 * GET /api/v1/catalog — products, finishes, sizes, quantities, company details and the price list (public:
 * it is what the shop already shows). Prices are in paise per piece; GST and shipping as set in the admin panel.
 */
export const GET = route(async () => {
  await connection();
  const [catalog, pricing] = await Promise.all([getCatalog(), getPricing()]);
  const prices = ALL_PRICE_KEYS.map(key => {
    const [product, finish, size, qty] = key.split("|");
    return { product, finish, size, qty: Number(qty), perPiecePaise: pricing.perPiece[key] };
  });
  return json(
    { data: { ...catalog, quantities: QUANTITIES, gstRate: pricing.gstRate, shippingPaise: pricing.shippingPaise, prices } },
    { headers: { "cache-control": "public, max-age=60" } },
  );
});
