import { z } from "zod";
import { parseSection } from "@/content/validate";
import { confirmationPdf } from "@/server/customer-mail";
import { badRequest, forbidden, unauthorized } from "@/server/errors";
import { resolveCaller, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { getContentForAdmin, getPricing, rulesOf } from "@/server/site";

const Body = z.object({ values: z.record(z.string(), z.unknown()), items: z.number().int().min(1).max(20) });

/** A made-up paid order with this many pouches: the preview never shows a real customer. */
function sampleOrder(count: number) {
  const items = Array.from({ length: count }, (_, i) => {
    const [product, finish, size, qty, variants, perPiece, dims] = ([
      ["standup-zipper", "matte", "m", 1000, 1, 840, { w: 160, h: 240, g: 90 }],
      ["standup", "gloss", "s", 500, 2, 1120, { w: 120, h: 180, g: 70 }],
    ] as const)[i % 2];
    const subtotal = perPiece * qty * variants, gst = Math.round(subtotal * 0.18 / 100) * 100;
    return { product, finish, size, qty, variants, perPiece, dims, description: "", subtotal, gst, shipping: 0, total: subtotal + gst };
  });
  const sum = (k: "subtotal" | "gst" | "total") => items.reduce((a, i) => a + i[k], 0);
  return {
    code: "PWM-000000", razorpayPaymentId: "pay_SAMPLE00000000", placedAt: new Date(), contactName: "Sample Customer", mobile: "9800000000",
    address: "12 Sample Street, Navrangpura", city: "Ahmedabad", pincode: "380009", gstin: "24ABCDE1234F1Z5",
    items, subtotal: sum("subtotal"), gst: sum("gst"), shipping: 0, total: sum("total"),
  };
}

/**
 * POST /api/v1/admin/order-pdf — the preview in Admin → Order PDF: the order confirmation PDF of a sample order with
 * the wording and colours being typed, saved or not. Nothing is stored.
 */
export const POST = route(async req => {
  const caller = await resolveCaller(req);
  if (caller.kind !== "admin") throw unauthorized();
  if (!caller.admin.permissions.includes("content.edit")) throw forbidden();
  await rateLimit(`order-pdf:${caller.admin.id}`, 300, 600);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw badRequest("Nothing to preview.");
  const [{ draft }, pricing] = await Promise.all([getContentForAdmin(), getPricing()]);
  const content = { ...draft, orderPdf: { ...draft.orderPdf, ...parseSection("orderPdf", body.data.values) } };
  const pdf = await confirmationPdf(sampleOrder(body.data.items), content, rulesOf(pricing));
  return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "cache-control": "no-store" } });
});
