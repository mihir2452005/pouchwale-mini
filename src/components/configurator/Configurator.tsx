"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { openCart } from "@/store/ui";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, Minus, Plus, ShoppingBag } from "lucide-react";
import { getQuote } from "@/app/actions";
import type { Quote } from "@/lib/pricing";
import {
  DEFAULT_CONFIG, FINISHES, PRODUCTS, SIZES, defaultQty, inr, MAX_VARIANTS, piecesOf, productOf, variantsOf,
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
  // step 4: the quantities ticked, each with its number of variants (one or more can be ticked)
  const [picks, setPicks] = useState<Record<number, number>>(() => ({ [defaultQty(quantities)]: 1 }));
  const [pending, startTransition] = useTransition();
  const [added, setAdded] = useState(false);
  const spin = useRef(0);

  // one cart line for every ticked quantity (still on offer); none left ticked falls back to the default quantity
  const ticked = quantities.filter(q => picks[q]);
  const lines: Config[] = (ticked.length ? ticked : [defaultQty(quantities)]).map(q => ({ ...config, qty: q, variants: picks[q] ?? 1 }));
  const linesKey = JSON.stringify(lines);

  // Price always comes from the server: each line priced there, then added up.
  useEffect(() => {
    const ls = JSON.parse(linesKey) as Config[];
    // an answer for a design the visitor has already changed is dropped, so a slow reply never shows an old price
    let stale = false;
    startTransition(async () => {
      try {
        const qs = await Promise.all(ls.map(l => getQuote(l)));
        if (stale) return;
        const sum = (k: "subtotal" | "gst" | "shipping" | "total") => qs.reduce((a, q) => a + q[k], 0);
        const pcs = ls.reduce((a, l) => a + piecesOf(l), 0);
        setQuote({ ...qs[0], subtotal: sum("subtotal"), gst: sum("gst"), shipping: sum("shipping"), total: sum("total"), perPiece: Math.round(sum("subtotal") / pcs) });
      } catch {
        // offline, a redeploy, or a quantity just taken off sale: no price (Add to cart waits) instead of an error page
        if (!stale) setQuote(null);
      }
    });
    return () => { stale = true; };
  }, [linesKey]);

  // Each step turns the pouch to show something different.
  useEffect(() => { spin.current = [0.35, -0.5, 0.7, 0.35, Math.PI][step]; }, [step]);

  const set = <K extends keyof Config>(k: K, v: Config[K]) => setConfig(c => ({ ...c, [k]: v }));
  // tick or untick a quantity (the last one ticked stays ticked); the pouch preview follows the one just ticked
  const toggleQty = (q: number) => {
    const on = !!picks[q];
    if (on && ticked.length <= 1) return;
    setPicks(p => { const n = { ...p }; if (on) delete n[q]; else n[q] = 1; return n; });
    if (!on) setConfig(c => ({ ...c, qty: q }));
  };
  // + or − on a quantity not ticked ticks it too
  const setVariants = (q: number, n: number) => {
    setPicks(p => ({ ...p, [q]: Math.max(1, Math.min(MAX_VARIANTS, n)) }));
    if (!picks[q]) setConfig(c => ({ ...c, qty: q }));
  };
  const designs = lines.reduce((a, l) => a + variantsOf(l), 0);
  const lineLabel = (l: Config) => `${names.pcs(l.qty)}${variantsOf(l) > 1 ? ` (${names.designs(variantsOf(l))})` : ""}`;
  const summary = lines.length === 1 ? names.describe(lines[0])
    : `${names.describe({ ...config, qty: lines[0].qty, variants: 1 }).replace(/ · [^·]*$/, "")} · ${lines.map(lineLabel).join(" + ")}`;
  const panel = useRef<HTMLDivElement>(null);
  const go = (n: number) => {
    setDir(n > step ? 1 : -1);
    setStep(Math.max(0, Math.min(STEPS.length - 1, n)));
    // each step starts at its own top (the step box scrolls on its own when a screen is short)
    panel.current?.scrollTo(0, 0);
  };

  const addToCart = () => {
    lines.forEach(l => add(l));
    setAdded(true);
    setTimeout(() => { openCart(); setAdded(false); }, 700);
  };

  const product = { ...productOf(config.product), ...names.product(config.product) };
  const dimsOf = useDims();
  const dims = dimsOf(config.size);

  return (
    // fills what is left of slide 3: preview and price on the left, the steps on the right (stacked on phones and tablets)
    <div data-move="order.designer" className="container-pw grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-[min(14px,1.8svh)] pb-0 pt-[min(14px,1.8svh)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-14 lg:pb-[min(28px,3svh)] lg:pt-[min(28px,3svh)]">
      {/* Preview + live price; on phones and tablets the review step hides the preview so the whole summary fits */}
      <div className={`flex min-h-0 min-w-0 flex-col ${step === STEPS.length - 1 ? "max-lg:hidden" : ""}`}>
        <figure className="flex min-h-0 flex-1 flex-col">
          <div className="relative h-[min(260px,22svh)] overflow-hidden rounded-[20px] border-[3px] border-ink bg-blue shadow-[6px_6px_0_0_var(--pw-ink)] sm:h-[min(380px,32svh)] lg:h-auto lg:min-h-0 lg:flex-1 lg:shadow-[8px_8px_0_0_var(--pw-ink)]">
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
          <p className="meta min-w-0 text-[13px] max-sm:hidden sm:flex-1 sm:truncate sm:text-right sm:text-[14px]" title={summary}>{summary}</p>
        </div>
        <ol className="mt-2 grid shrink-0 grid-cols-5 gap-1 sm:mt-3" aria-label={d.stepsLabel}>
          {STEPS.map((s, i) => (
            <li key={s}>
              <button onClick={() => go(i)} aria-current={i === step ? "step" : undefined} aria-label={fill(d.stepLabel, { n: i + 1, name: s })}
                className="group -mb-2 block w-full py-2 text-left sm:mb-0 sm:pb-0">
                <span className={`block h-3 rounded-full border-2 border-ink transition-colors ${i < step ? "bg-ink" : i === step ? "bg-pink" : "bg-white group-hover:bg-pink-tint"}`} />
                <span className={`mt-2 hidden text-[12px] font-extrabold uppercase tracking-[0.04em] sm:block ${i === step ? "text-ink" : "text-fg2"}`}>{s}</span>
              </button>
            </li>
          ))}
        </ol>

        {/* the step's options are sized to the screen height so every step fits without scrolling; on a very short screen the box can still be swiped */}
        <div ref={panel} data-scroll-box className="relative -mx-2 mt-[min(16px,2svh)] min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:mt-[min(26px,2.8svh)]">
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
                  <div className="grid grid-cols-2 gap-2 sm:gap-[min(16px,1.8svh)]">
                    {/* the only pouch we sell, so it is shown, not picked */}
                    <div className="rounded-[20px] border-2 border-ink bg-yellow px-3 py-3 shadow-[4px_4px_0_0_var(--pw-ink)] sm:px-5 sm:py-[min(20px,2.2svh)] sm:shadow-[6px_6px_0_0_var(--pw-ink)]">
                      <span className="h-display block text-[15px] sm:text-[clamp(18px,2.8svh,24px)]">{names.product(PRODUCTS[0].id).name}</span>
                      <span className="mt-1 block text-[12px] font-bold sm:mt-[min(8px,1svh)] sm:text-[15px]">{names.product(PRODUCTS[0].id).tagline}</span>
                      <span className="meta mt-1.5 block text-[11px] leading-[1.35] sm:text-[13px]">{names.product(PRODUCTS[0].id).bestFor}</span>
                    </div>
                    <label className="flex cursor-pointer items-center gap-2.5 rounded-[20px] border-2 border-ink bg-white px-3 py-3 shadow-pw-md sm:gap-4 sm:px-5 sm:py-[min(18px,2svh)] transition-colors has-[:checked]:bg-yellow hover:bg-yellow-tint">
                      <input type="checkbox" className="h-5 w-5 shrink-0 accent-pink sm:h-6 sm:w-6" checked={product.zipper}
                        onChange={e => set("product", e.target.checked ? "standup-zipper" : "standup")} />
                      <span>
                        <span className="block text-[14px] font-extrabold sm:text-[17px]">{t.zipperLabel}</span>
                        <span className="meta mt-0.5 block text-[12px] sm:text-[14px]">{names.product(PRODUCTS[1].id).tagline}</span>
                      </span>
                    </label>
                  </div>
                </Step>
              )}
              {step === 1 && (
                <Step title={t.sizeTitle} sub={fill(t.sizeSub)}>
                  <div className="grid grid-cols-3 gap-2 sm:gap-[min(16px,1.8svh)]">
                    {SIZES.map(s => (
                      <Choice key={s.id} on={config.size === s.id} onClick={() => set("size", s.id)} title={names.size(s.id)}
                        body={fill(d.sizeDims, dimsOf(s.id))} />
                    ))}
                  </div>
                </Step>
              )}
              {step === 2 && (
                <Step title={t.finishTitle} sub={fill(t.finishSub)}>
                  <div className="grid grid-cols-2 gap-2 sm:gap-[min(16px,1.8svh)]">
                    {FINISHES.map(f => (
                      <Choice key={f.id} on={config.finish === f.id} onClick={() => set("finish", f.id)} title={names.finish(f.id).name} body={names.finish(f.id).note} />
                    ))}
                  </div>
                </Step>
              )}
              {step === 3 && (
                <Step title={t.qtyTitle} sub={fill(t.qtySub)}>
                  {/* tick one or more quantities, each with its variants (designs) under it: 1 by default, as many as the customer wants; each variant is a full run of that quantity */}
                  <div className="grid grid-cols-3 gap-2 sm:gap-[min(16px,1.8svh)]">
                    {quantities.map(q => {
                      const on = !!picks[q];
                      const max = MAX_VARIANTS;
                      const n = picks[q] ?? 1;
                      const change = (next: number) => setVariants(q, next);
                      return (
                        <div key={q} className="flex flex-col gap-2">
                          <Choice on={on} onClick={() => toggleQty(q)} title={names.pcs(q)} />
                          <div className={`flex items-center justify-between gap-1 rounded-full border-2 border-ink px-1 py-1 transition-colors ${on ? "bg-white shadow-[3px_3px_0_0_var(--pw-ink)]" : "bg-white/70 opacity-60"}`}
                            role="group" aria-label={`${d.variantsLabel} · ${names.pcs(q)}`}>
                            <button type="button" aria-label={d.fewerVariants} disabled={n <= 1} onClick={() => change(n - 1)}
                              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 border-ink bg-yellow transition-colors hover:bg-yellow-tint disabled:cursor-not-allowed disabled:bg-white disabled:opacity-40">
                              <Minus size={16} strokeWidth={3} aria-hidden />
                            </button>
                            <span className="min-w-0 text-center leading-tight" aria-live="polite">
                              <span className="block text-[17px] font-extrabold tabular-nums">{n}</span>
                              <span className="block text-[10px] font-extrabold uppercase tracking-[0.04em] text-fg2 max-sm:hidden">{n === 1 ? d.variantOne : d.variantMany}</span>
                            </span>
                            <button type="button" aria-label={d.moreVariants} disabled={n >= max} onClick={() => change(n + 1)}
                              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 border-ink bg-yellow transition-colors hover:bg-yellow-tint disabled:cursor-not-allowed disabled:bg-white disabled:opacity-40">
                              <Plus size={16} strokeWidth={3} aria-hidden />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="meta mt-[min(12px,1.4svh)] text-[12px] leading-[1.4] sm:text-[13px] [@media(max-height:820px)]:hidden">{fill(t.variantsNote)}</p>
                </Step>
              )}
              {step === 4 && (
                <Step title={t.reviewTitle} sub={fill(t.reviewSub)}>
                  <dl className="panel grid grid-cols-3 gap-[2px] overflow-hidden bg-ink">
                    {[
                      [d.rowPouch, product.name], [d.rowSize, names.size(config.size)],
                      [d.rowDims, fill(d.sizeDims, dims)], [d.rowFinish, names.finish(config.finish).name],
                      [d.rowGusset, t.gusset],
                      [d.rowQty, lines.map(l => fill(variantsOf(l) > 1 ? d.qtyVariants : d.qtyValue, { qty: l.qty.toLocaleString("en-IN"), n: variantsOf(l), total: piecesOf(l).toLocaleString("en-IN") })).join(" + ")], [d.rowArtwork, designs > 1 ? fill(d.artDesigns, { n: designs }) : d.artLater],
                      [d.rowSubtotal, quote ? inr(quote.subtotal) : "-"], [fill(d.rowGst, { rate: quote ? quote.gstRate * 100 : 18 }), quote ? inr(quote.gst) : "-"],
                    ].map(([k, v], row) => (
                      <div key={row} className="min-w-0 bg-white px-2 py-[min(8px,0.9svh)] sm:px-3">
                        <dt className="meta text-[10px] font-extrabold uppercase leading-[1.3] tracking-[0.04em] sm:text-[11px]">{k}</dt><dd className="break-words text-[12px] font-bold leading-[1.3] sm:text-[14px]">{v}</dd>
                      </div>
                    ))}
                    <div className="col-span-full flex items-baseline justify-between gap-4 bg-yellow px-4 py-[min(10px,1.2svh)]">
                      <dt className="text-[16px] font-semibold">{d.rowTotal} <span className="meta text-[12px]">· {d.rowShipping} {quote ? (quote.shipping ? inr(quote.shipping) : d.free) : "-"}</span></dt>
                      <dd className="h-display text-[clamp(22px,3.4svh,30px)] tabular-nums">{quote ? inr(quote.total) : "-"}</dd>
                    </div>
                  </dl>
                  <p className="meta mt-[min(10px,1.2svh)] text-[12px] leading-[1.4] sm:text-[13px] [@media(max-height:700px)]:hidden">{fill(t.reviewNote)}</p>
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
            {step < STEPS.length - 1 ? (
              <button className="btn btn-yellow max-sm:!px-4" onClick={() => go(step + 1)}>
                {fill(d.next, { name: STEPS[step + 1] })} <ArrowRight size={18} strokeWidth={2.6} />
              </button>
            ) : (
              /* on the review step, Add to cart takes Next's place so the summary fits the screen */
              <motion.button whileTap={{ scale: 0.98 }} onClick={addToCart} disabled={added || !quote} className="btn btn-pink btn-pop max-sm:!px-4">
                {added ? <><Check size={18} strokeWidth={3} /> {d.added}</> : <><ShoppingBag size={18} strokeWidth={2.6} /> {t.addToCart}</>}
              </motion.button>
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
      <h3 className="pw-h2 !text-[clamp(22px,min(3vw,4.2svh),40px)]">{title}</h3>
      <p className="mt-1.5 max-w-[52ch] text-[14px] font-medium leading-[1.45] text-fg2 sm:text-[15px] lg:mt-[min(10px,1.2svh)] lg:text-[clamp(14px,2svh,16px)] max-lg:[@media(max-height:760px)]:hidden">{sub}</p>
      <div className="mt-[min(16px,1.8svh)] lg:mt-[min(22px,2.4svh)]">{children}</div>
    </div>
  );
}

function Choice({ on, onClick, title, body, foot }: { on: boolean; onClick: () => void; title: string; body?: string; foot?: string }) {
  return (
    <motion.button
      type="button" onClick={onClick} aria-pressed={on} whileHover={{ y: -2 }} whileTap={{ y: 2 }}
      transition={{ type: "spring", stiffness: 500, damping: 28 }}
      className={`relative h-full rounded-[16px] border-2 border-ink px-3 py-3 text-left sm:rounded-[20px] sm:px-5 sm:py-[min(20px,2.2svh)] transition-[background-color,box-shadow] ${on ? "bg-yellow shadow-[6px_6px_0_0_var(--pw-ink)]" : "bg-white shadow-pw-md hover:bg-yellow-tint"}`}
    >
      <span aria-hidden className={`absolute right-2 top-2 grid h-5 w-5 sm:right-4 sm:top-4 sm:h-6 sm:w-6 place-items-center rounded-full border-2 border-ink ${on ? "bg-pink text-white" : "bg-white"}`}>
        {on && <Check size={14} strokeWidth={3.2} />}
      </span>
      <span className="h-display block pr-5 text-[15px] sm:pr-8 sm:text-[clamp(18px,2.8svh,24px)]">{title}</span>
      {body && <span className="mt-1 block text-[12px] font-bold leading-[1.35] sm:mt-[min(8px,1svh)] sm:text-[15px]">{body}</span>}
      {foot && <span className="meta mt-2 block">{foot}</span>}
    </motion.button>
  );
}
