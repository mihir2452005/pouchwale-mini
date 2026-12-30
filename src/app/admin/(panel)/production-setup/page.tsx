import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { can, requireAdminPage } from "@/server/auth";
import { getSetupView } from "@/server/production";
import { PageHeader } from "@/components/admin/ui";
import { ProductionSetupEditor } from "@/components/admin/ProductionSetupEditor";

export const metadata: Metadata = { title: "Production setup" };

export default async function ProductionSetupPage() {
  const admin = await requireAdminPage("catalog.edit");
  await connection(); // fresh on every visit: the next number moves with every PO
  return (
    <>
      <PageHeader eyebrow="Production" title="Production setup"
        intro={<>What is printed on a new production order. Codes like DG 1001 are set in <Link className="link-line font-bold" href="/admin/item-codes">Item codes</Link>, and who gets the PO by email in {can(admin, "integrations.manage") ? <Link className="link-line font-bold" href="/admin/team-emails">Team emails</Link> : "Team emails (by a superadmin)"}.</>} />
      <ProductionSetupEditor initial={await getSetupView()} />
    </>
  );
}
