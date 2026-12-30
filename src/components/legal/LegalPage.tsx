"use client";

import { useContent } from "@/content/SiteProvider";
import type { PolicyId } from "@/lib/nav";
import { useLegalDocs } from "./docs";
import LegalText from "./LegalText";

/** One policy as a page of its own (/privacy, /cookies, /terms): for search engines, shared links and payment companies. */
export default function LegalPage({ id }: { id: PolicyId }) {
  const doc = useLegalDocs().find(d => d.id === id)!;
  const { legal } = useContent();
  return (
    <article>
      <header className="border-b-2 border-ink bg-orange">
        <div className="container-pw py-10 md:py-14">
          {legal.badge && <p className="chip !bg-yellow">{legal.badge}</p>}
          <h1 className="pw-h2 mt-4 text-white">{doc.title}</h1>
        </div>
      </header>
      <div className="container-pw pb-20">
        <div className="max-w-[760px]"><LegalText doc={doc} heading="h2" /></div>
      </div>
    </article>
  );
}
