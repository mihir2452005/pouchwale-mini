import { eq } from "drizzle-orm";
import { getDb, schema } from "@/server/db";
import { forbidden, notFound, unauthorized } from "@/server/errors";
import { route } from "@/server/http";
import { blockedFor2fa, can, getAdmin } from "@/server/auth";
import { openArtworkFile } from "@/server/artwork";
import { worksOn } from "@/server/designers";
import { audit } from "@/server/audit";
import { DESIGN_PERMS, STAGE_PERMS } from "@/server/permissions";

/**
 * GET /api/v1/admin/artwork/:fileId — downloads a customer's artwork file (admins who can view orders or manage artwork, and the order's own designer; the production stages and the PO manager only get the design to print).
 * ?view=1: read by the safe preview, which draws it as a picture; only the audit log tells the two apart.
 */
export const GET = route<{ params: Promise<{ fileId: string }> }>(async (req, { params }) => {
  const admin = await getAdmin();
  if (!admin || blockedFor2fa(admin)) throw unauthorized();
  const makes = can(admin, ["po.manage", ...STAGE_PERMS]);
  if (!makes && !can(admin, ["orders.view", ...DESIGN_PERMS])) throw forbidden();
  const { fileId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(fileId)) throw notFound();
  const found = await openArtworkFile(fileId);
  const all = !!found && (can(admin, "orders.view") || (await worksOn(admin, found.file.orderId)));
  if (!found || (!all && (!makes || found.file.kind === "customer"))) throw notFound("No such file.");
  const [order] = await getDb().select({ code: schema.orders.code }).from(schema.orders).where(eq(schema.orders.id, found.file.orderId)).limit(1);
  const name = `${order?.code ?? "order"}-${found.file.name}`;
  await audit(admin, new URL(req.url).searchParams.get("view") === "1" ? "artwork.view" : "artwork.download", order?.code ?? fileId, undefined, { file: found.file.name, size: found.file.size });
  return new Response(found.stream, {
    headers: {
      // always a download, never shown in the admin's browser (a file could be anything)
      "content-type": "application/octet-stream",
      "content-length": String(found.file.size),
      "content-disposition": `attachment; filename="${name.replace(/[^\w.() -]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
});
