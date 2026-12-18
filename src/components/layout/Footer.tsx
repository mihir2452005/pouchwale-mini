"use client";

import { telHref, useContent } from "@/content/SiteProvider";
import { LEGAL } from "@/lib/nav";
import Logo from "@/components/ui/Logo";
import LegalLink from "@/components/legal/LegalLink";

/** A slim closing strip under the three slides: who runs the shop, how to reach us, and the policies (details from Admin → Website content). */
export default function Footer() {
  const { brand, legal } = useContent();
  const legalLabel = (doc: string) => ({ privacy: legal.privacyLabel, cookies: legal.cookiesLabel, terms: legal.termsLabel } as Record<string, string>)[doc] ?? doc;
  return (
    <footer className="border-t-2 border-ink bg-ink text-white">
      <div className="container-pw flex flex-wrap items-center justify-between gap-x-8 gap-y-5 py-8">
        <Logo onColor alt="Pouchwale Mini" className="h-10" />
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[15px] font-extrabold">
          <li><a href={telHref(brand.phone)} className="link-line">{brand.phone}</a></li>
          <li><a href={`mailto:${brand.email}`} className="link-line">{brand.email}</a></li>
        </ul>
      </div>
      <div className="border-t-2 border-white/20">
        <div className="container-pw flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-5 text-[14px] font-medium text-white/70">
          <p>{brand.legal} · {brand.address}</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {LEGAL.map(([doc]) => <li key={doc}><LegalLink doc={doc} className="link-line">{legalLabel(doc)}</LegalLink></li>)}
          </ul>
        </div>
      </div>
    </footer>
  );
}
