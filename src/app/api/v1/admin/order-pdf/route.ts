import { z } from "zod";
import { parseSection } from "@/content/validate";
import { confirmationPdf, sampleApprovalPdf, sampleKitPdf, sampleOrder } from "@/server/customer-mail";
import { badRequest, forbidden, unauthorized } from "@/server/errors";
import { resolveCaller, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { getContentForAdmin, getPricing, rulesOf } from "@/server/site";

const Body = z.object({ section: z.enum(["orderPdf", "artworkPdf", "kitPdf"]), values: z.record(z.string(), z.unknown()), items: z.number().int().min(1).max(20) });

/** A made-up sample kit request: with free shipping (1), or with its shipping paid (2). */
const sampleKit = (kind: number, shipping: number) => ({
  ref: "PWM-KIT-000000", createdAt: new Date(), name: "Sample Customer", phone: "9800000000", address: "12 Sample Street, Navrangpura, Ahmedabad", pincode: "380009",
  product: "Coffee beans", ...(kind === 1 ? { amount: null, paymentStatus: null } : { amount: shipping || 9900, paymentStatus: "paid" as const }),
});

/**
 * POST /api/v1/admin/order-pdf — the preview in Admin → Order PDF and Sample kit PDF: the order confirmation, artwork
 * approved or sample kit PDF of a made-up order or request with the wording and colours being typed, saved or not. Nothing is stored.
 */
export const POST = route(async req => {
  const caller = await resolveCaller(req);
  if (caller.kind !== "admin") throw unauthorized();
  if (!caller.admin.permissions.includes("content.edit")) throw forbidden();
  await rateLimit(`order-pdf:${caller.admin.id}`, 300, 600);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw badRequest("Nothing to preview.");
  const [{ draft }, pricing] = await Promise.all([getContentForAdmin(), getPricing()]);
  const { section, values, items } = body.data;
  const content = { ...draft, [section]: { ...draft[section], ...parseSection(section, values) } };
  const rules = rulesOf(pricing);
  const pdf = section === "kitPdf" ? await sampleKitPdf(sampleKit(items, rules.kitShippingPaise), content, rules)
    : section === "artworkPdf" ? await sampleApprovalPdf(items, content, rules)
    : await confirmationPdf(sampleOrder(items), content, rules);
  return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "cache-control": "no-store" } });
});
