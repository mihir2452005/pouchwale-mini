import { z } from "zod";
import { parseSection } from "@/content/validate";
import { confirmationPdf, sampleApprovalPdf, sampleOrder } from "@/server/customer-mail";
import { badRequest, forbidden, unauthorized } from "@/server/errors";
import { resolveCaller, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { getContentForAdmin, getPricing, rulesOf } from "@/server/site";

const Body = z.object({ section: z.enum(["orderPdf", "artworkPdf"]), values: z.record(z.string(), z.unknown()), items: z.number().int().min(1).max(20) });

/**
 * POST /api/v1/admin/order-pdf — the preview in Admin → Order PDF: the order confirmation or artwork approved PDF of a
 * sample order with the wording and colours being typed, saved or not. Nothing is stored.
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
  const pdf = section === "artworkPdf" ? await sampleApprovalPdf(items, content, rulesOf(pricing)) : await confirmationPdf(sampleOrder(items), content, rulesOf(pricing));
  return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "cache-control": "no-store" } });
});
