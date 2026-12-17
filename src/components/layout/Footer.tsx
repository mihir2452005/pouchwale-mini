import { COMPANY } from "@/lib/catalog";
import { LEGAL } from "@/lib/nav";
import Logo from "@/components/ui/Logo";
import LegalLink from "@/components/legal/LegalLink";

/** A slim closing strip under the three slides: who runs the shop, how to reach us, and the policies. */
export default function Footer() {
  return (
    <footer className="border-t-2 border-ink bg-ink text-white">
      <div className="container-pw flex flex-wrap items-center justify-between gap-x-8 gap-y-5 py-8">
        <Logo onColor alt="Pouchwale Mini" className="h-10" />
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[15px] font-extrabold">
          <li><a href={COMPANY.phoneHref} className="link-line">{COMPANY.phone}</a></li>
          <li><a href={`mailto:${COMPANY.email}`} className="link-line">{COMPANY.email}</a></li>
        </ul>
      </div>
      <div className="border-t-2 border-white/20">
        <div className="container-pw flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-5 text-[14px] font-medium text-white/70">
          <p>{COMPANY.legal} · {COMPANY.address}</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {LEGAL.map(([doc, label]) => <li key={doc}><LegalLink doc={doc} className="link-line">{label}</LegalLink></li>)}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full page load on purpose: the intro is decided before first paint */}
            <li><a href="/?intro" className="link-line">Replay the intro</a></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
