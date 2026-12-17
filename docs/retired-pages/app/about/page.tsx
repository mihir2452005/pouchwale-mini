import type { Metadata } from "next";
import Link from "next/link";
import PageHero from "@/components/layout/PageHero";
import Reveal from "@/components/ui/Reveal";
import { ArrowGo, Roll } from "@/components/ui/Hover";
import { CtaCard, SectionTitle } from "@/components/ui/blocks";
import { DISPATCH_WORKING_DAYS } from "@/lib/catalog";
import AboutBody from "./AboutBody";

export const metadata: Metadata = {
  title: "About",
  description: "Pouchwale Mini is the online pouch shop for young D2C brands: instant prices, small runs and a dispatch date you can hold us to.",
};

// Three promises the shop is built on — each one is a rule the checkout, the artwork team and the refund policy already follow.
const PROMISES = [
  { title: "Prices you can see.", body: "Pouch, GST and shipping are on the screen before you pay. No quote forms and no waiting for a sales call." },
  { title: "A date you can hold us to.", body: `Dispatch within ${DISPATCH_WORKING_DAYS} working days of artwork approval. Miss it, and you get a full refund and still keep your pouches.` },
  { title: "A person checks your art.", body: "Uploading is not approval. Someone on our artwork team looks at every file before it goes near a press." },
] as const;

export default function AboutPage() {
  return (
    <>
      <PageHero color="orange" title={["Small runs.", "Big shelf", "moments."]}
        intro="Pouchwale Mini is the online pouch shop for young D2C brands, run by Gujarat Print Pack Publications (GP3)." />
      <AboutBody />

      <Reveal className="border-y border-line bg-yellow py-16 md:py-24">
        <div className="container-pw">
          <SectionTitle eyebrow="What we promise" lines={["Three things", "we won’t bend on."]} />
          <ol data-reveal="stagger" className="mt-12 border-t border-line">
            {PROMISES.map((p, i) => (
              <li key={p.title} className="grid gap-4 border-b border-line py-8 md:grid-cols-[120px_1fr_1.2fr] md:items-baseline md:gap-8">
                <span aria-hidden className="h-display text-[48px] leading-none text-pink-shade md:text-[64px]">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="pw-h2">{p.title}</h3>
                <p className="text-[18px] font-semibold leading-[1.55]">{p.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </Reveal>

      <Reveal className="bg-white py-16 md:py-24">
        <div className="container-pw">
          <CtaCard title="Ready when you are." body="Configure a pouch and see the price in a few minutes.">
            <Link href="/configure" className="btn btn-pink btn-pop"><Roll>Design your pouch</Roll> <ArrowGo /></Link>
            <Link href="/guide" className="link-action">Read the pouch guide</Link>
          </CtaCard>
        </div>
      </Reveal>
    </>
  );
}
