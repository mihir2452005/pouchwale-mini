import type { Metadata } from "next";
import { requireAdminPage } from "@/server/auth";
import { getPricingForAdmin } from "@/server/site";
import { currentPublished, goesLive, liveDifferences, liveSiteUrl, readLiveSnapshot } from "@/server/live";
import { capacityToday } from "@/server/capacity";
import { CapacityForm } from "@/components/admin/CapacityForm";
import { PageHeader } from "@/components/admin/ui";
import { PricingForm } from "@/components/admin/CatalogEditor";
import { StagingBar } from "@/components/admin/Staging";

export const metadata: Metadata = { title: "Prices & sizes" };

export default async function CatalogPage() {
  const admin = await requireAdminPage("catalog.edit"), sends = goesLive(admin);
  const [{ live, current: pricing, drafted }, sent, now, capacity] = await Promise.all([getPricingForAdmin(), readLiveSnapshot(), currentPublished(), capacityToday()]);
  const waiting = Boolean(liveSiteUrl()) && liveDifferences(sent, now).pricing;
  return (
    <>
      <PageHeader eyebrow="Shop" title="Prices & sizes"
        intro={live.isSample
          ? "The shop is still using the sample price list. Save the real prices as a draft, preview them in the designer, then publish."
          : "Every quote in the designer, every cart and every order is priced on the site from the published list."} />
      <CapacityForm {...capacity} quantities={live.quantities} canEdit={sends} />
      <StagingBar target="pricing" drafted={drafted} goesLive={sends} />
      {waiting && (
        <p role="status" className="stamp mb-6 !bg-pink-tint p-4 text-[15px] font-semibold">
          The live website still has older prices than this list. {sends ? "Press “Save and make live” to send these." : "A superadmin has to send these: nothing more for you to do."}
        </p>
      )}
      <PricingForm initial={pricing} goesLive={sends} />
    </>
  );
}
