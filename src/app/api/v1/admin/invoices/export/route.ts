import { audit } from "@/server/audit";
import { blockedFor2fa, can, getAdmin } from "@/server/auth";
import { badRequest, forbidden, unauthorized } from "@/server/errors";
import { route } from "@/server/http";
import { gstFile } from "@/server/invoice-excel";
import { isMonth } from "@/server/invoices";
import { rateLimit } from "@/server/rate-limit";

/** GET /api/v1/admin/invoices/export?month=2026-12 — the month's invoices and credit notes as an Excel file for the GST return. */
export const GET = route(async req => {
  const admin = await getAdmin();
  if (!admin || blockedFor2fa(admin)) throw unauthorized();
  if (!can(admin, "invoices.view")) throw forbidden();
  const month = new URL(req.url).searchParams.get("month") ?? undefined;
  if (!isMonth(month)) throw badRequest("Pick a month.");
  await rateLimit(`export:${admin.id}`, 20, 600);
  const file = await gstFile(month);
  await audit(admin, "export.invoices", undefined, undefined, { month });
  return new Response(new Uint8Array(file), {
    headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="GST-invoices-${month}.xlsx"`, "cache-control": "private, no-store" },
  });
});
