import { blockedFor2fa, can, getAdmin } from "@/server/auth";
import { forbidden, notFound, unauthorized } from "@/server/errors";
import { json, readBodyLimited, route } from "@/server/http";
import { MAX_OWN_PDF, adminPdf } from "@/server/invoices";
import { saveOwn } from "@/server/own-invoice";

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

/**
 * POST /api/v1/admin/invoices/:id - the PDF of an invoice or credit note made in the company's own accounts. The body is
 * the file, its number, date and the rest in X-Details (JSON). Not a Server Function: those take at most 1 MB.
 */
export const POST = route<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  if (req.headers.get("sec-fetch-site") !== "same-origin") throw forbidden();
  let details = "";
  try { details = decodeURIComponent(req.headers.get("x-details") ?? ""); } catch { /* refused below */ }
  return json(await saveOwn((await params).id, details, () => readBodyLimited(req, MAX_OWN_PDF, "The PDF can be up to 3 MB.")));
});
