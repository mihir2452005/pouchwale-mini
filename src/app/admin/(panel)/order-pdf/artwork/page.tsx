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

export const metadata: Metadata = { title: "Artwork approved PDF" };

export default async function ArtworkPdfPage() {
  const admin = await requireAdminPage("content.edit"), sends = goesLive(admin);
  const [{ draft, drafted }, live] = await Promise.all([getContentForAdmin(), getLiveForAdmin()]);
  return (
    <>
      <PageHeader eyebrow="Orders" title="Artwork approved PDF"
        intro="The PDF customers get with the artwork approved email, unless you untick it in Customer emails. It lists the approved designs and files, with no prices. The colours are those of the order PDF."
        actions={<>
          {can(admin, "integrations.manage") && <Link href="/admin/customer-emails" className="btn btn-outline">Switch it on or off</Link>}
          <Link href="/admin/order-pdf" className="btn btn-outline">Order PDF and colours</Link>
        </>} />
      <StagingBar target={{ section: "artworkPdf" }} drafted={drafted.includes("artworkPdf")} goesLive={sends} preview={false} />
      <OrderPdfEditor goesLive={sends} sectionKey="artworkPdf" section={CONTENT.artworkPdf as Section} initial={draft.artworkPdf as Record<string, unknown>} canUpload={can(admin, "media.manage")}
        live={live.content.artworkPdf as Record<string, unknown>} tokens={tokenValues(live.content, rulesOf(live.pricing))} />
    </>
  );
}
