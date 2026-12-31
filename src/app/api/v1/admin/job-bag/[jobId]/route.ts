import { forbidden, notFound, unauthorized } from "@/server/errors";
import { route } from "@/server/http";
import { blockedFor2fa, can, getAdmin } from "@/server/auth";
import { STAGE_PERMS } from "@/server/permissions";
import { jobBag, jobBagName, jobView } from "@/server/production";

/** GET /api/v1/admin/job-bag/:jobId — the production order of one PO as a PDF, to print. */
export const GET = route<{ params: Promise<{ jobId: string }> }>(async (_req, { params }) => {
  const admin = await getAdmin();
  if (!admin || blockedFor2fa(admin)) throw unauthorized();
  if (!can(admin, ["po.manage", "orders.view", ...STAGE_PERMS])) throw forbidden();
  const { jobId } = await params;
  const job = /^[0-9a-f-]{36}$/i.test(jobId) ? await jobView(jobId) : null;
  if (!job?.po) throw notFound("No such PO.");
  return new Response(new Uint8Array(await jobBag(job)), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${jobBagName(job)}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
});
