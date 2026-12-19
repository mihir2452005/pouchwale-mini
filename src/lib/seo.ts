/**
 * Search-engine settings, read from the service's environment (Render → Environment).
 *
 * SITE_INDEXABLE=true   only on the live shop once it launches: search engines may list it.
 *                       Anywhere else (the v1 test copy, a developer's computer) the site asks them to stay away.
 * SITE_URL              the public address, e.g. https://mini.example.com, used for the canonical
 *                       address, the sitemap and share links. Falls back to Render's own address.
 *
 * Both are read when the site is built, so change them in Render and redeploy.
 */
export const INDEXABLE = process.env.SITE_INDEXABLE === "true";

export const SITE_URL = (process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000").replace(/\/+$/, "");

/** The share picture (drawn by src/app/(site)/share.png/route.tsx), used by the share tags and the product data. */
export const SHARE_IMAGE = { url: "/share.png", width: 1200, height: 630, alt: "Pouchwale Mini: custom printed stand-up pouches" };
