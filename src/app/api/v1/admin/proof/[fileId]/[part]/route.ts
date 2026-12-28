import { forbidden, notFound, unauthorized } from "@/server/errors";
import { json, readBodyLimited, route } from "@/server/http";
import { blockedFor2fa, can, getAdmin } from "@/server/auth";
import { PART_BYTES } from "@/server/artwork";
import { DESIGN_PERMS } from "@/server/permissions";
import { saveProofPart } from "@/server/production";

/** PUT /api/v1/admin/proof/:fileId/:part — one piece (up to 4 MB) of the company-format design a designer is uploading. */
export const PUT = route<{ params: Promise<{ fileId: string; part: string }> }>(async (req, { params }) => {
  const admin = await getAdmin();
  if (!admin || blockedFor2fa(admin)) throw unauthorized();
  if (!can(admin, DESIGN_PERMS)) throw forbidden();
  // browsers always send Origin on a PUT: only this site's own pages may upload with the admin's login
  let host: string;
  try { host = new URL(req.headers.get("origin") ?? "").host; } catch { throw forbidden(); }
  if (host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) throw forbidden();
  const { fileId, part } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(fileId) || !/^\d{1,6}$/.test(part)) throw notFound();
  await saveProofPart(fileId, Number(part), await readBodyLimited(req, PART_BYTES), admin);
  return json({ ok: true });
});
