import { Layers, Package, Ruler, Sparkles } from "lucide-react";
import LeadForm, { type LeadField } from "@/components/ui/LeadForm";
import { getContent, getPricing, rulesOf } from "@/server/site";
import { fillTokens } from "@/content/text";

/** What the kit holds: both pouch styles, both finishes, all three sizes (the words come from Admin → Website content). */
const KIT_LOOK = [
  { icon: Layers, tint: "bg-yellow" },
  { icon: Sparkles, tint: "bg-blue" },
  { icon: Ruler, tint: "bg-orange" },
];

/**
 * Slide 2: the free sample kit, what is in it, and a short form to ask for one.
 * Exactly one screen tall under the top bar; on a screen too short for the whole form, the form scrolls inside its card.
 */
export default async function SampleKit() {
  const [content, pricing] = await Promise.all([getContent(), getPricing()]);
  const t = content.sampleKit;
  const fill = (s: string) => fillTokens(s, content, {}, rulesOf(pricing));
  // the kit is free; sending it may cost something (Admin → Prices), paid in Razorpay's window when the form is sent
  const paid = pricing.kitShippingPaise > 0;
  const IN_KIT = t.kit.map((k, i) => ({ ...KIT_LOOK[i % KIT_LOOK.length], title: fill(k.title), body: fill(k.body) }));
  const FIELDS: LeadField[] = [
    { name: "name", label: t.nameLabel, autoComplete: "name", role: "name" },
    { name: "phone", label: t.phoneLabel, type: "tel", autoComplete: "tel-national", otp: true },
    { name: "address", label: t.addressLabel, type: "textarea", autoComplete: "street-address", wide: true, role: "address" },
    { name: "pincode", label: t.pincodeLabel, autoComplete: "postal-code", pair: true, role: "pincode" },
    { name: "city", label: t.cityLabel, autoComplete: "address-level2", pair: true, role: "city" },
    { name: "email", label: t.emailLabel, type: "email", autoComplete: "email", role: "email" },
    { name: "product", label: t.productLabel, optional: true, hint: fill(t.productHint) || undefined },
  ];
  return (
    <section id="sample-kit" className="flex min-h-[calc(calc(100*var(--svh))-var(--header-h))] flex-col overflow-x-clip bg-pink">
      <div className="container-pw grid flex-1 grid-cols-[minmax(0,1fr)] content-center gap-5 py-6 sm:gap-7 sm:py-9 lg:py-[min(36px,calc(4*var(--svh)))] lg:grid-cols-[0.72fr_1.28fr] lg:items-center lg:gap-8 xl:grid-cols-[0.82fr_1.18fr] xl:gap-16">
        <div className="min-w-0">
          <p data-move="sampleKit.chip" data-edit="sampleKit.chip" className="loud-chip bg-yellow lg:h760:hidden">{t.chip}</p>
          <h2 data-move="sampleKit.head" className="pw-mega mt-[min(20px,calc(2*var(--svh)))] !text-[clamp(30px,min(6.67vw,calc(8.5*var(--svh))),96px)] text-white lg:h760:mt-0">{t.headBefore} {t.headHighlight && <span className="text-yellow">{t.headHighlight}</span>} {t.headAfter}</h2>
          <p data-move="sampleKit.lead" data-edit="sampleKit.lead" className="mt-[min(22px,calc(2.4*var(--svh)))] max-w-[48ch] text-[16px] font-bold leading-[1.45] text-white sm:text-[17px] lg:text-[20px] lg:h820:hidden">
            {fill(t.lead)}
          </p>

          <ul data-move="sampleKit.kit" className="mt-[min(28px,calc(2.6*var(--svh)))] grid gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-1 lg:gap-[min(14px,calc(1.6*var(--svh)))]">
            {IN_KIT.map(({ icon: Icon, title, body, tint }, i) => (
              <li key={title} data-move={`sampleKit.kit-${i + 1}`} className="stamp flex items-center gap-3 p-3 lg:gap-4 lg:px-[min(18px,calc(1.8*var(--svh)))] lg:py-[min(14px,calc(1.5*var(--svh)))]">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 border-ink sm:h-12 sm:w-12 ${tint}`}>
                  <Icon size={20} strokeWidth={2.4} aria-hidden />
                </span>
                <span>
                  <span className="pw-h4 block sm:max-lg:!text-[17px] lg:!text-[22px]">{title}</span>
                  <span className="mt-0.5 block text-[14px] font-semibold leading-[1.35] text-fg2 sm:mt-1 sm:text-[13px] lg:text-[clamp(13px,calc(1.9*var(--svh)),16px)] lg:leading-[1.35]">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* the form is always shown whole: when it is taller than the screen, the slide grows and the page scrolls */}
        <div className="min-w-0">
          <div data-move="sampleKit.form" className="stamp !rounded-[20px] !border-[3px] !shadow-[6px_6px_0_0_var(--pw-ink)] sm:!shadow-[8px_8px_0_0_var(--pw-ink)]">
            <div className="px-5 pt-[min(20px,calc(2.2*var(--svh)))] sm:px-6 lg:px-7">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 border-ink bg-yellow"><Package size={20} strokeWidth={2.4} aria-hidden /></span>
                <h3 className="pw-h3 !text-[clamp(22px,calc(3.4*var(--svh)),30px)]">{t.formTitle}</h3>
              </div>
              <p className="meta mt-2 text-[14px] lg:text-[13px] lg:h820:hidden">{fill(paid ? t.formNotePaid : t.formNote)}</p>
            </div>
            <div className="px-5 pb-[min(22px,calc(2.4*var(--svh)))] pt-[min(16px,calc(1.8*var(--svh)))] sm:px-6 lg:px-7">
              <LeadForm kind="sampleKit" fields={FIELDS} submit={fill(paid ? t.submitPaid : t.submit)} fee={paid ? { label: t.feeLabel, text: fill(t.feeNote) } : undefined} compact
                done={{ title: fill(t.doneTitle), body: fill(t.doneBody), note: fill(t.doneNote) }} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
