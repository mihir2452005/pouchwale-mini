import "server-only";
import type { Metadata } from "next";
import { fillTokens } from "@/content/text";
import type { PolicyId } from "@/lib/nav";
import { SHARE_IMAGE } from "@/lib/seo";
import { getContent, getPricing, rulesOf } from "./site";

/** Title, description and address of a policy's own page, from Admin → Website content → Policies. */
export async function policyMetadata(id: PolicyId): Promise<Metadata> {
  const [content, pricing] = await Promise.all([getContent(), getPricing()]);
  const fill = (s: string) => fillTokens(s, content, {}, rulesOf(pricing));
  const title = fill(content.legal[`${id}Title`]), description = fill(content.legal[`${id}Intro`]), siteName = fill(content.site.titleTemplate);
  return {
    title, description, alternates: { canonical: `/${id}` },
    openGraph: { type: "website", siteName, title, description, url: `/${id}`, locale: "en_IN", images: [SHARE_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE] },
  };
}
