"use client";

import { useContent } from "@/content/SiteProvider";
import { LEGAL } from "@/lib/nav";
import Logo from "@/components/ui/Logo";
import LegalLink from "@/components/legal/LegalLink";

/** A slim closing strip under the three slides: who runs the shop and the policies (details from Admin → Website content). */
export default function Footer() {
  const { brand, legal } = useContent();
  const legalLabel = (doc: string) => ({ privacy: legal.privacyLabel, cookies: legal.cookiesLabel, terms: legal.termsLabel } as Record<string, string>)[doc] ?? doc;
  return (
    <footer data-move="footer.all" className="border-t-2 border-ink bg-ink text-white">
      <div className="container-pw flex flex-wrap items-center justify-between gap-x-8 gap-y-5 py-8">
        <span data-move="footer.logo" className="inline-block"><Logo onColor alt={brand.logoAlt} className="h-10" /></span>
      </div>
      <div className="border-t-2 border-white/20">
        <div className="container-pw flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-5 text-[14px] font-medium text-white/70">
          <p data-move="footer.company">{brand.legal} · {brand.address}</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {LEGAL.map(([doc]) => <li key={doc}><LegalLink doc={doc} className="link-line">{legalLabel(doc)}</LegalLink></li>)}
          </ul>
        </div>
      </div>
    </footer>
  );
}
