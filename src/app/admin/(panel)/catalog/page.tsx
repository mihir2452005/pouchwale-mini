import type { Metadata } from "next";
import { requireAdminPage } from "@/server/auth";
import { getPricingForAdmin } from "@/server/site";
import { currentPublished, liveDifferences, liveSiteUrl, readLiveSnapshot } from "@/server/live";
import { PageHeader } from "@/components/admin/ui";
import { PricingForm } from "@/components/admin/CatalogEditor";
import { StagingBar } from "@/components/admin/Staging";

export const metadata: Metadata = { title: "Prices & sizes" };

export default async function CatalogPage() {
  await requireAdminPage("catalog.edit");
  const [{ live, current: pricing, drafted }, sent, now] = await Promise.all([getPricingForAdmin(), readLiveSnapshot(), currentPublished()]);
  const waiting = Boolean(liveSiteUrl()) && liveDifferences(sent, now).pricing;
  return (
    <>
      <PageHeader eyebrow="Shop" title="Prices & sizes"
        intro={live.isSample
          ? "The shop is still using the sample price list. Save the real prices as a draft, preview them in the designer, then publish."
          : "Every quote in the designer, every cart and every order is priced on the site from the published list. “Save and make live” puts changes on the website at once; “Save draft” keeps them for later."} />
      <StagingBar target="pricing" drafted={drafted} />
      {waiting && (
        <p role="status" className="stamp mb-6 !bg-pink-tint p-4 text-[15px] font-semibold">
          The live website still has older prices than this list. Press “Save and make live” to send these.
        </p>
      )}
      <PricingForm initial={pricing} />
    </>
  );
}
