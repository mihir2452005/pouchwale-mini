"use client";

import { Mail, MapPin, Phone } from "lucide-react";
import LeadForm from "@/components/ui/LeadForm";
import { useReveals } from "@/animations/gsap";
import { useCatalog, useContent } from "@/content/SiteProvider";

const rowsFor = (COMPANY: { phone: string; email: string; address: string; legal: string; phoneHref: string }) => [
  { icon: Phone, label: "Call us", value: COMPANY.phone, href: COMPANY.phoneHref as string | undefined, note: undefined as string | undefined },
  { icon: Mail, label: "Email", value: COMPANY.email, href: `mailto:${COMPANY.email}`, note: undefined },
  { icon: MapPin, label: "Visit", value: COMPANY.address, href: undefined, note: COMPANY.legal },
];

/** Call, write, or leave a number — on the home page, so nobody has to go looking for a contact page. */
export default function Contact() {
  const scope = useReveals<HTMLElement>();
  const cat = useCatalog();
  const { contact: c } = useContent();
  const ROWS = rowsFor({ ...cat.company, phoneHref: cat.phoneHref });
  return (
    <section id="contact" ref={scope} className="border-t-2 border-ink bg-orange py-24 md:py-32">
      <div className="container-pw grid gap-12 lg:grid-cols-[1fr_1.25fr] lg:gap-16">
        <div>
          <p data-reveal className="eyebrow flex items-center gap-3"><span aria-hidden className="h-px w-10" />{c.eyebrow}</p>
          <h2 data-reveal="lines" className="pw-h1 mt-6 text-white">
            <span className="line-mask"><span>{c.heading1}</span></span>
            <span className="line-mask"><span className="text-yellow">{c.heading2}</span></span>
          </h2>
          <p data-reveal="text" className="lead mt-6 max-w-[40ch]">{c.intro}</p>
          <dl data-reveal="stagger" className="mt-10 border-t-2 border-ink">
            {ROWS.map(r => (
              <div key={r.label} className="flex gap-5 border-b-2 border-ink py-5">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full border-2 border-ink bg-yellow"><r.icon size={20} strokeWidth={2.4} aria-hidden /></span>
                <div className="min-w-0">
                  <dt className="eyebrow">{r.label}</dt>
                  <dd className="mt-1.5">
                    {r.href
                      ? <a href={r.href} className="link-line break-words text-[20px] font-bold">{r.value}</a>
                      : <p className="text-[20px] font-bold leading-[1.3]">{r.value}</p>}
                    {r.note && <p className="mt-1 text-[14px] font-semibold">{r.note}</p>}
                  </dd>
                </div>
              </div>
            ))}
          </dl>
        </div>

        <div data-reveal className="stamp self-start p-6 md:p-10">
          <p className="pw-h3">{c.formTitle}</p>
          <p className="meta mt-3 !text-[16px]">{c.formIntro}</p>
          <div className="mt-8">
            <LeadForm kind="callback" submit={c.submit}
              fields={[
                { name: "name", label: "Your name", autoComplete: "name" },
                { name: "phone", label: "Mobile number", type: "tel", autoComplete: "tel" },
                { name: "topic", label: "What’s it about?", type: "select", options: c.topics.filter(Boolean), wide: true },
                { name: "message", label: "Anything we should know first?", type: "textarea", optional: true, hint: "An order number or a line about your product helps." },
              ]}
              done={{ title: c.doneTitle, body: c.doneBody }} />
          </div>
        </div>
      </div>
    </section>
  );
}
