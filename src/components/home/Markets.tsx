"use client";

import { useEffect, useRef } from "react";
import { gsap } from "@/animations/gsap";
import { useContent } from "@/content/SiteProvider";

const SPEED = 55; // px per second
const CATCH_UP = 0.002; // share of the gap to the target still left after one second: lower is snappier

/**
 * Endless market band. It drifts on its own, eases to a stop under the mouse and can be dragged either way.
 * Runs only while on screen; stands still for reduced motion.
 */
export default function Markets() {
  const root = useRef<HTMLElement>(null);
  const MARKETS = useContent().markets.words.filter(Boolean);

  useEffect(() => {
    const el = root.current!;
    const track = el.querySelector<HTMLElement>(".mq-track")!;
    const copy = track.firstElementChild as HTMLElement;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let width = copy.offsetWidth;
    let x = 0, target = 0; // where the band is drawn, and where it is heading
    let hover = false, drag = false, startX = 0, startTarget = 0;

    const tick = (_: number, ms: number) => {
      const dt = Math.min(ms, 64) / 1000;
      if (!hover && !drag) target -= SPEED * dt;
      x += (target - x) * (1 - CATCH_UP ** dt);
      // identical copies side by side: shift everything by one copy's width to loop without a seam
      const wrap = x <= -width ? width : x > 0 ? -width : 0;
      x += wrap; target += wrap; startTarget += wrap;
      track.style.transform = `translate3d(${x}px,0,0)`;
    };

    const ro = new ResizeObserver(() => { width = copy.offsetWidth; });
    ro.observe(copy);
    const io = new IntersectionObserver(([e]) => (e.isIntersecting ? gsap.ticker.add(tick) : gsap.ticker.remove(tick)));
    io.observe(el);

    const enter = (e: PointerEvent) => { if (e.pointerType === "mouse") hover = true; };
    const leave = (e: PointerEvent) => { if (e.pointerType === "mouse") hover = false; };
    const down = (e: PointerEvent) => {
      drag = true; startX = e.clientX; startTarget = target;
      track.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => { if (drag) target = startTarget + (e.clientX - startX); };
    const up = () => { drag = false; };
    track.addEventListener("pointerenter", enter);
    track.addEventListener("pointerleave", leave);
    track.addEventListener("pointerdown", down);
    track.addEventListener("pointermove", move);
    track.addEventListener("pointerup", up);
    track.addEventListener("pointercancel", up);

    return () => {
      gsap.ticker.remove(tick);
      io.disconnect(); ro.disconnect();
      track.removeEventListener("pointerenter", enter);
      track.removeEventListener("pointerleave", leave);
      track.removeEventListener("pointerdown", down);
      track.removeEventListener("pointermove", move);
      track.removeEventListener("pointerup", up);
      track.removeEventListener("pointercancel", up);
    };
  }, []);

  return (
    <section ref={root} aria-label="Pouches made for" className="relative z-10 overflow-hidden border-y-2 border-ink bg-yellow py-5 text-ink md:py-6">
      <div className="mq-track flex w-max cursor-grab touch-pan-y select-none active:cursor-grabbing">
        {/* three copies: the loop shifts by one, so two must always cover even a very wide screen */}
        {[0, 1, 2].map(k => (
          <ul key={k} aria-hidden={k ? true : undefined} className="flex shrink-0 items-center">
            {MARKETS.map((m, i) => (
              <li key={i} className="flex items-center">
                {/* all caps like every other display line; the top padding centres the caps on the dots */}
                <span className="h-display whitespace-nowrap px-5 text-[30px] md:px-9 md:text-[44px]">{m}</span>
                <span className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-ink bg-pink md:h-4 md:w-4" aria-hidden />
              </li>
            ))}
          </ul>
        ))}
      </div>
    </section>
  );
}
