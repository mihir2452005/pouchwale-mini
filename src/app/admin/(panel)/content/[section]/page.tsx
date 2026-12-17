import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAdminPage, can } from "@/server/auth";
import { CONTENT } from "@/content/registry";
import { isContentKey } from "@/content/validate";
import type { Section } from "@/content/fields";
import { getContent } from "@/server/site";
import { PageHeader } from "@/components/admin/ui";
import ContentEditor from "@/components/admin/ContentEditor";

export const metadata: Metadata = { title: "Edit content" };

export default async function ContentSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const admin = await requireAdminPage("content.edit");
  const key = (await params).section;
  if (!isContentKey(key)) notFound();
  const content = await getContent();
  const section = CONTENT[key] as Section;
  return (
    <>
      <Link href="/admin/content" className="link-action mb-4 text-[14px]"><ArrowLeft size={16} strokeWidth={2.4} aria-hidden /> All sections</Link>
      <PageHeader eyebrow="Website content" title={section.label} intro={section.description} />
      <ContentEditor sectionKey={key} section={section} initial={content[key] as Record<string, unknown>} canUpload={can(admin, "media.manage")} />
    </>
  );
}
