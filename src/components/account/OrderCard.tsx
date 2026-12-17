"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, RotateCcw } from "lucide-react";
import { useCart, type DemoOrder } from "@/store/cart";
import { openCart } from "@/store/ui";
import { addWorkingDays, fmtDate, inr } from "@/lib/catalog";
import { useCatalog } from "@/content/SiteProvider";

const EASE = [0.22, 1, 0.36, 1] as const;
const STAGES = [
  { title: "Payment received", body: "Verified on our server." },
  { title: "Artwork approved", body: "Our team checked your file. The 9-day clock starts now." },
  { title: "In production", body: "Printing and pouch making." },
  { title: "Quality checked", body: "Counted and packed. ±200 adjustments settled." },
  { title: "Dispatched", body: "Courier name and AWB number shared." },
];
// Staging: every order is shown at "Artwork approved" so the clock is visible. Real stages come from the order system.
const CURRENT = 1;

/** Working days (Mon–Sat) that have fully passed since a date, capped at the promise. */
function workingDaysSince(from: Date, now: number, DISPATCH_WORKING_DAYS: number) {
  let n = 0;
  for (let d = addWorkingDays(from, 1); d.getTime() <= now && n < DISPATCH_WORKING_DAYS; d = addWorkingDays(d, 1)) n++;
  return n;
}

/** One order: what was bought, reorder, and its tracking, opened in place instead of on another page. */
export default function OrderCard({ order, defaultOpen = false }: { order: DemoOrder; defaultOpen?: boolean }) {
  const { add } = useCart();
  const { describe, dispatchDays: DISPATCH_WORKING_DAYS } = useCatalog();
  const [open, setOpen] = useState(defaultOpen);
  const [now] = useState(() => Date.now());
  const approved = new Date(order.placedAt);
  const dueBy = addWorkingDays(approved, DISPATCH_WORKING_DAYS);
  const used = workingDaysSince(approved, now, DISPATCH_WORKING_DAYS);

  const reorder = () => { order.items.forEach(it => add(it, it.artworkName)); openCart(); };

  return (
    <article className="stamp overflow-hidden">
      <div className="grid gap-5 p-6 md:grid-cols-[1fr_auto] md:items-center md:p-8">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-3">
            <span className="h-display text-[30px]">{order.id}</span>
            <span className="chip !bg-yellow">{STAGES[CURRENT].title}</span>
          </p>
          <p className="mt-3 text-[16px] font-bold">{order.items.map(describe).join(" + ")}</p>
          <p className="meta mt-1">
            Placed {approved.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} · Paid {inr(order.total)} · Dispatch by {fmtDate(dueBy)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={reorder} className="btn btn-outline"><RotateCcw size={16} strokeWidth={2.4} aria-hidden /> Reorder</button>
          <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-controls={`track-${order.id}`} className="btn btn-ink">
            {open ? "Hide tracking" : "Track order"}
            <ChevronDown size={16} strokeWidth={2.4} aria-hidden className={`transition-transform duration-300 ease-pw ${open ? "rotate-180" : ""}`} />
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div id={`track-${order.id}`} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.45, ease: EASE }} className="overflow-hidden">
            <div className="grid gap-8 border-t-2 border-ink bg-yellow-tint p-6 md:p-8 lg:grid-cols-[1.3fr_1fr] lg:gap-12">
              <ol className="relative space-y-6">
                <span aria-hidden className="absolute bottom-4 left-[14px] top-4 w-[3px] bg-ink/20" />
                <motion.span aria-hidden className="absolute bottom-4 left-[14px] top-4 w-[3px] origin-top bg-pink"
                  initial={{ scaleY: 0 }} animate={{ scaleY: CURRENT / (STAGES.length - 1) }} transition={{ duration: 0.9, delay: 0.2, ease: EASE }} />
                {STAGES.map((s, i) => {
                  const done = i <= CURRENT;
                  return (
                    <motion.li key={s.title} aria-current={i === CURRENT ? "step" : undefined} className="relative flex gap-4"
                      initial={{ x: -12, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 0.4, delay: 0.1 + i * 0.07, ease: EASE }}>
                      <span className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-[14px] font-extrabold border-2 ${done ? "border-ink bg-pink text-white" : "border-ink bg-white text-ink"}`}>
                        {done ? <Check size={15} strokeWidth={3} aria-hidden /> : i + 1}
                      </span>
                      <div className="pt-1">
                        <p className={`text-[16px] font-extrabold uppercase leading-tight tracking-[0.02em] ${done ? "" : "text-fg2"}`}>{s.title}</p>
                        <p className="meta mt-1">{s.body}</p>
                      </div>
                    </motion.li>
                  );
                })}
              </ol>

              <div className="stamp self-start p-6 md:p-8">
                <p className="eyebrow">Dispatch by</p>
                <p className="pw-h2 mt-2">{fmtDate(dueBy)}</p>
                <div className="mt-6 flex gap-1" role="img" aria-label={`Working day ${Math.min(used + 1, DISPATCH_WORKING_DAYS)} of ${DISPATCH_WORKING_DAYS}`}>
                  {Array.from({ length: DISPATCH_WORKING_DAYS }, (_, i) => (
                    <motion.span key={i} className={`h-3 flex-1 rounded-full border-2 border-ink ${i < used ? "bg-ink" : i === used ? "bg-pink" : "bg-white"}`}
                      initial={{ scaleY: 0.3, opacity: 0 }} animate={{ scaleY: 1, opacity: 1 }} transition={{ duration: 0.3, delay: 0.3 + i * 0.04, ease: EASE }} />
                  ))}
                </div>
                <p className="mt-2 text-[14px] font-semibold tabular-nums">Working day {Math.min(used + 1, DISPATCH_WORKING_DAYS)} of {DISPATCH_WORKING_DAYS}</p>
                <p className="mt-5 border-t-2 border-ink pt-5 text-[15px] font-semibold leading-[1.6]">
                  {DISPATCH_WORKING_DAYS} working days (Monday to Saturday) from artwork approval on {fmtDate(approved)}. If we miss it, you get a full refund — and you keep the pouches.
                </p>
                <p className="meta mt-3">Demo status: live stages and dates will come from the order system.</p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}
