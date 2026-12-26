import { connection } from "next/server";
import { json, route } from "@/server/http";
import { siteVersion } from "@/server/site";

/**
 * GET /api/v1/version — asked by every open shop page every 15 seconds (see components/layout/SiteUpdates.tsx).
 * `build` changes with a new version of the site, `content` with its words, prices or sizes. Both are only fingerprints.
 */
export const GET = route(async () => {
  await connection();
  return json({ build: process.env.PW_BUILD ?? null, content: await siteVersion() });
});
