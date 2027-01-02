import { connection } from "next/server";
import { json, route } from "@/server/http";
import { siteVersion } from "@/server/site";
import { fullForShop } from "@/server/capacity";

/**
 * GET /api/v1/version — asked by every open shop page every 15 seconds (see components/layout/SiteUpdates.tsx).
 * `build` changes with a new version of the site, `content` with its words, prices or sizes. Both are only fingerprints.
 * `full` lists the quantities whose machine time is booked for today.
 */
export const GET = route(async () => {
  await connection();
  const [content, full] = await Promise.all([siteVersion(), fullForShop()]);
  return json({ build: process.env.PW_BUILD ?? null, content, full });
});
