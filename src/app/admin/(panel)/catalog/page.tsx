import type { Metadata } from "next";
import { requireAdminPage } from "@/server/auth";
import { getPricing } from "@/server/site";
import { PageHeader } from "@/components/admin/ui";
import { PricingForm } from "@/components/admin/CatalogEditor";

export const metadata: Metadata = { title: "Prices" };

export default async function CatalogPage() {
  await requireAdminPage("catalog.edit");
  const pricing = await getPricing();
  return (
    <>
      <PageHeader eyebrow="Shop" title="Prices"
        intro={pricing.isSample
          ? "The shop is still using the sample price list. Save this page once with the real prices and every quote, cart and order uses them straight away."
          : "Every quote in the designer, every cart and every order is priced on the server from this list."} />
      <PricingForm initial={pricing} />
    </>
  );
}
