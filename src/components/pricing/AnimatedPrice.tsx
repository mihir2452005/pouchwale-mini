"use client";

import { animate, useMotionValue, useMotionValueEvent } from "framer-motion";
import { useEffect, useState } from "react";
import { inr } from "@/lib/catalog";

/** Counts from the previous amount to the new one (amounts in paise). */
export default function AnimatedPrice({ paise, className = "" }: { paise: number | null; className?: string }) {
  const mv = useMotionValue(paise ?? 0);
  const [shown, setShown] = useState(paise ?? 0);
  useMotionValueEvent(mv, "change", v => setShown(Math.round(v)));
  useEffect(() => {
    if (paise == null) return;
    const c = animate(mv, paise, { duration: 0.5, ease: [0.2, 0.8, 0.2, 1] });
    return () => c.stop();
  }, [paise, mv]);
  return <span className={className}>{paise == null ? "₹ -" : inr(Math.round(shown / 100) * 100)}</span>;
}
