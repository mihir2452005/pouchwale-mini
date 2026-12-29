import { forbidden } from "@/server/errors";
import { json, readBodyLimited, route } from "@/server/http";
import { MAX_IMAGE, saveMedia } from "@/server/media-upload";

/**
 * POST /api/v1/admin/media - an image uploaded in the admin (Website content). The body is the file, its name in X-Name.
 * Not a Server Function: those take at most 1 MB, on every page of the shop too.
 */
export const POST = route(async req => {
  if (req.headers.get("sec-fetch-site") !== "same-origin") throw forbidden();
  let name = "image";
  try { name = decodeURIComponent(req.headers.get("x-name") ?? "") || name; } catch { /* keeps the plain name */ }
  return json(await saveMedia(name, req.headers.get("content-type") ?? "", () => readBodyLimited(req, MAX_IMAGE, "Images can be up to 5 MB.")));
});
