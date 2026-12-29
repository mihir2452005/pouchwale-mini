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
    <section id="sample-kit" className="flex h-[calc(100svh-78px)] min-h-[560px] flex-col overflow-hidden bg-pink">
      <div className="container-pw grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-[min(16px,2svh)] py-[min(18px,2.2svh)] sm:gap-[min(28px,3svh)] sm:py-[min(36px,4svh)] lg:grid-cols-[0.72fr_1.28fr] lg:grid-rows-[minmax(0,1fr)] lg:items-center lg:gap-8 xl:grid-cols-[0.82fr_1.18fr] xl:gap-16">
        <div className="min-w-0">
          <p data-move="sampleKit.chip" data-edit="sampleKit.chip" className="loud-chip bg-yellow [@media(max-height:760px)]:hidden">{t.chip}</p>
          <h2 data-move="sampleKit.head" className="pw-mega mt-[min(20px,2svh)] !text-[clamp(30px,min(6.67vw,8.5svh),96px)] text-white [@media(max-height:760px)]:mt-0">{t.headBefore} {t.headHighlight && <span className="text-yellow">{t.headHighlight}</span>} {t.headAfter}</h2>
          <p data-move="sampleKit.lead" data-edit="sampleKit.lead" className="mt-[min(22px,2.4svh)] hidden max-w-[48ch] text-[17px] font-bold leading-[1.45] text-white lg:block lg:text-[20px] [@media(max-height:820px)]:hidden">
            {fill(t.lead)}
          </p>

          <ul data-move="sampleKit.kit" className="mt-[min(28px,2.6svh)] grid grid-cols-3 gap-2.5 sm:gap-4 lg:grid-cols-1 lg:gap-[min(14px,1.6svh)] max-sm:[@media(max-height:700px)]:hidden">
            {IN_KIT.map(({ icon: Icon, title, body, tint }, i) => (
              <li key={title} data-move={`sampleKit.kit-${i + 1}`} className="stamp flex flex-col items-center gap-2 p-2.5 text-center sm:flex-row sm:gap-3 sm:p-3 sm:text-left lg:items-center lg:gap-4 lg:px-[min(18px,1.8svh)] lg:py-[min(14px,1.5svh)]">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 border-ink sm:h-12 sm:w-12 ${tint}`}>
                  <Icon size={20} strokeWidth={2.4} aria-hidden />
                </span>
                <span>
                  <span className="pw-h4 block max-sm:!text-[13px] max-sm:!leading-[1.1] lg:!text-[22px]">{title}</span>
                  <span className="mt-0.5 block text-[11px] font-semibold leading-[1.3] text-fg2 sm:mt-1 sm:text-[13px] lg:text-[clamp(13px,1.9svh,16px)] lg:leading-[1.35] max-sm:[@media(max-height:740px)]:hidden sm:max-lg:[@media(max-height:1100px)]:hidden">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* the form card never grows past the slide: when the screen is short, the form scrolls inside it */}
        <div className="flex min-h-0 min-w-0 flex-col justify-center lg:h-full">
          <div data-move="sampleKit.form" className="stamp flex min-h-0 flex-col !rounded-[20px] !border-[3px] !shadow-[6px_6px_0_0_var(--pw-ink)] sm:!shadow-[8px_8px_0_0_var(--pw-ink)]">
            <div className="shrink-0 px-5 pt-[min(20px,2.2svh)] sm:px-6 lg:px-7">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-full border-2 border-ink bg-yellow"><Package size={20} strokeWidth={2.4} aria-hidden /></span>
                <h3 className="pw-h3 !text-[clamp(22px,3.4svh,30px)]">{t.formTitle}</h3>
              </div>
              <p className="meta mt-2 text-[13px] [@media(max-height:820px)]:hidden max-lg:[@media(max-height:1100px)]:hidden">{fill(paid ? t.formNotePaid : t.formNote)}</p>
            </div>
            <div data-scroll-box className="min-h-0 overflow-y-auto px-5 pb-[min(22px,2.4svh)] pt-[min(16px,1.8svh)] sm:px-6 lg:px-7">
              <LeadForm kind="sampleKit" fields={FIELDS} submit={fill(paid ? t.submitPaid : t.submit)} fee={paid ? { label: t.feeLabel, text: fill(t.feeNote) } : undefined} compact
                done={{ title: fill(t.doneTitle), body: fill(t.doneBody), note: fill(t.doneNote) }} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
