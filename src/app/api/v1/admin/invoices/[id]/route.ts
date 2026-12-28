import { blockedFor2fa, can, getAdmin } from "@/server/auth";
import { forbidden, notFound, unauthorized } from "@/server/errors";
import { route } from "@/server/http";
import { adminPdf } from "@/server/invoices";

/**
 * GET /api/v1/admin/invoices/:id — an invoice or credit note as a PDF; ?copies=3 for the original, duplicate and
 * triplicate. A draft comes out marked as one. Dispatch may print approved ones, to go with the parcel.
 */
export const GET = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const admin = await getAdmin();
  if (!admin || blockedFor2fa(admin)) throw unauthorized();
  const sees = can(admin, "invoices.view");
  if (!sees && !can(admin, "production.dispatch")) throw forbidden();
  const file = await adminPdf((await params).id, { three: new URL(req.url).searchParams.get("copies") === "3", approvedOnly: !sees });
  if (!file) throw notFound("No such invoice.");
  return new Response(new Uint8Array(file.pdf), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${file.name}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
});
