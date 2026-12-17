"use client";

import Link from "next/link";
import { LEGAL, menuFrom } from "@/lib/nav";
import Logo from "@/components/ui/Logo";
import LegalLink from "@/components/legal/LegalLink";
import { useCatalog, useContent } from "@/content/SiteProvider";

const head = "text-[12px] font-extrabold uppercase tracking-[0.06em] text-ink";

export default function Footer() {
  const { company, phoneHref } = useCatalog();
  const { nav, site, privacy, cookies, terms } = useContent();
  const titles = { privacy: privacy.title, cookies: cookies.title, terms: terms.title };
  return (
    <footer className="border-t-2 border-ink bg-pink text-white">
      <div className="container-pw grid gap-12 py-16 sm:grid-cols-2 md:py-24 lg:grid-cols-[1.6fr_1fr_1fr_1.2fr]">
        <div className="sm:col-span-2 lg:col-span-1">
          <Logo onColor alt="PouchWale" className="h-16 md:h-20" />
          <p className="pw-h1 mt-8 max-w-[8ch]">{site.footerSlogan}</p>
        </div>
        {menuFrom(nav).map(c => (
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
            <li><a href={phoneHref} className="link-line">{company.phone}</a></li>
            <li><a href={`mailto:${company.email}`} className="link-line">{company.email}</a></li>
          </ul>
        </div>
      </div>

      <div className="border-t-2 border-ink bg-ink">
        <div className="container-pw flex flex-wrap items-center justify-between gap-x-8 gap-y-4 py-6 text-[14px] font-medium text-white/70">
          <p>{company.legal} · {company.address}</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {LEGAL.map(([doc, label]) => <li key={doc}><LegalLink doc={doc} className="link-line">{titles[doc] || label}</LegalLink></li>)}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full page load on purpose: the intro is decided before first paint */}
            <li><a href="/?intro" className="link-line">Replay the intro</a></li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
