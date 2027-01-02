import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdminPage, can } from "@/server/auth";
import { CONTENT } from "@/content/registry";
import { isContentKey } from "@/content/validate";
import type { Section } from "@/content/fields";
import { getContentForAdmin, getLiveForAdmin, rulesOf } from "@/server/site";
import { goesLive } from "@/server/live";
import { tokenValues } from "@/content/text";
import { shownNow } from "@/content/fields";
import { PageHeader } from "@/components/admin/ui";
import ContentEditor from "@/components/admin/ContentEditor";
import { StagingBar } from "@/components/admin/Staging";

export const metadata: Metadata = { title: "Edit content" };

export default async function ContentSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const admin = await requireAdminPage("content.edit"), sends = goesLive(admin);
  const key = (await params).section;
  if (!isContentKey(key)) notFound();
  if (key === "orderPdf") redirect("/admin/order-pdf"); // the same fields, with a preview beside them
  if (key === "artworkPdf") redirect("/admin/order-pdf/artwork");
  if (key === "kitPdf") redirect("/admin/kit-pdf");
  if (key === "orderEmail" || key === "kitEmail") redirect("/admin/customer-emails");
  const [{ draft, drafted }, live] = await Promise.all([getContentForAdmin(), getLiveForAdmin()]);
  const rules = rulesOf(live.pricing);
  const section = CONTENT[key] as Section;
  return (
    <>
      <Link href="/admin/content" className="link-action mb-4 text-[14px]"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden /> All sections</Link>
      <PageHeader eyebrow="Website content" title={section.label} intro={section.description} />
      <StagingBar target={{ section: key }} drafted={drafted.includes(key)} goesLive={sends} />
      <ContentEditor goesLive={sends} sectionKey={key} section={section} initial={draft[key] as Record<string, unknown>} canUpload={can(admin, "media.manage")}
        live={live.content[key] as Record<string, unknown>} tokens={tokenValues(live.content, rules)}
        notShown={Object.entries(section.fields).filter(([, f]) => !shownNow(f, rules)).map(([k]) => k)} />
    </>
  );
}
