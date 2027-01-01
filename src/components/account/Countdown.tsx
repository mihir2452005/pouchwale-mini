"use client";

import { useSyncExternalStore } from "react";

/** One clock for every countdown on the page: the current second, 0 on the server (nothing to count yet). */
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
function subscribe(fn: () => void) {
  listeners.add(fn);
  timer ??= setInterval(() => listeners.forEach(l => l()), 1000);
  return () => {
    listeners.delete(fn);
    if (!listeners.size && timer) { clearInterval(timer); timer = null; }
  };
}
const nowSecond = () => Math.floor(Date.now() / 1000);
/** The current time in ms, ticking each second; 0 until the page runs in the browser. */
export const useNow = () => useSyncExternalStore(subscribe, nowSecond, () => 0) * 1000;

/** Days, hours, minutes and seconds left until `to` (all 0 once it has passed). */
export function partsLeft(to: number, now: number) {
  const s = Math.max(0, Math.floor((to - now) / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60, over: s === 0 };
}

/** "6d 4h", "4h 12m" or "12m": the short form for a badge. */
export function shortLeft(to: number, now: number) {
  const p = partsLeft(to, now);
  return p.d ? `${p.d}d ${p.h}h` : p.h ? `${p.h}h ${p.m}m` : `${Math.max(p.m, 1)}m`;
}

/**
 * A big ticking countdown to `to`: days, hours, minutes, seconds in four boxes. `units` are their names
 * (Admin → Website content → Order tracking). Once the time is up it shows `overText` instead.
 * With `to` null the clock has not started: it stands still at 0. With `stoppedAt` it stands still at what was left then.
 */
export default function Countdown({ to, units, overText, label, stoppedAt }: { to: Date | null; units: string[]; overText: string; label: string; stoppedAt?: Date }) {
  const now = useNow();
  if (!now) return <div className="h-[76px]" aria-hidden />;
  const p = partsLeft(to?.getTime() ?? 0, stoppedAt?.getTime() ?? now);
  if (to && p.over) return <p className="text-[16px] font-extrabold">{overText}</p>;
  const cells: [number, string][] = [[p.d, units[0] ?? "days"], [p.h, units[1] ?? "hrs"], [p.m, units[2] ?? "min"], [p.s, units[3] ?? "sec"]];
  return (
    <div role="timer" aria-label={`${label}: ${cells.slice(0, 3).map(([n, u]) => `${n} ${u}`).join(", ")}`} className="grid grid-cols-4 gap-2">
      {cells.map(([n, u], i) => (
        <div key={i} aria-hidden className={`rounded-xl border-2 border-ink px-1 py-2 text-center ${i === 0 ? "bg-pink text-white" : "bg-white"}`}>
          <span className="h-display block text-[clamp(24px,3.2vw,32px)] leading-none tabular-nums">{String(n).padStart(i === 0 ? 1 : 2, "0")}</span>
          <span className={`mt-1 block text-[11px] font-extrabold uppercase tracking-[0.06em] ${i === 0 ? "text-white" : "text-fg2"}`}>{u}</span>
        </div>
      ))}
    </div>
  );
}
