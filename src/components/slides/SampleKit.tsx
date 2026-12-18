import { Layers, Package, Ruler, Sparkles } from "lucide-react";
import LeadForm, { type LeadField } from "@/components/ui/LeadForm";

/** What the kit holds, built only from the catalogue: both pouch styles, both finishes, all three sizes. */
const IN_KIT = [
  { icon: Layers, title: "Both pouch styles", body: "A Stand-Up Pouch and a Stand-Up Pouch + Zipper — open, close and fill them yourself.", tint: "bg-yellow" },
  { icon: Sparkles, title: "Matte and gloss", body: "See how each finish catches the light, and feel the difference in your hand.", tint: "bg-blue" },
  { icon: Ruler, title: "All three sizes", body: "S, M and L side by side, so you can check which one fits your product.", tint: "bg-orange" },
];

const FIELDS: LeadField[] = [
  { name: "name", label: "Your name", autoComplete: "name" },
  { name: "phone", label: "Mobile number", type: "tel", autoComplete: "tel-national", otp: true },
  { name: "address", label: "Delivery address", type: "textarea", autoComplete: "street-address", wide: true },
  { name: "city", label: "City", autoComplete: "address-level2" },
  { name: "pincode", label: "Pincode", autoComplete: "postal-code" },
  { name: "email", label: "Email", type: "email", autoComplete: "email", wide: true },
  { name: "product", label: "What will you pack?", optional: true, wide: true, hint: "Spices, coffee, snacks, pet treats — it helps us pick the right sizes." },
];

/** Slide 2: the free sample kit, what is in it, and a short form to ask for one. */
export default function SampleKit() {
  return (
    <section id="sample-kit" className="flex min-h-[calc(100svh-78px)] flex-col justify-center border-t-2 border-ink bg-pink">
      <div className="container-pw grid gap-6 py-8 sm:gap-12 sm:py-16 md:py-20 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
        <div className="min-w-0">
          <p className="loud-chip bg-yellow">Free sample kit</p>
          <h2 className="pw-mega mt-3.5 text-white max-sm:!text-[40px] sm:mt-5">Feel it <span className="text-yellow">before</span> you print it.</h2>
          <p className="mt-3 max-w-[48ch] text-[16px] font-bold leading-[1.45] text-white sm:mt-6 sm:text-[19px] md:text-[20px]">
            Order your free sample kit now.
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
              <h3 className="pw-h3">Send me a sample kit</h3>
            </div>
            <p className="meta mt-3">Tell us where to post it. It costs you nothing.</p>
            <div className="mt-4 sm:mt-6">
              <LeadForm kind="sampleKit" fields={FIELDS} submit="Send my free kit"
                done={{ title: "Your kit is on the list.", body: "We’ll be in touch on your mobile number about your sample kit." }} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
