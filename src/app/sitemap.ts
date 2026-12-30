import type { MetadataRoute } from "next";
import { LEGAL } from "@/lib/nav";
import { SITE_URL } from "@/lib/seo";

/** /sitemap.xml: every page search engines should list. The shop is one page, plus the policies; add new landing pages here.
 * No lastModified: a date that is not the real day of the last change makes search engines ignore it. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    ...LEGAL.map(([id]) => ({ url: `${SITE_URL}/${id}`, changeFrequency: "yearly" as const, priority: 0.2 })),
  ];
}
