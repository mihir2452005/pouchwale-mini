import type { Metadata } from "next";
import { can, requireAdminPage } from "@/server/auth";
import { getContentForAdmin } from "@/server/site";
import { CONTENT, type ContentKey } from "@/content/registry";
import VisualEditor from "@/components/admin/VisualEditor";

export const metadata: Metadata = { title: "Visual editor" };

/** Sections whose words can be retyped on the page (the parts marked data-edit). */
const TEXT_SECTIONS: ContentKey[] = ["nav", "hero", "sampleKit", "order"];

export default async function VisualPage() {
  const admin = await requireAdminPage("content.edit");
  const { draft, drafted } = await getContentForAdmin();
  const texts: Record<string, string> = {};
  for (const s of TEXT_SECTIONS) {
    for (const [k, f] of Object.entries(CONTENT[s].fields)) {
      const v = (draft[s] as Record<string, unknown>)[k];
      if ((f.type === "text" || f.type === "textarea") && typeof v === "string") texts[`${s}.${k}`] = v;
    }
  }
  return (
    <VisualEditor
      theme={draft.theme}
      layout={draft.layout.elements}
      texts={texts}
      drafted={drafted.filter(k => k === "theme" || k === "layout" || TEXT_SECTIONS.includes(k))}
      labels={Object.fromEntries(Object.entries(CONTENT).map(([k, s]) => [k, s.label]))}
      canSendLive={can(admin, "live.publish")}
    />
  );
}
