import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { requireAdminPage } from "@/server/auth";
import { getInvoiceSetupView } from "@/server/invoices";
import { portalView } from "@/server/gst-portal";
import { GstPortalEditor } from "@/components/admin/GstPortalEditor";
import { InvoiceSetupEditor } from "@/components/admin/InvoiceSetupEditor";
import { PageHeader } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Invoice setup" };

export default async function InvoiceSetupPage() {
  await requireAdminPage("invoices.setup");
  await connection(); // fresh on every visit: the next number moves with every invoice
  return (
    <>
      <PageHeader eyebrow="Accounts" title="Invoice setup" intro={<>What is printed on every new invoice. Invoices already approved stay as they are. <Link className="link-line font-bold" href="/admin/invoices">Back to Invoices</Link></>} />
      <InvoiceSetupEditor initial={await getInvoiceSetupView()} />
      <GstPortalEditor initial={await portalView()} />
    </>
  );
}
