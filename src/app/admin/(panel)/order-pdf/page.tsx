import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage, can } from "@/server/auth";
import { CONTENT } from "@/content/registry";
import type { Section } from "@/content/fields";
import { getContentForAdmin } from "@/server/site";
import { PageHeader } from "@/components/admin/ui";
import { StagingBar } from "@/components/admin/Staging";
import OrderPdfEditor from "@/components/admin/OrderPdfEditor";

export const metadata: Metadata = { title: "Order PDF" };

export default async function OrderPdfPage() {
  const admin = await requireAdminPage("content.edit");
  const { draft, drafted } = await getContentForAdmin();
  return (
    <>
      <PageHeader eyebrow="Orders" title="Order PDF"
        intro="The PDF customers get by email once their order is paid. Change the words and colours and watch the preview; customers get your changes once you publish them."
        actions={<>
          <Link href="/admin/content/orderEmail" className="btn btn-outline">Edit the email text</Link>
          <Link href="/admin/content/brand" className="btn btn-outline">Change the logo</Link>
        </>} />
      <StagingBar target={{ section: "orderPdf" }} drafted={drafted.includes("orderPdf")} preview={false} />
      <OrderPdfEditor section={CONTENT.orderPdf as Section} initial={draft.orderPdf as Record<string, unknown>} canUpload={can(admin, "media.manage")} />
    </>
  );
}
