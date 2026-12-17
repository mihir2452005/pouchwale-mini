"use client";

import { useState } from "react";
import { useReveals } from "@/animations/gsap";
import { useCatalog, useContent, useFill } from "@/content/SiteProvider";

const ORDERED = 1000;
const n = (v: number) => v.toLocaleString("en-IN");

/** The ±200 rule as something to try: drag the slider to change how many pieces were made and read what happens. */
export default function Tolerance() {
  const scope = useReveals<HTMLElement>();
  const QTY_TOLERANCE = useCatalog().qtyTolerance;
  const { tolerance: c } = useContent();
  const fill = useFill();
  const MIN = ORDERED - QTY_TOLERANCE, MAX = ORDERED + QTY_TOLERANCE;
  const [made, setMade] = useState(ORDERED);
  const diff = made - ORDERED;
  const result = diff < 0
    ? `${n(-diff)} missing pieces refunded automatically`
    : diff > 0
      ? `${n(diff)} extra pieces ship too, billed by link after dispatch`
      : "Exactly what you ordered";

  return (
    <section ref={scope} className="border-t-2 border-ink bg-yellow py-24 md:py-32">
      <div className="container-pw grid items-center gap-12 md:grid-cols-[1fr_1.1fr] md:gap-16">
        <div>
          <h2 data-reveal="lines" className="pw-h1">
            <span className="line-mask"><span>{c.heading1}</span></span>
            <span className="line-mask"><span>{c.heading2}</span></span>
          </h2>
          <p data-reveal="text" className="lead mt-6 max-w-[42ch]">{fill(c.body)}</p>
        </div>

        <div data-reveal className="stamp p-6 md:p-8">
          <div className="flex items-baseline justify-between gap-4">
            <p className="meta">You ordered <strong className="text-ink">{n(ORDERED)}</strong></p>
            <p className="meta">Drag to see what changes</p>
          </div>
          <p className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="h-display text-[72px] leading-none tabular-nums">{n(made)}</span>
            <span className="pw-h4">pieces made</span>
          </p>

          <input type="range" min={MIN} max={MAX} step={10} value={made} onChange={e => setMade(Number(e.target.value))}
            aria-label="Pieces made" aria-valuetext={`${n(made)} pieces made. ${result}`}
            className="tol-range mt-8 w-full" style={{ "--fill": `${((made - MIN) / (MAX - MIN)) * 100}%` } as React.CSSProperties} />
          <div className="mt-3 flex justify-between text-[14px] font-semibold text-fg2 tabular-nums">
            <span>{n(MIN)}</span><span>{n(ORDERED)}</span><span>{n(MAX)}</span>
          </div>

          <p aria-live="polite" className="mt-6 flex min-h-[58px] items-center gap-3 border-t-2 border-ink pt-6 text-[18px] font-semibold">
            <span aria-hidden className={`h-4 w-4 shrink-0 rounded-full border-2 border-ink transition-colors duration-300 ${diff < 0 ? "bg-pink" : diff > 0 ? "bg-blue" : "bg-ink"}`} />
            {result}
          </p>
        </div>
      </div>
    </section>
  );
}
