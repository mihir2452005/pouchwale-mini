import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { can, requireAdminPage } from "@/server/auth";
import { CONTENT } from "@/content/registry";
import { getContentForAdmin } from "@/server/site";
import { currentPublished, goesLive, liveDifferences, liveSiteUrl, readLiveSnapshot } from "@/server/live";
import { PageHeader } from "@/components/admin/ui";
import { DraftBadge, PreviewLink, PublishAll } from "@/components/admin/Staging";

export const metadata: Metadata = { title: "Website content" };

export default async function ContentIndex() {
  const admin = await requireAdminPage("content.edit"), sends = goesLive(admin);
  const [{ drafted }, sent, now] = await Promise.all([getContentForAdmin(), readLiveSnapshot(), currentPublished()]);
  // published here earlier, but not on the live website
  const waiting = liveSiteUrl() ? liveDifferences(sent, now).sections.map(k => CONTENT[k as keyof typeof CONTENT]?.label ?? k) : [];
  return (
    <>
      <PageHeader eyebrow="Website" title="Website content"
        intro={`Change any text on the shop from header to footer, the logo, product names, company details and the policies. ${sends ? "“Save and make live” puts a change on the website at once" : "“Save on v1” changes this site and customers’ emails; a superadmin sends it to the live website"}; “Save draft” keeps it, to preview first. Prices are under Prices & sizes.`}
        actions={<><PreviewLink /><PublishAll count={drafted.length} goesLive={sends} /></>} />
      {drafted.length > 0 && (
        <p role="status" className="stamp mb-6 !bg-yellow-tint p-4 text-[15px] font-semibold">
          {drafted.length} {drafted.length === 1 ? "section has" : "sections have"} unpublished changes: {drafted.map(k => CONTENT[k].label).join(", ")}. Visitors still see the live version.
        </p>
      )}
      {waiting.length > 0 && (
        <p role="status" className="stamp mb-6 !bg-pink-tint p-4 text-[15px] font-semibold">
          Published here, but not on the live website yet: {waiting.join(", ")}.{" "}
          {can(admin, "live.publish") && <Link href="/admin/live" className="link-line font-extrabold">Send to live website</Link>}
          {!sends && "A superadmin has to send this."}
        </p>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Object.entries(CONTENT).filter(([key]) => key !== "orderEmail" && key !== "kitEmail").map(([key, s]) => ( // those two are in Customer emails
          <li key={key}>
            <Link href={`/admin/content/${key}`} className="stamp group flex h-full items-center justify-between gap-4 p-5 transition-transform hover:-translate-y-0.5">
              <span><span className="block text-[17px] font-extrabold">{s.label}</span><span className="meta">{Object.keys(s.fields).length} fields</span>
                {drafted.includes(key as keyof typeof CONTENT) && <span className="mt-2 block"><DraftBadge drafted /></span>}</span>
              <ArrowRight size={20} strokeWidth={2.6} aria-hidden className="shrink-0 group-hover:text-pink-shade" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
