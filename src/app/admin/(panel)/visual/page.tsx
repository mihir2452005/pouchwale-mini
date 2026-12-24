import type { Metadata } from "next";
import { can, requireAdminPage } from "@/server/auth";
import { getContentForAdmin, getLiveForAdmin, rulesOf } from "@/server/site";
import { CONTENT } from "@/content/registry";
import { shownNow, type Field } from "@/content/fields";
import { textEntries } from "@/content/textKeys";
import VisualEditor from "@/components/admin/VisualEditor";

export const metadata: Metadata = { title: "Visual editor" };

export default async function VisualPage() {
  const admin = await requireAdminPage("content.edit");
  const [{ draft, drafted }, live] = await Promise.all([getContentForAdmin(), getLiveForAdmin()]);
  const rules = rulesOf(live.pricing);
  const onSite = (key: string) => { const [s, f] = key.split("."); return shownNow((CONTENT as Record<string, { fields: Record<string, Field> }>)[s].fields[f], rules); };
  // every piece of words the website shows now, as saved (with {days} and the like), so any of it can be retyped
  const entries = textEntries(draft).filter(e => onSite(e.key));
  return (
    <VisualEditor
      theme={draft.theme}
      layout={draft.layout.elements}
      texts={Object.fromEntries(entries.map(e => [e.key, e.value]))}
      textInfo={Object.fromEntries(entries.map(e => [e.key, { label: e.label, long: e.long }]))}
      drafted={drafted}
      labels={Object.fromEntries(Object.entries(CONTENT).map(([k, s]) => [k, s.label]))}
      canSendLive={can(admin, "live.publish")}
    />
  );
}
