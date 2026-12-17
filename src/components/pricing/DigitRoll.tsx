import type { CSSProperties } from "react";

const STRIP = "01234567890123456789";

/**
 * A number drawn as odometer columns: each digit is a strip of 0-9 (twice) inside a one-digit window.
 * `--d` on a column is the strip position, so animating it rolls the digit (see .digit in globals.css).
 * At rest every column sits on its digit in the second cycle, so a roll from 0 always travels at least one full turn.
 * The plain value is kept for screen readers.
 */
export default function DigitRoll({ value, className = "", rest = "turn" }: {
  value: string; className?: string;
  /** "turn": rest in the second cycle (for a roll-in from 0). "plain": rest on the digit itself (for counting up). */
  rest?: "turn" | "plain";
}) {
  return (
    <span className={`digits ${className}`}>
      <span className="sr-only">{value}</span>
      <span className="digits-row" aria-hidden>
        {[...value].map((c, i) => {
          if (!/\d/.test(c)) return <span key={i}>{c}</span>;
          const d = Number(c) + (rest === "turn" ? 10 : 0);
          // data-d keeps the resting position for animations, whatever --d is at that moment
          return (
            <span key={i} className="digit" data-d={d} style={{ "--d": d } as CSSProperties}>
              <span className="digit-strip">{[...STRIP].map((n, k) => <span key={k}>{n}</span>)}</span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
