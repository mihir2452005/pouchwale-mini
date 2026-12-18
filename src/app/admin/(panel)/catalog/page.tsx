import type { Metadata } from "next";
import { requireAdminPage } from "@/server/auth";
import { getPricingForAdmin } from "@/server/site";
import { PageHeader } from "@/components/admin/ui";
import { PricingForm } from "@/components/admin/CatalogEditor";
import { StagingBar } from "@/components/admin/Staging";

export const metadata: Metadata = { title: "Prices" };

export default async function CatalogPage() {
  await requireAdminPage("catalog.edit");
  const { live, current: pricing, drafted } = await getPricingForAdmin();
  return (
    <>
      <PageHeader eyebrow="Shop" title="Prices"
        intro={live.isSample
          ? "The shop is still using the sample price list. Save the real prices as a draft, preview them in the designer, then publish."
          : "Every quote in the designer, every cart and every order is priced on the server from the published list. Saved changes stay a draft until you publish them."} />
      <StagingBar target="pricing" drafted={drafted} />
      <PricingForm initial={pricing} />
    </>
  );
}
