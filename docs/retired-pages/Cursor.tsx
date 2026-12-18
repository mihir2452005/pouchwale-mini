"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";

/** Labels for elements marked with data-cursor="…". Anything else gets the plain follower. */
const LABELS: Record<string, string> = { explore: "Explore", drag: "Drag", view: "View" };

/**
 * A small follower that trails the pointer and turns into a labelled badge over marked elements.
 * It is an addition, not a replacement: the system cursor stays visible, so text selection, links and
 * assistive pointers behave exactly as usual. Desktop pointers only, and off for reduced motion.
 */
export default function Cursor() {
  const dot = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = dot.current, text = label.current;
    if (!el || !text) return;
    if (!matchMedia("(hover: hover) and (pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const x = gsap.quickTo(el, "x", { duration: 0.28, ease: "power3.out" });
    const y = gsap.quickTo(el, "y", { duration: 0.28, ease: "power3.out" });
    let state = "", seen = false;

    const setState = (next: string) => {
      if (next === state) return;
      state = next;
      el.dataset.state = next;
      if (LABELS[next]) text.textContent = LABELS[next];
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (!seen) { seen = true; gsap.set(el, { x: e.clientX, y: e.clientY, autoAlpha: 1 }); }
      x(e.clientX); y(e.clientY);
      const t = e.target instanceof Element ? e.target : null;
      const marked = t?.closest<HTMLElement>("[data-cursor]")?.dataset.cursor;
      setState(marked && LABELS[marked] ? marked : t?.closest("a, button, [role=button], label, input, select, textarea") ? "action" : "");
    };
    const down = () => el.classList.add("is-down");
    const up = () => el.classList.remove("is-down");
    const out = (e: PointerEvent) => { if (!e.relatedTarget) { seen = false; gsap.set(el, { autoAlpha: 0 }); } };

    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", down, { passive: true });
    window.addEventListener("pointerup", up, { passive: true });
    document.addEventListener("pointerout", out);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      document.removeEventListener("pointerout", out);
      gsap.killTweensOf(el);
    };
  }, []);

  return (
    <div ref={dot} aria-hidden className="pw-cursor">
      <div className="pw-cursor-badge"><span ref={label} /></div>
    </div>
  );
}
