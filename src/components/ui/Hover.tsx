import { ArrowRight } from "lucide-react";
import type { CSSProperties } from "react";

/**
 * Hover text roll: on pointer devices the label's letters roll up one after another and a fresh copy rolls in from below.
 * Pure CSS (see .roll in globals.css); screen readers get the plain label.
 */
export function Roll({ children }: { children: string }) {
  return (
    <span className="roll">
      <span className="sr-only">{children}</span>
      <span className="roll-mask" aria-hidden>
        {[...children].map((c, i) => {
          const ch = c === " " ? " " : c;
          return <span key={i} className="roll-c" data-c={ch} style={{ "--i": i } as CSSProperties}>{ch}</span>;
        })}
      </span>
    </span>
  );
}

/** Arrow that slides out to the right on hover while a second one slides in from the left. */
export function ArrowGo({ size = 18 }: { size?: number }) {
  return (
    <span className="arrow-go" aria-hidden>
      <ArrowRight size={size} strokeWidth={2.6} />
      <ArrowRight size={size} strokeWidth={2.6} />
    </span>
  );
}
