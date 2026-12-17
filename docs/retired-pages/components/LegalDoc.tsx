import type { ReactNode } from "react";
import Link from "next/link";
import PageHero from "@/components/layout/PageHero";
import { LEGAL } from "@/lib/nav";

export type LegalSection = { title: string; body: ReactNode };

/**
 * Plain-language policy page. Every policy is a DRAFT written from the rules Pouchwale Mini runs on today;
 * it needs legal review before launch.
 */
export default function LegalDoc({ title, intro, sections, current }: {
  title: string[]; intro: string; sections: LegalSection[]; current: string;
}) {
  return (
    <>
      <PageHero variant="compact" title={title} intro={intro} />
      <section className="container-pw grid gap-12 pb-24 lg:grid-cols-[220px_1fr] lg:gap-16">
        <nav aria-label="Policies" className="lg:sticky lg:top-[128px] lg:self-start">
          <p className="chip !bg-yellow">Draft — pending legal review</p>
          <ul className="mt-6 space-y-3 text-[16px] font-bold">
            {LEGAL.map(([href, label]) => (
              <li key={href}>
                <Link href={href} aria-current={href === current ? "page" : undefined} className="link-line aria-[current=page]:text-pink-shade">{label}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="max-w-[70ch] border-t border-line">
          {sections.map((s, i) => (
            <section key={s.title} className="border-b-2 border-ink/10 py-8">
              <h2 className="pw-h4"><span className="text-pink-shade">{String(i + 1).padStart(2, "0")}</span> {s.title}</h2>
              <div className="mt-4 space-y-3 text-[16px] font-medium leading-[1.7] text-fg2">{s.body}</div>
            </section>
          ))}
        </div>
      </section>
    </>
  );
}
