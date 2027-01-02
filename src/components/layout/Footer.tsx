"use client";

import { Plus } from "lucide-react";
import { useContent, useFill } from "@/content/SiteProvider";
import RichText from "@/content/RichText";
import { LEGAL } from "@/lib/nav";
import Logo from "@/components/ui/Logo";
import LegalLink from "@/components/legal/LegalLink";

/** Opening a question closes the one open before it. When that one is higher up, the page would jump: keep the tapped question where it is. */
function holdStill(question: HTMLElement) {
  const before = question.getBoundingClientRect().top;
  requestAnimationFrame(() => window.scrollBy({ top: question.getBoundingClientRect().top - before, behavior: "instant" }));
}

/** The closing strip under the three slides: common questions, who runs the shop and the policies (details from Admin → Website content). */
export default function Footer() {
  const { brand, faq, legal } = useContent();
  const fill = useFill();
  // two columns on larger screens, read down the first and then the second; one list on a phone
  const questions = faq.questions.filter(q => q.question.trim() && q.answer.trim());
  const half = Math.ceil(questions.length / 2);
  const columns = [questions.slice(0, half), questions.slice(half)].filter(c => c.length);
  const legalLabel = (doc: string) => ({ privacy: legal.privacyLabel, cookies: legal.cookiesLabel, terms: legal.termsLabel } as Record<string, string>)[doc] ?? doc;
  return (
    <footer data-move="footer.all" className="border-t-2 border-ink bg-ink text-white">
      <div className="container-pw flex flex-wrap items-center justify-between gap-x-8 gap-y-5 py-8">
        <span data-move="footer.logo" className="inline-block"><Logo onColor alt={brand.logoAlt} className="h-12" /></span>
      </div>
      {questions.length > 0 && (
        <section id="faq" data-move="footer.faq" aria-labelledby="faq-title" className="container-pw pb-10 [overflow-anchor:none] [overflow-wrap:anywhere]">
          <h2 id="faq-title" className="pw-h2 !text-yellow">{fill(faq.title)}</h2>
          <div className="mt-4 grid items-start gap-x-14 lg:grid-cols-2">
            {columns.map((list, c) => (
              <div key={c}>
                {list.map((q, i) => (
                  <details key={i} name="faq" className="group border-b-2 border-white/25">
                    <summary onClick={e => holdStill(e.currentTarget)} className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3.5 text-[16px] font-extrabold leading-snug transition-colors hover:text-yellow group-open:text-yellow sm:text-[17px] [&::-webkit-details-marker]:hidden">
                      {fill(q.question)}
                      <Plus size={22} strokeWidth={3} aria-hidden className="shrink-0 text-yellow transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none" />
                    </summary>
                    <RichText text={q.answer} className="max-w-[62ch] space-y-3 pb-5 text-[16px] font-medium leading-[1.6] text-white/80 [&_li]:relative [&_li]:pl-5 [&_li]:before:absolute [&_li]:before:left-0 [&_li]:before:font-black [&_li]:before:text-yellow [&_li]:before:content-['•']"
                      linkClass="py-1.5 font-extrabold text-yellow underline underline-offset-4 hover:text-white" />
                  </details>
                ))}
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="border-t-2 border-white/20">
        <div className="container-pw flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-5 text-[14px] font-medium text-white/70">
          <p data-move="footer.company">{brand.legal} · {brand.address}</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-1">
            {LEGAL.map(([doc]) => <li key={doc}><LegalLink doc={doc} className="link-line inline-block pt-1.5">{legalLabel(doc)}</LegalLink></li>)}
          </ul>
        </div>
      </div>
    </footer>
  );
}
