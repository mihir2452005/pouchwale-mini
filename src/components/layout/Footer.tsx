import Link from "next/link";
import { COMPANY } from "@/lib/catalog";
import { LEGAL, MENU } from "@/lib/nav";
import Logo from "@/components/ui/Logo";
import LegalLink from "@/components/legal/LegalLink";

const head = "text-[12px] font-extrabold uppercase tracking-[0.06em] text-ink";

export default function Footer() {
  return (
    <footer className="border-t-2 border-ink bg-pink text-white">
      <div className="container-pw grid gap-12 py-16 sm:grid-cols-2 md:py-24 lg:grid-cols-[1.6fr_1fr_1fr_1.2fr]">
        <div className="sm:col-span-2 lg:col-span-1">
          <Logo onColor alt="PouchWale" className="h-16 md:h-20" />
          <p className="pw-h1 mt-8 max-w-[8ch]">Leave your mark.</p>
        </div>
        {MENU.map(c => (
          <div key={c.title}>
            <p className={head}>{c.title}</p>
            <ul className="mt-4 space-y-3 text-[19px] font-extrabold">
              {c.links.map(([href, label]) => <li key={href}><Link href={href} className="link-line">{label}</Link></li>)}
            </ul>
          </div>
        ))}
        <div>
          <p className={head}>Talk to us</p>
          <ul className="mt-4 space-y-3 text-[19px] font-extrabold">
            <li><a href={COMPANY.phoneHref} className="link-line">{COMPANY.phone}</a></li>
            <li><a href={`mailto:${COMPANY.email}`} className="link-line">{COMPANY.email}</a></li>
          </ul>
        </div>
      </div>

      <div className="border-t-2 border-ink bg-ink">
        <div className="container-pw flex flex-wrap items-center justify-between gap-x-8 gap-y-4 py-6 text-[14px] font-medium text-white/70">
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
