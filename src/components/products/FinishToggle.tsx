"use client";

import { motion } from "framer-motion";
import type { FinishId } from "@/lib/catalog";
import { useCatalog } from "@/content/SiteProvider";

/** Segmented control: one pill slides between the options. */
export default function FinishToggle({ value, onChange, id }: { value: FinishId; onChange: (f: FinishId) => void; id: string }) {
  const FINISHES = useCatalog().finishes;
  return (
    <div role="radiogroup" aria-label="Finish" className="inline-flex rounded-full border-2 border-ink bg-yellow-tint p-[3px]">
      {FINISHES.map(f => (
        <button key={f.id} role="radio" aria-checked={value === f.id} onClick={() => onChange(f.id)}
          className={`relative min-h-11 rounded-full px-6 text-[13px] font-extrabold uppercase tracking-[0.04em] transition-colors ${value === f.id ? "text-white" : "text-ink hover:text-pink-shade"}`}>
          {value === f.id && <motion.span layoutId={`finish-${id}`} transition={{ type: "spring", stiffness: 500, damping: 36 }} className="absolute inset-0 rounded-full bg-ink" />}
          <span className="relative">{f.name}</span>
        </button>
      ))}
    </div>
  );
}
