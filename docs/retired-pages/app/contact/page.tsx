import type { Metadata } from "next";
import { Mail, MapPin, Phone } from "lucide-react";
import PageHero from "@/components/layout/PageHero";
import Reveal from "@/components/ui/Reveal";
import LeadForm from "@/components/ui/LeadForm";
import { SectionTitle } from "@/components/ui/blocks";
import { COMPANY } from "@/lib/catalog";
import { CALLBACK_TOPICS } from "@/lib/forms";

export const metadata: Metadata = { title: "Contact", description: "Call, write or leave your number — the Pouchwale Mini team will ring you." };

const ROWS = [
  { icon: Phone, label: "Call us", value: COMPANY.phone, href: COMPANY.phoneHref, note: undefined },
  { icon: Mail, label: "Email", value: COMPANY.email, href: `mailto:${COMPANY.email}`, note: undefined },
  { icon: MapPin, label: "Visit", value: COMPANY.address, href: undefined, note: COMPANY.legal },
] as const;

export default function ContactPage() {
  return (
    <>
      <PageHero color="blue" title={["Let’s talk", "shelf impact."]}
        intro="A question about an order, your artwork or which pouch to pick? Call, write, or leave your number and we’ll ring you." />
      <Reveal className="bg-white py-16 md:py-24">
        <div className="container-pw grid gap-16 lg:grid-cols-[1fr_1.4fr]">
          <div>
            <SectionTitle eyebrow="Reach us directly" className="pw-h2" lines={["Call, write", "or drop by."]} />
            <dl data-reveal="stagger" className="mt-10 border-t border-line">
              {ROWS.map(r => (
                <div key={r.label} className="flex gap-5 border-b-2 border-ink/10 py-6">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-line bg-yellow"><r.icon size={20} strokeWidth={2.4} aria-hidden /></span>
                  <div className="min-w-0">
                    <dt className="eyebrow text-fg2">{r.label}</dt>
                    <dd className="mt-2">
                      {r.href
                        ? <a href={r.href} className="link-line break-words text-[20px] font-bold md:text-[22px]">{r.value}</a>
                        : <p className="text-[20px] font-bold leading-[1.3] md:text-[22px]">{r.value}</p>}
                      {r.note && <p className="meta mt-1">{r.note}</p>}
                    </dd>
                  </div>
                </div>
              ))}
            </dl>
          </div>

          <div className="rounded-2xl border border-line bg-yellow-tint p-6 md:p-10">
            <SectionTitle eyebrow="Rather we call you?" className="pw-h2" lines={["Leave your number.", "We’ll ring you."]} />
            <div data-reveal className="mt-8">
              <LeadForm kind="callback" submit="Ring me"
                fields={[
                  { name: "name", label: "Your name", autoComplete: "name" },
                  { name: "phone", label: "Mobile number", type: "tel", autoComplete: "tel" },
                  { name: "topic", label: "What’s it about?", type: "select", options: CALLBACK_TOPICS, wide: true },
                  { name: "message", label: "Anything we should know first?", type: "textarea", optional: true, hint: "An order number or a line about your product helps." },
                ]}
                done={{ title: "Got it.", body: "We have your number. Someone from the Mini team will ring you soon." }} />
            </div>
          </div>
        </div>
      </Reveal>
    </>
  );
}
