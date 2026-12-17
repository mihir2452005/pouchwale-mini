"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { getQuote } from "@/app/actions";
import { inr, type FinishId, type ProductId, type SizeId } from "@/lib/catalog";
import { useCatalog } from "@/content/SiteProvider";
import { ArrowRight } from "lucide-react";
import Segmented from "@/components/ui/Segmented";

export type QuickChoice = { product: ProductId; finish: FinishId; size: SizeId };

const QTY = 1000;

type Price = { state: "loading" } | { state: "ready"; perPiece: number } | { state: "error" };

/**
 * The hero's quick configurator: three choices that reshape the 3D pouch above it and fetch a live price.
 * The price always comes from the server; this component only displays it.
 */
export default function QuickConfig({ value, onChange }: { value: QuickChoice; onChange: (v: QuickChoice) => void }) {
  const { products: PRODUCTS, finishes: FINISHES, sizes: SIZES, sizeOf } = useCatalog();
  const PRODUCT_OPTIONS = PRODUCTS.map(p => ({ id: p.id, name: p.zipper ? "With zipper" : "Stand-up" }));
  const [price, setPrice] = useState<Price>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    getQuote({ ...value, qty: QTY })
      .then(q => { if (alive) setPrice({ state: "ready", perPiece: q.perPiece }); })
      .catch(() => { if (alive) setPrice({ state: "error" }); });
    return () => { alive = false; };
  }, [value, attempt]);

  const set = <K extends keyof QuickChoice>(k: K, v: QuickChoice[K]) => { setPrice({ state: "loading" }); onChange({ ...value, [k]: v }); };
  const dims = sizeOf(value.size).dims;
  const row = "grid grid-cols-[48px_minmax(0,1fr)] items-center gap-2 sm:grid-cols-[64px_minmax(0,1fr)] sm:gap-3";
  const label = "text-[11px] font-extrabold uppercase leading-4 tracking-[0.06em] text-ink";
  // loud brand look for the shared segmented control: ink outline, yellow track, capital labels
  const seg = "!border-2 !border-ink !bg-yellow-tint !p-[3px] [&_button]:min-h-11 [&_button]:!text-[13px] [&_button]:font-extrabold [&_button]:uppercase [&_button]:tracking-[0.04em]";

  return (
    <div className="loud-card p-4 sm:p-[22px]">
      <div className="grid gap-2.5">
        <div className={row}><span className={label}>Pouch</span><Segmented id="hero-product" label="Pouch type" options={PRODUCT_OPTIONS} value={value.product} className={seg} onChange={v => set("product", v)} /></div>
        <div className={row}><span className={label}>Finish</span><Segmented id="hero-finish" label="Finish" options={FINISHES} value={value.finish} className={seg} onChange={v => set("finish", v)} /></div>
        <div className={row}><span className={label}>Size</span><Segmented id="hero-size" label="Size" options={SIZES} value={value.size} className={seg} onChange={v => set("size", v)} /></div>
      </div>

      <div className="mt-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-t-2 border-ink pt-4">
        <div aria-live="polite" className="min-h-[58px]">
          <p className={label}>Per pouch at {QTY.toLocaleString("en-IN")} pcs</p>
          {price.state === "error" ? (
            <p className="mt-2 text-[14px] font-semibold">
              Price unavailable right now.{" "}
              <button type="button" className="underline underline-offset-4" onClick={() => { setPrice({ state: "loading" }); setAttempt(a => a + 1); }}>Try again</button>
            </p>
          ) : (
            <p className="mt-1 flex items-baseline gap-3">
              <span className="loud-display relative block h-[40px] min-w-[112px] overflow-hidden text-[40px] !leading-none tabular-nums">
                <AnimatePresence mode="popLayout" initial={false}>
                  {price.state === "ready" ? (
                    <motion.span key={price.perPiece} className="absolute left-0 top-0"
                      initial={{ y: "70%", opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: "-70%", opacity: 0 }}
                      transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}>
                      {inr(price.perPiece)}
                    </motion.span>
                  ) : (
                    <motion.span key="loading" className="absolute left-0 top-0 text-fg2" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>₹ …</motion.span>
                  )}
                </AnimatePresence>
              </span>
              <span className="meta tabular-nums">{dims.w} × {dims.h} mm</span>
            </p>
          )}
        </div>
        <Link href={`/order?product=${value.product}&finish=${value.finish}&size=${value.size}`} className="loud-caps inline-flex items-center gap-2 whitespace-nowrap border-b-2 border-ink pb-1 pt-3.5 text-[13px] leading-none hover:text-pink-shade">
          Continue with this pouch <ArrowRight size={16} strokeWidth={2.4} aria-hidden className="pw-nudge" />
        </Link>
      </div>
    </div>
  );
}
