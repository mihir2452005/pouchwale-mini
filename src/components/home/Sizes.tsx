"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import PouchAnchor from "@/components/three/PouchAnchor";
import { ArrowGo, Roll } from "@/components/ui/Hover";
import { useReveals } from "@/animations/gsap";
import type { SizeId } from "@/lib/catalog";
import { useCatalog, useContent } from "@/content/SiteProvider";

// The stage draws a Medium pouch at FIT of the box height and scales the others from it, so the three are true to each other.
const FIT = 0.66, BASE_W = 160, BASE_H = 240;
const FLOOR = 50 + (FIT * 100) / 2; // % from the top of the box where every pouch stands
const EASE = [0.22, 1, 0.36, 1] as const;

/** The three sizes standing on one floor line at true relative scale. Pick one to read its measurements. */
export default function Sizes() {
  const scope = useReveals<HTMLElement>();
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<SizeId>("m");
  const [seen, setSeen] = useState(false);
  const { sizes: SIZES, sizeOf } = useCatalog();
  const { sizes: c } = useContent();
  const dims = sizeOf(size).dims;

  // the pouches step in when the section arrives
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section id="sizes" ref={scope} className="border-t-2 border-ink bg-pink py-24 md:py-32">
      <div className="container-pw">
        <div className="max-w-[640px]">
          <p data-reveal className="eyebrow flex items-center gap-3 text-fg2"><span aria-hidden className="h-px w-10 bg-ink/40" />{c.eyebrow}</p>
          <h2 data-reveal="lines" className="pw-h1 mt-6 text-white">
            <span className="line-mask"><span>{c.heading1}</span></span>
            <span className="line-mask"><span className="text-yellow">{c.heading2}</span></span>
          </h2>
          <p data-reveal="text" className="lead mt-6 max-w-[46ch]">{c.intro}</p>
        </div>

        <div data-reveal className="mt-14 grid items-stretch gap-8 lg:grid-cols-[1.5fr_1fr] lg:gap-12">
          <div ref={stage} role="radiogroup" aria-label="Pouch size" className="grid grid-cols-3 items-end gap-2 rounded-[20px] border-2 border-ink bg-white p-3 shadow-[8px_8px_0_0_var(--pw-ink)] sm:gap-4 sm:p-6">
            {SIZES.map(s => {
              const on = s.id === size;
              const wPct = (FIT * 100 * s.dims.w) / BASE_W;  // pouch width as % of the box width
              const hPct = (FIT * 100 * s.dims.h) / BASE_H;  // pouch height as % of the box height
              return (
                <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => setSize(s.id)} onMouseEnter={() => setSize(s.id)}
                  aria-label={`${s.name}: ${s.dims.w} by ${s.dims.h} millimetres, ${s.dims.g} millimetre gusset`}
                  className="group relative rounded-[16px] pb-4 text-center">
                  {on && <motion.span layoutId="size-plate" transition={{ type: "spring", stiffness: 320, damping: 32 }} className="absolute inset-0 rounded-[16px] border-2 border-ink bg-yellow" />}
                  <div className="relative aspect-[2/3]">
                    <PouchAnchor actor={`size-${s.id}`} size={s.id} zipper grounded hidden={!seen} fit={FIT} rotY={0} turn={0}
                      label={`Illustrative 3D preview of the ${s.name} pouch`} className="absolute inset-0" />
                    <span aria-hidden className="absolute inset-x-2 h-px bg-ink/20" style={{ top: `${FLOOR}%` }} />
                    {/* measuring lines for the chosen size */}
                    <span aria-hidden className={`absolute w-px bg-ink transition-opacity duration-300 ${on ? "opacity-100" : "opacity-0"}`}
                      style={{ bottom: `${100 - FLOOR}%`, height: `${hPct}%`, left: `calc(${50 - wPct / 2}% - 7px)` }}>
                      <i className="absolute -left-[3px] top-0 h-px w-[7px] bg-ink" /><i className="absolute -left-[3px] bottom-0 h-px w-[7px] bg-ink" />
                    </span>
                    <span aria-hidden className={`absolute h-px bg-ink transition-opacity duration-300 ${on ? "opacity-100" : "opacity-0"}`}
                      style={{ top: `calc(${FLOOR}% + 10px)`, width: `${wPct}%`, left: `${50 - wPct / 2}%` }}>
                      <i className="absolute -top-[3px] left-0 h-[7px] w-px bg-ink" /><i className="absolute -top-[3px] right-0 h-[7px] w-px bg-ink" />
                    </span>
                  </div>
                  <p className={`relative h-display text-[24px] leading-none transition-colors duration-300 sm:text-[30px] ${on ? "text-ink" : "text-ink/45 group-hover:text-ink"}`}>{s.name}</p>
                  <p className="relative mt-1.5 text-[12px] font-semibold tabular-nums text-fg2 sm:text-[14px]">{s.dims.w} × {s.dims.h} mm</p>
                </button>
              );
            })}
          </div>

          <div className="stamp flex flex-col p-6 md:p-8">
            <p className="eyebrow text-fg2">Measurements</p>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={size} initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -8, opacity: 0 }} transition={{ duration: 0.25, ease: EASE }}>
                <p className="pw-h2 mt-3">{sizeOf(size).name}</p>
                <dl className="mt-6 border-t-2 border-ink">
                  {([["Width", dims.w], ["Height", dims.h], ["Base gusset", dims.g]] as const).map(([k, v]) => (
                    <div key={k} className="flex items-baseline justify-between border-b-2 border-ink py-4">
                      <dt className="text-[16px] font-medium text-fg2">{k}</dt>
                      <dd><span className="h-display text-[40px] leading-none tabular-nums">{v}</span> <span className="text-[14px] font-semibold text-fg2">mm</span></dd>
                    </div>
                  ))}
                </dl>
              </motion.div>
            </AnimatePresence>
            <p className="meta mt-5">{c.gussetNote}</p>
            {c.provisionalNote && <p className="meta mt-2">{c.provisionalNote}</p>}
            <Link href={`/order?size=${size}`} className="btn btn-ink mt-auto self-start !mt-8"><Roll>{`Configure in ${sizeOf(size).name}`}</Roll> <ArrowGo /></Link>
          </div>
        </div>
      </div>
    </section>
  );
}
