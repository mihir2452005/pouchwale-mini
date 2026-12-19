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

/** Slide 2: the free sample kit, what is in it, and a short form to ask for one. */
export default async function SampleKit() {
  const [content, pricing] = await Promise.all([getContent(), getPricing()]);
  const t = content.sampleKit;
  const fill = (s: string) => fillTokens(s, content, {}, rulesOf(pricing));
  const IN_KIT = t.kit.map((k, i) => ({ ...KIT_LOOK[i % KIT_LOOK.length], title: fill(k.title), body: fill(k.body) }));
  const FIELDS: LeadField[] = [
    { name: "name", label: t.nameLabel, autoComplete: "name" },
    { name: "phone", label: t.phoneLabel, type: "tel", autoComplete: "tel-national", otp: true },
    { name: "address", label: t.addressLabel, type: "textarea", autoComplete: "street-address", wide: true },
    { name: "city", label: t.cityLabel, autoComplete: "address-level2" },
    { name: "pincode", label: t.pincodeLabel, autoComplete: "postal-code" },
    { name: "email", label: t.emailLabel, type: "email", autoComplete: "email", wide: true },
    { name: "product", label: t.productLabel, optional: true, wide: true, hint: fill(t.productHint) || undefined },
  ];
  return (
    <section id="sample-kit" className="flex min-h-[calc(100svh-78px)] flex-col justify-center border-t-2 border-ink bg-pink">
      <div className="container-pw grid gap-6 py-8 sm:gap-12 sm:py-16 md:py-20 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
        <div className="min-w-0">
          <p className="loud-chip bg-yellow">{t.chip}</p>
          <h2 className="pw-mega mt-3.5 text-white max-sm:!text-[40px] sm:mt-5">{t.headBefore} {t.headHighlight && <span className="text-yellow">{t.headHighlight}</span>} {t.headAfter}</h2>
          <p className="mt-3 max-w-[48ch] text-[16px] font-bold leading-[1.45] text-white sm:mt-6 sm:text-[19px] md:text-[20px]">
            {fill(t.lead)}
          </p>

          <ul className="mt-5 grid grid-cols-3 gap-2.5 sm:mt-9 sm:grid-cols-1 sm:gap-4">
            {IN_KIT.map(({ icon: Icon, title, body, tint }) => (
              <li key={title} className="stamp flex flex-col items-center gap-2 p-2.5 text-center sm:flex-row sm:items-start sm:gap-4 sm:p-4 sm:text-left md:p-5">
                <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-ink sm:h-14 sm:w-14 ${tint}`}>
                  <Icon size={22} strokeWidth={2.4} aria-hidden />
                </span>
                <span>
                  <span className="pw-h4 block max-sm:!text-[13px] max-sm:!leading-[1.1]">{title}</span>
                  <span className="mt-1 hidden text-[16px] font-semibold leading-[1.45] text-fg2 sm:block">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="min-w-0 self-center">
          <div className="stamp !rounded-[20px] !border-[3px] p-5 !shadow-[6px_6px_0_0_var(--pw-ink)] sm:p-6 sm:!shadow-[8px_8px_0_0_var(--pw-ink)] md:p-8">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center sm:h-12 sm:w-12 rounded-full border-2 border-ink bg-yellow"><Package size={22} strokeWidth={2.4} aria-hidden /></span>
              <h3 className="pw-h3">{t.formTitle}</h3>
            </div>
            <p className="meta mt-3">{fill(t.formNote)}</p>
            <div className="mt-4 sm:mt-6">
              <LeadForm kind="sampleKit" fields={FIELDS} submit={t.submit}
                done={{ title: fill(t.doneTitle), body: fill(t.doneBody), note: fill(t.doneNote) }} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
