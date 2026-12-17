"use client";

import type { ReactNode } from "react";
import { useReveals } from "@/animations/gsap";

/**
 * Lets server-rendered pages use the shared scroll reveals: mark children with data-reveal="…"
 * and wrap them in <Reveal>. Renders a <section>.
 */
export default function Reveal({ className, children, id, label }: {
  className?: string; children: ReactNode; id?: string; label?: string;
}) {
  const scope = useReveals<HTMLElement>();
  return <section ref={scope} id={id} aria-label={label} className={className}>{children}</section>;
}
