import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage } from "@/server/auth";
import { getCatalog, getPricing } from "@/server/site";
import { PageHeader, readParams } from "@/components/admin/ui";
import { CatalogForm, PricingForm } from "@/components/admin/CatalogEditor";

export const metadata: Metadata = { title: "Products & prices" };

export default async function CatalogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage("catalog.edit");
  const { get } = await readParams(searchParams);
  const tab = get("tab") === "prices" ? "prices" : "details";
  const [catalog, pricing] = await Promise.all([getCatalog(), getPricing()]);
  const tabCls = (on: boolean) => `rounded-full px-5 py-2 text-[13px] font-extrabold uppercase ${on ? "bg-ink text-white" : "hover:bg-yellow"}`;
  return (
    <>
      <PageHeader eyebrow="Shop" title="Products & prices"
        intro="The two pouch types, finishes and sizes are fixed by the 3D designer; their names, sizes and prices are yours to change. Every price is checked on the server when an order is placed." />
      <nav aria-label="Sections" className="mb-6 inline-flex rounded-full border-2 border-ink bg-white p-[3px]">
        <Link href="?tab=details" className={tabCls(tab === "details")} aria-current={tab === "details" ? "page" : undefined}>Products & company</Link>
        <Link href="?tab=prices" className={tabCls(tab === "prices")} aria-current={tab === "prices" ? "page" : undefined}>Price list</Link>
      </nav>
      {tab === "details" ? <CatalogForm initial={catalog} /> : <PricingForm catalog={catalog} initial={pricing} />}
    </>
  );
}
