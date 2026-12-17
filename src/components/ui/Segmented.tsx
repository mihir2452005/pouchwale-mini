"use client";

import { motion } from "framer-motion";

type Option<T extends string> = { id: T; name: string };

/** Segmented control: one pill glides between the options. Arrow keys move the choice, as in a radio group. */
export default function Segmented<T extends string>({ id, label, options, value, onChange, className = "" }: {
  /** unique per control on a page: it names the sliding pill */
  id: string; label: string; options: readonly Option<T>[]; value: T; onChange: (v: T) => void; className?: string;
}) {
  const step = (dir: 1 | -1) => {
    const i = options.findIndex(o => o.id === value);
    onChange(options[(i + dir + options.length) % options.length].id);
  };
  return (
    <div role="radiogroup" aria-label={label} className={`flex min-w-0 rounded-full border-2 border-ink bg-yellow-tint p-[3px] ${className}`}
      onKeyDown={e => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); step(1); }
        if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); step(-1); }
      }}>
      {options.map(o => {
        const on = o.id === value;
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => onChange(o.id)}
            className={`relative min-h-11 min-w-0 flex-1 whitespace-nowrap rounded-full px-2 text-[12px] font-extrabold uppercase tracking-[0.04em] transition-colors duration-200 sm:px-4 sm:text-[13px] ${on ? "text-white" : "text-ink hover:text-pink-shade"}`}>
            {on && <motion.span layoutId={`seg-${id}`} transition={{ type: "spring", stiffness: 420, damping: 36 }} className="absolute inset-0 rounded-full bg-ink" />}
            <span className="relative">{o.name}</span>
          </button>
        );
      })}
    </div>
  );
}
