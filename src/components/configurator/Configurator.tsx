"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { openCart } from "@/store/ui";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, ShoppingBag } from "lucide-react";
import { getQuote } from "@/app/actions";
import type { Quote } from "@/lib/pricing";
import {
  DEFAULT_CONFIG, FINISHES, PRODUCTS, SIZES, defaultQty, inr, productOf,
  type Config, type ProductId,
} from "@/lib/catalog";
import { useCart } from "@/store/cart";
import PouchView from "@/components/three/PouchView";
import AnimatedPrice from "@/components/pricing/AnimatedPrice";
import { useContent, useDims, useFill, useNames, useRules } from "@/content/SiteProvider";

/** Step names, in order (the wording comes from Admin → Website content → Slide 3).
 *  Artwork is uploaded after payment, so there is no artwork step. */
const STEP_DEFAULTS = ["Pouch", "Size", "Finish", "Quantity", "Review"] as const;


export default function Configurator() {
  const { order: t, designer: d } = useContent();
  const fill = useFill();
  const names = useNames();
  // a list saved in Admin before the artwork step was removed still has six names: drop its fifth ("Artwork")
  const stepNames = t.steps.length === 6 ? t.steps.filter((_, i) => i !== 4) : t.steps;
  const STEPS = STEP_DEFAULTS.map((s, i) => stepNames[i] || s);
  const params = useSearchParams();
  const { add } = useCart();
  const { quantities } = useRules();

  const initialProduct = PRODUCTS.some(p => p.id === params.get("product")) ? (params.get("product") as ProductId) : DEFAULT_CONFIG.product;
  // finish and size can arrive preselected too (the home page's quick configurator hands them over)
  const pick = <T extends { id: string }>(list: readonly T[], key: string, fallback: T["id"]) => (list.find(o => o.id === params.get(key))?.id ?? fallback) as T["id"];
  const [config, setConfig] = useState<Config>({
    ...DEFAULT_CONFIG, product: initialProduct, qty: defaultQty(quantities),
    finish: pick(FINISHES, "finish", DEFAULT_CONFIG.finish), size: pick(SIZES, "size", DEFAULT_CONFIG.size),
  });
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [pending, startTransition] = useTransition();
  const [added, setAdded] = useState(false);
  const spin = useRef(0);

  // Price always comes from the server.
  useEffect(() => {
    startTransition(async () => setQuote(await getQuote(config)));
  }, [config]);

  // Each step turns the pouch to show something different.
  useEffect(() => { spin.current = [0.35, -0.5, 0.7, 0.35, Math.PI][step]; }, [step]);

  const set = <K extends keyof Config>(k: K, v: Config[K]) => setConfig(c => ({ ...c, [k]: v }));
  const panel = useRef<HTMLDivElement>(null);
  const go = (n: number) => {
    setDir(n > step ? 1 : -1);
    setStep(Math.max(0, Math.min(STEPS.length - 1, n)));
    // each step starts at its own top (the step box scrolls on its own when a screen is short)
    panel.current?.scrollTo(0, 0);
  };

  const addToCart = () => {
    add(config);
    setAdded(true);
    setTimeout(() => { openCart(); setAdded(false); }, 700);
  };

  const product = { ...productOf(config.product), ...names.product(config.product) };
  const dimsOf = useDims();
  const dims = dimsOf(config.size);

  return (
    // fills what is left of slide 3: preview and price on the left, the steps on the right (stacked on phones and tablets)
    <div className="container-pw grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-[min(14px,1.8svh)] pb-0 pt-[min(14px,1.8svh)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-14 lg:pb-[min(28px,3svh)] lg:pt-[min(28px,3svh)]">
      {/* Preview + live price */}
      <div className="flex min-h-0 min-w-0 flex-col">
        <figure className="flex min-h-0 flex-1 flex-col">
          <div className="relative h-[min(300px,25svh)] overflow-hidden rounded-[20px] border-[3px] border-ink bg-blue shadow-[6px_6px_0_0_var(--pw-ink)] sm:h-[min(380px,32svh)] lg:h-auto lg:min-h-0 lg:flex-1 lg:shadow-[8px_8px_0_0_var(--pw-ink)]">
            <motion.div
              key={config.finish}
              initial={{ clipPath: "circle(0% at 50% 50%)" }} animate={{ clipPath: "circle(75% at 50% 50%)" }}
              transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}
              className={`pw-blob absolute left-1/2 top-1/2 aspect-square h-[72%] max-w-[90%] -translate-x-1/2 -translate-y-1/2 border-2 border-ink ${config.finish === "gloss" ? "bg-pink" : "bg-yellow"}`}
            />
            <PouchView zipper={product.zipper} finish={config.finish} size={config.size} spin={spin} className="relative h-full" />
            <dl aria-live="polite" className="absolute left-3 top-3 flex gap-2 rounded-full border-2 border-ink bg-white px-3 py-1.5 text-[11px] font-extrabold sm:gap-3 sm:px-4 sm:py-2 sm:text-[12px] uppercase tracking-[0.04em]">
              {([["w", dims.w], ["h", dims.h], ["g", dims.g]] as const).map(([k, v]) => (
                <div key={k} className="flex gap-1"><dt className="text-fg2">{k === "g" ? <><span className="sm:hidden">{d.dimGShort}</span><span className="max-sm:hidden">{d.dimG}</span></> : k === "w" ? d.dimW : d.dimH}</dt><dd className="tabular-nums">{v}<span className="max-sm:hidden"> {d.mm}</span></dd></div>
              ))}
            </dl>
          </div>
          <figcaption className="meta mt-2 shrink-0 text-[12px] leading-[1.35] max-lg:line-clamp-1 lg:mt-3 lg:line-clamp-2 lg:text-[13px]">{d.sizesInMm && <span className="sm:hidden">{d.sizesInMm} </span>}{fill(t.previewCaption)}</figcaption>
        </figure>

        <div className="stamp mt-[min(20px,2.2svh)] hidden shrink-0 items-end justify-between gap-4 px-5 py-[min(16px,1.8svh)] lg:flex">
          <div>
            <p className="eyebrow">{d.total} {pending && <span className="normal-case tracking-normal">{d.updating}</span>}</p>
            <AnimatedPrice paise={quote?.total ?? null} className="h-display mt-1 block text-[clamp(32px,5svh,48px)] leading-none tabular-nums" />
          </div>
          <p className="meta text-right">
            {quote ? fill(d.perPouch, { price: inr(quote.perPiece) }) : " "}<br />{d.inclGst} · {quote && quote.shipping ? fill(d.paidShipping, { price: inr(quote.shipping) }) : d.freeShipping}
          </p>
        </div>
      </div>

      {/* Steps */}
      <div className="flex min-h-0 min-w-0 flex-col">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="chip shrink-0 !bg-yellow">{fill(d.stepOf, { n: step + 1, total: STEPS.length })}<span className="sm:hidden"> · {STEPS[step]}</span></p>
          <p className="meta min-w-0 text-[13px] max-sm:hidden sm:truncate sm:text-[14px]">{names.describe(config)}</p>
        </div>
        <ol className="mt-2 grid shrink-0 grid-cols-5 gap-1 sm:mt-3" aria-label={d.stepsLabel}>
          {STEPS.map((s, i) => (
            <li key={s}>
              <button onClick={() => go(i)} aria-current={i === step ? "step" : undefined} aria-label={fill(d.stepLabel, { n: i + 1, name: s })}
                className="group block w-full pt-2 text-left">
                <span className={`block h-3 rounded-full border-2 border-ink transition-colors ${i < step ? "bg-ink" : i === step ? "bg-pink" : "bg-white group-hover:bg-pink-tint"}`} />
                <span className={`mt-2 hidden text-[12px] font-extrabold uppercase tracking-[0.04em] sm:block ${i === step ? "text-ink" : "text-fg2"}`}>{s}</span>
              </button>
            </li>
          ))}
        </ol>

        {/* the step's options: when a screen is too short for them, this box scrolls on its own and the slide stays put */}
        <div ref={panel} data-lenis-prevent className="relative -mx-2 mt-[min(20px,2.4svh)] min-h-0 flex-1 overflow-y-auto overflow-x-hidden [@media(pointer:fine)]:overscroll-contain px-2 pb-3 lg:mt-[min(36px,3.6svh)]">
          <AnimatePresence mode="wait" custom={dir} initial={false}>
            <motion.div
              key={step} custom={dir}
              variants={{
                enter: (d: number) => ({ x: d * 48, opacity: 0 }),
                center: { x: 0, opacity: 1 },
                exit: (d: number) => ({ x: d * -48, opacity: 0 }),
              }}
              initial="enter" animate="center" exit="exit"
              transition={{ type: "spring", stiffness: 380, damping: 34 }}
            >
              {step === 0 && (
                <Step title={t.pouchTitle} sub={fill(t.pouchSub)}>
                  <div className="grid gap-4 sm:max-w-[420px]">
                    {/* the only pouch we sell, so it is shown, not picked */}
                    <div className="rounded-[20px] border-2 border-ink bg-yellow p-5 shadow-[6px_6px_0_0_var(--pw-ink)] sm:p-6">
                      <span className="h-display block text-[22px] sm:text-[26px]">{names.product(PRODUCTS[0].id).name}</span>
                      <span className="mt-2.5 block text-[16px] font-bold">{names.product(PRODUCTS[0].id).tagline}</span>
                      <span className="meta mt-2 block">{names.product(PRODUCTS[0].id).bestFor}</span>
                    </div>
                    <label className="flex cursor-pointer items-center gap-4 rounded-[20px] border-2 border-ink bg-white p-4 shadow-pw-md transition-colors has-[:checked]:bg-yellow hover:bg-yellow-tint sm:p-5">
                      <input type="checkbox" className="h-6 w-6 shrink-0 accent-pink" checked={product.zipper}
                        onChange={e => set("product", e.target.checked ? "standup-zipper" : "standup")} />
                      <span>
                        <span className="block text-[17px] font-extrabold">{t.zipperLabel}</span>
                        <span className="meta mt-0.5 block">{names.product(PRODUCTS[1].id).tagline}</span>
                      </span>
                    </label>
                  </div>
                </Step>
              )}
              {step === 1 && (
                <Step title={t.sizeTitle} sub={fill(t.sizeSub)}>
                  <div className="grid gap-4 sm:grid-cols-3">
                    {SIZES.map(s => (
                      <Choice key={s.id} on={config.size === s.id} onClick={() => set("size", s.id)} title={names.size(s.id)}
                        body={fill(d.sizeDims, dimsOf(s.id))} />
                    ))}
                  </div>
                </Step>
              )}
              {step === 2 && (
                <Step title={t.finishTitle} sub={fill(t.finishSub)}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {FINISHES.map(f => (
                      <Choice key={f.id} on={config.finish === f.id} onClick={() => set("finish", f.id)} title={names.finish(f.id).name} body={names.finish(f.id).note} />
                    ))}
                  </div>
                </Step>
              )}
              {step === 3 && (
                <Step title={t.qtyTitle} sub={fill(t.qtySub)}>
                  <div className="grid gap-4 sm:grid-cols-3">
                    {quantities.map(q => (
                      <Choice key={q} on={config.qty === q} onClick={() => set("qty", q)} title={names.pcs(q)} />
                    ))}
                  </div>
                </Step>
              )}
              {step === 4 && (
                <Step title={t.reviewTitle} sub={fill(t.reviewSub)}>
                  <dl className="panel divide-y-2 divide-ink">
                    {[
                      [d.rowPouch, product.name], [d.rowSize, names.size(config.size)],
                      [d.rowDims, `${d.dimW} ${dims.w} ${d.mm} × ${d.dimH} ${dims.h} ${d.mm} × ${d.dimG} ${dims.g} ${d.mm}`], [d.rowFinish, names.finish(config.finish).name],
                      [d.rowGusset, t.gusset],
                      [d.rowQty, fill(d.qtyValue, { qty: config.qty.toLocaleString("en-IN") })], [d.rowArtwork, d.artLater],
                      [d.rowSubtotal, quote ? inr(quote.subtotal) : "—"], [fill(d.rowGst, { rate: quote ? quote.gstRate * 100 : 18 }), quote ? inr(quote.gst) : "—"],
                      [d.rowShipping, quote ? (quote.shipping ? inr(quote.shipping) : d.free) : "—"],
                    ].map(([k, v], row) => (
                      <div key={row} className="flex items-baseline justify-between gap-4 px-6 py-3">
                        <dt className="meta shrink-0">{k}</dt><dd className="min-w-0 break-words text-right text-[16px] font-bold">{v}</dd>
                      </div>
                    ))}
                    <div className="flex items-baseline justify-between gap-4 px-6 py-4">
                      <dt className="text-[16px] font-semibold">{d.rowTotal}</dt>
                      <dd className="h-display text-[30px] tabular-nums">{quote ? inr(quote.total) : "—"}</dd>
                    </div>
                  </dl>
                  <p className="meta mt-4">{fill(t.reviewNote)}</p>
                  <motion.button whileTap={{ scale: 0.98 }} onClick={addToCart} disabled={added || !quote} className="btn btn-pink btn-pop mt-6 w-full">
                    {added ? <><Check size={18} strokeWidth={3} /> {d.added}</> : <><ShoppingBag size={18} strokeWidth={2.6} /> {t.addToCart}</>}
                  </motion.button>
                </Step>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Back / Next, always at the foot of the slide; below laptop width it carries the live total too */}
        <div className="shrink-0 border-t-2 border-ink pb-[max(10px,env(safe-area-inset-bottom))] pt-[min(12px,1.6svh)] max-lg:-mx-5 max-lg:px-5 md:max-lg:-mx-8 md:max-lg:px-8 lg:pb-0">
          <div className="flex items-center justify-between gap-3 sm:gap-4">
            {/* the live total, on one row with Back and Next */}
            <p className="mr-auto min-w-0 lg:hidden">
              <span className="block text-[11px] font-extrabold uppercase tracking-[0.04em] text-fg2">{d.total}{pending ? ` ${d.updating}` : ""}</span>
              <AnimatedPrice paise={quote?.total ?? null} className="h-display block text-[24px] leading-none tabular-nums sm:text-[28px]" />
              <span className="meta block text-[11px] leading-[1.3] max-sm:hidden">{quote ? fill(d.perPc, { price: inr(quote.perPiece) }) : ""}</span>
            </p>
            <button className="link-action disabled:invisible max-lg:disabled:hidden" onClick={() => go(step - 1)} disabled={step === 0} aria-label={d.back}><ArrowLeft size={18} strokeWidth={2.6} /> <span className="max-sm:sr-only">{d.back}</span></button>
            {step < STEPS.length - 1 && (
              <button className="btn btn-yellow max-sm:!px-4" onClick={() => go(step + 1)}>
                {fill(d.next, { name: STEPS[step + 1] })} <ArrowRight size={18} strokeWidth={2.6} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Step({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="pw-h2 !text-[clamp(24px,min(3.4vw,4.6svh),44px)]">{title}</h3>
      <p className="mt-2 max-w-[52ch] text-[14px] font-medium leading-[1.5] text-fg2 sm:text-[15px] lg:mt-3 lg:text-[16px] max-lg:[@media(max-height:760px)]:hidden">{sub}</p>
      <div className="mt-4 lg:mt-[min(28px,3svh)]">{children}</div>
    </div>
  );
}

function Choice({ on, onClick, title, body, foot }: { on: boolean; onClick: () => void; title: string; body?: string; foot?: string }) {
  return (
    <motion.button
      type="button" onClick={onClick} aria-pressed={on} whileHover={{ y: -2 }} whileTap={{ y: 2 }}
      transition={{ type: "spring", stiffness: 500, damping: 28 }}
      className={`relative h-full rounded-[20px] border-2 border-ink p-5 text-left sm:p-6 transition-[background-color,box-shadow] ${on ? "bg-yellow shadow-[6px_6px_0_0_var(--pw-ink)]" : "bg-white shadow-pw-md hover:bg-yellow-tint"}`}
    >
      <span aria-hidden className={`absolute right-4 top-4 grid h-6 w-6 place-items-center rounded-full border-2 border-ink ${on ? "bg-pink text-white" : "bg-white"}`}>
        {on && <Check size={14} strokeWidth={3.2} />}
      </span>
      <span className="h-display block pr-8 text-[22px] sm:text-[26px]">{title}</span>
      {body && <span className="mt-2.5 block text-[16px] font-bold">{body}</span>}
      {foot && <span className="meta mt-2 block">{foot}</span>}
    </motion.button>
  );
}
