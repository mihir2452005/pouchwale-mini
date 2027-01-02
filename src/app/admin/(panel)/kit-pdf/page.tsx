import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage, can } from "@/server/auth";
import { CONTENT } from "@/content/registry";
import type { Section } from "@/content/fields";
import { getContentForAdmin, getLiveForAdmin, rulesOf } from "@/server/site";
import { goesLive } from "@/server/live";
import { tokenValues } from "@/content/text";
import { PageHeader } from "@/components/admin/ui";
import { StagingBar } from "@/components/admin/Staging";
import OrderPdfEditor from "@/components/admin/OrderPdfEditor";

export const metadata: Metadata = { title: "Sample kit PDF" };

export default async function KitPdfPage() {
  const admin = await requireAdminPage("content.edit"), sends = goesLive(admin);
  const [{ draft, drafted }, live] = await Promise.all([getContentForAdmin(), getLiveForAdmin()]);
  return (
    <>
      <PageHeader eyebrow="Sample kits" title="Sample kit PDF"
        intro="The PDF customers get by email when they ask for a free sample kit. Change the words and colours and watch the preview; customers get your changes once you publish them."
        actions={<>
          {can(admin, "integrations.manage") && <Link href="/admin/customer-emails" className="btn btn-outline">Edit the email</Link>}
          <Link href="/admin/content/sampleKit" className="btn btn-outline">Edit what is in the kit</Link>
          <Link href="/admin/content/brand" className="btn btn-outline">Change the logo</Link>
        </>} />
      <StagingBar target={{ section: "kitPdf" }} drafted={drafted.includes("kitPdf")} goesLive={sends} preview={false} />
      <OrderPdfEditor goesLive={sends} sectionKey="kitPdf" section={CONTENT.kitPdf as Section} initial={draft.kitPdf as Record<string, unknown>} canUpload={can(admin, "media.manage")}
        live={live.content.kitPdf as Record<string, unknown>} tokens={tokenValues(live.content, rulesOf(live.pricing))} />
    </>
  );
}
