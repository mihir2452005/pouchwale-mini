import { connection } from "next/server";
import { getContent } from "@/server/site";
import { isContentKey } from "@/content/validate";
import { notFound } from "@/server/errors";
import { json, route } from "@/server/http";

/**
 * GET /api/v1/content — all website text (public: it is on the website already).
 * GET /api/v1/content?section=hero — one section. Image fields hold a media id: fetch it from /api/v1/media/:id.
 */
export const GET = route(async req => {
  await connection();
  const content = await getContent();
  const section = new URL(req.url).searchParams.get("section");
  if (section) {
    if (!isContentKey(section)) throw notFound("No such section.");
    return json({ data: content[section] }, { headers: { "cache-control": "public, max-age=60" } });
  }
  return json({ data: content }, { headers: { "cache-control": "public, max-age=60" } });
});
