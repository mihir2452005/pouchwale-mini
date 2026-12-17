import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import PageHero from "@/components/layout/PageHero";
import Reveal from "@/components/ui/Reveal";
import { ArrowGo, Roll } from "@/components/ui/Hover";
import { CtaCard, PipeList, SectionTitle } from "@/components/ui/blocks";
import { FINISHES, PRODUCTS, QTY_TOLERANCE, QUANTITIES, SIZES } from "@/lib/catalog";

export const metadata: Metadata = {
  title: "Pouch guide",
  description: "Zipper or not, matte or gloss, which size and how many — choose your Pouchwale Mini pouch in a couple of minutes.",
};

const BOX = ["bg-yellow", "bg-pink", "bg-blue"] as const;
const widest = Math.max(...SIZES.map(s => s.dims.w));
const fmt = (n: number) => n.toLocaleString("en-IN");

function Step({ n, title, children, tone = "bg-white" }: { n: number; title: string[]; children: ReactNode; tone?: string }) {
  return (
    <Reveal className={`border-b border-line py-16 md:py-24 ${tone}`}>
      <div className="container-pw grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] lg:gap-16">
        <div>
          <p data-reveal="pop" aria-hidden className="h-display grid h-14 w-14 place-items-center rounded-full border border-line bg-white text-[24px] text-ink shadow-pw-md">{n}</p>
          <div className="mt-6"><SectionTitle className="pw-h2" lines={title} /></div>
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </Reveal>
  );
}

export default function GuidePage() {
  return (
    <>
      <PageHero color="yellow" title={["Pick the", "right pouch."]}
        intro="Two pouches, two finishes, three sizes, three quantities. Four quick decisions and you are ready to design." />

      <Step n={1} title={["Zipper", "or no zipper?"]}>
        <p data-reveal className="lead max-w-[52ch]">Pick the zipper when your customer opens the pack more than once. If it is emptied in one go, the plain stand-up does the job for less.</p>
        <ul data-reveal="toss-each" className="mt-8 grid gap-6 sm:grid-cols-2">
          {PRODUCTS.map(p => (
            <li key={p.id} className="stamp flex flex-col p-6">
              <span className="chip self-start">{p.zipper ? "Reseals" : "Single open"}</span>
              <h3 className="pw-h3 mt-4">{p.name}</h3>
              <p className="mt-2 text-[16px] font-semibold">{p.tagline}</p>
              <p className="eyebrow mt-5 text-fg2">Good for</p>
              <PipeList value={p.bestFor} className="mt-1 text-[15px] font-bold leading-[1.6]" />
              <Link href={`/configure?product=${p.id}`} className="link-action mt-auto pt-6">Start with this one <ArrowGo size={16} /></Link>
            </li>
          ))}
        </ul>
      </Step>

      <Step n={2} title={["Matte", "or gloss?"]} tone="bg-yellow-tint">
        <p data-reveal className="lead max-w-[52ch]">They are different materials with different prices, so the finish changes your quote as well as your look.</p>
        <ul data-reveal="stagger" className="mt-8 grid gap-6 sm:grid-cols-2">
          {FINISHES.map(f => (
            <li key={f.id} className={`rounded-2xl border border-line p-6 ${f.id === "gloss" ? "bg-white shadow-pw-pop" : "bg-white"}`}>
              <h3 className="pw-h3">{f.name}</h3>
              <p className="mt-2 text-[16px] font-semibold leading-[1.5] text-fg2">{f.note}</p>
            </li>
          ))}
        </ul>
      </Step>

      <Step n={3} title={["Which", "size?"]}>
        <p data-reveal className="lead max-w-[52ch]">Drawn to scale against each other. Fill weight depends on how dense your product is, so check against a pack you already sell.</p>
        <ul data-reveal="stagger" className="mt-10 grid grid-cols-3 items-end gap-4 md:gap-8" aria-label="Pouch sizes">
          {SIZES.map((s, i) => (
            <li key={s.id} className="flex flex-col items-center text-center">
              <span aria-hidden className={`block rounded-t-lg border border-line ${BOX[i]}`}
                style={{ width: `${(s.dims.w / widest) * 100}%`, aspectRatio: `${s.dims.w} / ${s.dims.h}` }} />
              <p className="pw-h4 mt-4">{s.name}</p>
              <p className="meta mt-1">{s.dims.w} × {s.dims.h} mm<br />+ {s.dims.g} mm gusset</p>
            </li>
          ))}
        </ul>
        <p data-reveal className="meta mt-8">Width × height, plus the folded base that lets the pouch stand. Dimensions are provisional until production signs them off.</p>
      </Step>

      <Step n={4} title={["How many", "pieces?"]} tone="bg-yellow-tint">
        <p data-reveal className="lead max-w-[52ch]">Every print run varies a little, so each order lands within {QTY_TOLERANCE} pieces of what you picked. Fewer gets refunded automatically; extras are billed after dispatch.</p>
        <ul data-reveal="toss-each" className="mt-8 grid gap-6 sm:grid-cols-3">
          {QUANTITIES.map(q => (
            <li key={q} className="stamp p-6">
              <p className="h-display text-[44px] leading-none">{fmt(q)}</p>
              <p className="eyebrow mt-2 text-fg2">pieces ordered</p>
              {/* 0 to the most you could receive; pink is the band your order lands in, the tick is what you ordered */}
              <div className="relative mt-5 h-4 rounded-full border border-line bg-white" aria-hidden>
                <div className="absolute inset-y-0 rounded-full bg-pink" style={{ left: `${((q - QTY_TOLERANCE) / (q + QTY_TOLERANCE)) * 100}%`, right: 0 }} />
                <div className="absolute -inset-y-1.5 w-[3px] -translate-x-1/2 rounded-full bg-ink" style={{ left: `${(q / (q + QTY_TOLERANCE)) * 100}%` }} />
              </div>
              <p className="mt-3 text-[15px] font-bold">You receive <span className="whitespace-nowrap">{fmt(q - QTY_TOLERANCE)}–{fmt(q + QTY_TOLERANCE)}</span></p>
            </li>
          ))}
        </ul>
      </Step>

      <Reveal className="bg-white py-16 md:py-24">
        <div className="container-pw">
          <SectionTitle eyebrow="Then your artwork" className="pw-h2" lines={["Three things", "to know."]} />
          <ul data-reveal="stagger" className="mt-10 grid gap-8 md:grid-cols-3">
            {[
              ["Upload when you are ready", "Before payment or after — your order waits for you."],
              ["A person checks it", "Uploading is not approval. Our artwork team reviews every file before printing."],
              ["Screens are a guide", "The 3D preview is illustrative, and printed shades can differ slightly from your screen."],
            ].map(([t, b]) => (
              <li key={t} className="border-t border-line pt-6">
                <h3 className="pw-h4">{t}</h3>
                <p className="mt-3 text-[16px] font-medium leading-[1.6] text-fg2">{b}</p>
              </li>
            ))}
          </ul>

          <div className="mt-24">
            <CtaCard title="Decided? Make it yours." body="Open the designer and watch the price update with every choice.">
              <Link href="/configure" className="btn btn-pink btn-pop"><Roll>Design your pouch</Roll> <ArrowGo /></Link>
            </CtaCard>
          </div>
        </div>
      </Reveal>
    </>
  );
}
