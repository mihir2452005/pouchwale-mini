import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

/** /sitemap.xml: every page search engines should list. The shop is one page today; add new landing pages here. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${SITE_URL}/`, lastModified: new Date(), changeFrequency: "weekly", priority: 1 }];
}
