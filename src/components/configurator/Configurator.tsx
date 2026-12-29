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
  MAX_CART,
} from "@/lib/catalog";
import { useCart } from "@/store/cart";
import PouchView from "@/components/three/PouchView";
import AnimatedPrice from "@/components/pricing/AnimatedPrice";
import QuantityNote from "@/components/pricing/QuantityNote";
import { useContent, useDims, useFill, useNames, useRules, useSiteVersion } from "@/content/SiteProvider";
import { useKeep } from "@/store/keep";
import { scrollToId } from "@/components/layout/SmoothScroll";

/** Step names, in order (the wording comes from Admin → Website content → Slide 3).
 *  Artwork is uploaded after payment, so there is no artwork step. */
const STEP_DEFAULTS = ["Pouch", "Size", "Finish", "Quantity", "Review"] as const;

const STEPPER = "grid h-9 w-9 shrink-0 lg:h-11 lg:w-11 lg:[@media(max-height:700px)]:h-8 lg:[@media(max-height:700px)]:w-8 place-items-center rounded-full border-2 border-ink bg-yellow transition-colors hover:bg-yellow-tint disabled:cursor-not-allowed disabled:bg-white disabled:opacity-40";

export default function Configurator() {
  const { order: t, designer: d, messages } = useContent();
  const fill = useFill();
  const names = useNames();
  // a list saved in Admin before the artwork step was removed still has six names: drop its fifth ("Artwork")
  const stepNames = t.steps.length === 6 ? t.steps.filter((_, i) => i !== 4) : t.steps;
  const STEPS = STEP_DEFAULTS.map((s, i) => stepNames[i] || s);
  const params = useSearchParams();
  const { add, items } = useCart();
  const full = items.length >= MAX_CART;
  const rules = useRules();
  const { quantities } = rules;
  const version = useSiteVersion(); // new prices were published: ask again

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

  // an automatic update of the page keeps the design and the step (a choice taken off sale meanwhile falls back)
  useKeep("designer", () => ({ config, step }), k => {
    const c = k.config;
    if (PRODUCTS.some(p => p.id === c.product) && FINISHES.some(f => f.id === c.finish) && SIZES.some(s => s.id === c.size)) setConfig({ ...DEFAULT_CONFIG, ...c });
    setStep(Math.max(0, Math.min(STEPS.length - 1, k.step)));
  });

  // one quantity per design, in as many variants as wanted; a quantity taken off sale falls back to the default one
  const qty = quantities.includes(config.qty) ? config.qty : defaultQty(quantities);
  const variants = variantsOf(config);
  const line: Config = { ...config, qty, variants };
  const lineKey = JSON.stringify(line);

  // Price always comes from the server.
  useEffect(() => {
    // an answer for a design the visitor has already changed is dropped, so a slow reply never shows an old price
    let stale = false;
    startTransition(async () => {
      try {
        const q = await getQuote(JSON.parse(lineKey) as Config);
        if (!stale) setQuote(q);
      } catch {
        // offline, a redeploy, or a quantity just taken off sale: no price (Add to cart waits) instead of an error page
        if (!stale) setQuote(null);
      }
    });
    return () => { stale = true; };
  }, [lineKey, version]);

  // Each step turns the pouch to show something different.
  useEffect(() => { spin.current = [0.35, -0.5, 0.7, 0.35, Math.PI][step]; }, [step]);

  const set = <K extends keyof Config>(k: K, v: Config[K]) => setConfig(c => ({ ...c, [k]: v }));
  const setVariants = (n: number) => set("variants", Math.max(1, Math.min(MAX_VARIANTS, n)));
  const summary = names.describe(line);
  const steps = useRef<HTMLDivElement>(null);
  const go = (n: number) => {
    setDir(n > step ? 1 : -1);
    setStep(Math.max(0, Math.min(STEPS.length - 1, n)));
    // each step starts at its own top: on a short screen the page may have been scrolled down to the last options
    if (steps.current && steps.current.getBoundingClientRect().top < 78) scrollToId("order");
  };

  const addToCart = () => {
    if (!add(line)) return;
    setAdded(true);
    // back to the first step with one variant, ready for "Add another item" in the cart
    setTimeout(() => { openCart(); setAdded(false); go(0); set("variants", 1); }, 700);
  };

  const product = { ...productOf(config.product), ...names.product(config.product) };
  const dimsOf = useDims();
  const dims = dimsOf(config.size);

  // on a short phone screen only the first sentence of the caption shows, whole, instead of a cut line
  const [captionStart, ...more] = fill(t.previewCaption).split(/(?<=[.!?])\s+/);
  const captionRest = more.join(" ");
  return (
    // fills what is left of slide 3 and grows with the step: preview and price on the left, the steps on the right (stacked on phones and tablets)
    <div data-move="order.designer" data-kept className={`container-pw grid flex-1 grid-cols-[minmax(0,1fr)] ${step >= 3 ? "grid-rows-[1fr]" : "grid-rows-[auto_1fr]"} gap-[min(14px,1.8svh)] pb-0 pt-[min(14px,1.8svh)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:grid-rows-[1fr] lg:gap-14 lg:pb-[min(28px,3svh)] lg:pt-[min(28px,3svh)]`}>
      {/* Preview + live price; the quantity and review steps hide the preview on phones and tablets so everything on them fits */}
      <div className={`flex min-w-0 flex-col ${step >= 3 ? "max-lg:hidden" : ""}`}>
        <figure className="flex flex-1 flex-col">
          <div className="relative h-[clamp(170px,27svh,300px)] overflow-hidden rounded-[20px] border-[3px] border-ink bg-blue shadow-[6px_6px_0_0_var(--pw-ink)] sm:h-[clamp(200px,32svh,380px)] lg:h-auto lg:min-h-[240px] lg:flex-1 lg:shadow-[8px_8px_0_0_var(--pw-ink)]">
            <motion.div
              key={config.finish}
              initial={{ clipPath: "circle(0% at 50% 50%)" }} animate={{ clipPath: "circle(75% at 50% 50%)" }}
              transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}
              className="pw-blob absolute left-1/2 top-[calc(50%+17px)] aspect-square h-[72%] max-w-[90%] -translate-x-1/2 -translate-y-1/2 border-2 border-ink bg-pink"
            />
            <PouchView zipper={product.zipper} finish={config.finish} size={config.size} spin={spin} className="absolute inset-0" />
            <dl aria-live="polite" className="absolute left-3 top-3 flex gap-2 rounded-full border-2 border-ink bg-white px-3 py-1.5 text-[12px] font-extrabold sm:gap-3 sm:px-4 sm:py-2 sm:text-[12px] uppercase tracking-[0.04em]">
              {([["h", dims.h], ["w", dims.w], ["g", dims.g]] as const).map(([k, v]) => (
                <div key={k} className="flex gap-1"><dt className="text-fg2">{k === "g" ? <><span className="sm:hidden">{d.dimGShort}</span><span className="max-sm:hidden">{d.dimG}</span></> : k === "w" ? d.dimW : d.dimH}</dt><dd className="tabular-nums">{v}<span className="max-sm:hidden"> {d.mm}</span></dd></div>
              ))}
            </dl>
          </div>
          <figcaption className="meta mt-2 shrink-0 text-[13px] leading-[1.35] lg:mt-3 lg:line-clamp-2 lg:text-[13px]">{d.sizesInMm && <span className="sm:hidden">{d.sizesInMm} </span>}{captionStart}{captionRest && <span> {captionRest}</span>}</figcaption>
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
      <div ref={steps} className="flex min-w-0 flex-col">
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

        {/* the step's options are sized to the screen height so a step fits one screen where it can; on a shorter screen the slide grows and the page scrolls */}
        <div className="relative -mx-2 mt-[min(16px,2svh)] flex-1 overflow-x-clip px-2 pb-4 lg:[@media(max-height:700px)]:pb-2 lg:mt-[min(26px,2.8svh)]">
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
                      <span className="meta mt-1.5 block text-[12px] leading-[1.35] sm:text-[13px]">{names.product(PRODUCTS[0].id).bestFor}</span>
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
                <Step title={t.qtyTitle}>
                  <QuantityNote qty={qty} rule className="mb-[min(16px,1.8svh)] bg-yellow-tint lg:[@media(max-height:800px)]:mb-2.5 lg:[@media(max-height:800px)]:py-1.5" />
                  {/* one quantity, in one or more variants (designs); each variant is a full run of that quantity */}
                  <div className="grid grid-cols-3 gap-2 sm:gap-[min(16px,1.8svh)]">
                    {quantities.map(q => <Choice key={q} on={qty === q} onClick={() => set("qty", q)} title={names.pcs(q)} />)}
                  </div>
                  <div role="group" aria-label={`${d.variantsLabel} · ${names.pcs(qty)}`}
                    className="mt-[min(10px,1.2svh)] overflow-hidden lg:mt-[min(16px,1.8svh)] lg:[@media(max-height:800px)]:mt-2.5 rounded-[16px] border-2 border-ink bg-white shadow-pw-md sm:rounded-[20px]">
                    <div className="flex items-center justify-between gap-4 px-4 py-[min(6px,0.8svh)] sm:px-5 lg:py-[min(12px,1.4svh)] lg:[@media(max-height:800px)]:py-1">
                      <span className="text-[15px] font-extrabold uppercase tracking-[0.02em] sm:text-[17px]">{d.variantsLabel}</span>
                      <span className="flex items-center gap-3">
                        <button type="button" aria-label={d.fewerVariants} disabled={variants <= 1} onClick={() => setVariants(variants - 1)} className={STEPPER}>
                          <Minus size={18} strokeWidth={3} aria-hidden />
                        </button>
                        <span className="min-w-[36px] text-center text-[20px] font-extrabold tabular-nums" aria-live="polite">{variants}</span>
                        <button type="button" aria-label={d.moreVariants} disabled={variants >= MAX_VARIANTS} onClick={() => setVariants(variants + 1)} className={STEPPER}>
                          <Plus size={18} strokeWidth={3} aria-hidden />
                        </button>
                      </span>
                    </div>
                    <p aria-live="polite" className="flex items-baseline justify-between gap-3 whitespace-nowrap border-t-2 border-ink bg-yellow-tint px-4 py-[min(5px,0.7svh)] sm:px-5 lg:py-[min(12px,1.4svh)] lg:[@media(max-height:800px)]:py-0.5">
                      <span className="text-[14px] font-extrabold uppercase tracking-[0.02em] sm:text-[17px]">{d.totalPieces}</span>
                      <span className="text-right text-[16px] font-extrabold tabular-nums sm:text-[20px]">{fill(d.totalPiecesValue, { total: piecesOf(line).toLocaleString("en-IN") })}</span>
                    </p>
                  </div>
                  <p className="meta mt-[min(12px,1.4svh)] text-[13px] leading-[1.4] lg:[@media(max-height:820px)]:hidden">{fill(t.variantsHelp)}</p>
                </Step>
              )}
              {step === 4 && (
                <Step title={t.reviewTitle} sub={fill(t.reviewSub)} full>
                  {/* the whole order as a list, one detail on each line, ending in the amount to pay */}
                  <dl className="panel overflow-hidden bg-white">
                    {[
                      [d.rowPouch, names.product(PRODUCTS[0].id).name, product.zipper ? d.withZipper : d.withoutZipper],
                      [d.rowSize, names.size(config.size), fill(d.sizeInWords, dims)],
                      [d.rowFinish, names.finish(config.finish).name, ""],
                      [d.rowPrinting, d.printValue, d.printNote],
                      [d.rowQty, fill(d.totalPiecesValue, { total: piecesOf(line).toLocaleString("en-IN") }), variants > 1 ? fill(d.qtySplit, { n: variants, qty: qty.toLocaleString("en-IN") }) : ""],
                      [d.rowArtwork, d.artLater, variants > 1 ? d.artEach : ""],
                    ].map(([label, value, note], row) => (
                      <ReviewLine key={row} label={label} className={row ? "border-t-[1.5px] border-ink/10" : ""}>
                        <span className="text-[14px] font-extrabold sm:text-[15px]">{value}</span>{note && ` ${note}`}
                        {row === 4 && rules.tolerance > 0 && <span className="block text-[12px] text-fg2 sm:text-[13px]">{fill(t.variantQtyNote)}</span>}
                      </ReviewLine>
                    ))}
                    <ReviewLine label={d.rowPrice} className="border-t-2 border-ink">
                      {quote ? (
                        <span className="flex flex-wrap justify-between gap-x-4 tabular-nums">
                          <span>{fill(d.priceSum, { subtotal: inr(quote.subtotal), gst: inr(quote.gst), rate: Math.round(quote.gstRate * 10000) / 100 })}</span>
                          <span>{quote.shipping ? fill(d.priceShipping, { price: inr(quote.shipping) }) : d.priceFreeShipping}</span>
                        </span>
                      ) : "-"}
                    </ReviewLine>
                    <div className="flex items-center justify-between gap-4 border-t-2 border-ink bg-yellow px-3 py-[clamp(4px,calc(1.8svh-7px),12px)] sm:px-[18px]">
                      <dt className="text-[16px] font-extrabold sm:text-[17px]">{d.toPay}</dt>
                      <dd className="h-display text-[clamp(22px,3.4svh,30px)] leading-none tabular-nums">{quote ? inr(quote.total) : "-"}</dd>
                    </div>
                  </dl>
                </Step>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Back / Next at the foot of the slide; on phones and tablets it carries the live total and stays in view at the foot of the screen */}
        <div className="shrink-0 border-t-2 border-ink bg-white max-lg:sticky max-lg:bottom-0 max-lg:z-20 pb-[max(10px,env(safe-area-inset-bottom))] pt-[min(12px,1.6svh)] max-lg:-mx-5 max-lg:px-5 md:max-lg:-mx-8 md:max-lg:px-8 lg:pb-0">
          <div className="flex items-center justify-between gap-2 sm:gap-4">
            {/* the live total, on one row with Back and Next */}
            <p className="mr-auto min-w-0 lg:hidden">
              <span className="block text-[12px] font-extrabold uppercase tracking-[0.04em] text-fg2">{d.total}{pending ? ` ${d.updating}` : ""}</span>
              <AnimatedPrice paise={quote?.total ?? null} className="h-display block text-[24px] leading-none tabular-nums max-[374px]:text-[19px] sm:text-[28px]" />
              <span className="meta block text-[12px] leading-[1.3] max-sm:hidden">{quote ? fill(d.perPc, { price: inr(quote.perPiece) }) : ""}</span>
            </p>
            <button className="link-action max-sm:min-h-11 max-sm:min-w-9 max-sm:justify-center disabled:invisible max-lg:disabled:hidden" onClick={() => go(step - 1)} disabled={step === 0} aria-label={d.back}><ArrowLeft size={18} strokeWidth={2.6} /> <span className="max-sm:sr-only">{d.back}</span></button>
            {step < STEPS.length - 1 ? (
              <button className="btn btn-yellow max-sm:!px-4 max-[374px]:!px-3 max-[374px]:!text-[12px] max-[374px]:[&_svg]:hidden" onClick={() => go(step + 1)}>
                {fill(d.next, { name: STEPS[step + 1] })} <ArrowRight size={18} strokeWidth={2.6} />
              </button>
            ) : (
              /* on the review step, Add to cart takes Next's place so the summary fits the screen */
              <motion.button whileTap={{ scale: 0.98 }} onClick={addToCart} disabled={added || full || !quote} className="btn btn-pink btn-pop max-sm:!px-4 max-[374px]:!px-3 max-[374px]:!text-[12px] max-[374px]:[&_svg]:hidden">
                {added ? <><Check size={18} strokeWidth={3} /> {d.added}</> : <><ShoppingBag size={18} strokeWidth={2.6} /> {t.addToCart}</>}
              </motion.button>
            )}
          </div>
          {full && step === STEPS.length - 1 && !added && <p role="alert" className="mt-2 text-[14px] font-bold text-pink-shade">{fill(messages.cartFull, { max: MAX_CART })}</p>}
        </div>
      </div>
    </div>
  );
}

/** One line of the review list: the label on the left, what the customer chose on the right. */
function ReviewLine({ label, className = "", children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`grid grid-cols-[68px_minmax(0,1fr)] items-baseline gap-2.5 px-3 py-[clamp(1px,calc(1.6svh-9px),7px)] sm:grid-cols-[86px_minmax(0,1fr)] sm:px-[18px] ${className}`}>
      <dt className="text-[13px] font-semibold leading-[1.35] text-fg2 sm:text-[14px]">{label}</dt>
      <dd className="min-w-0 break-words text-[13px] font-semibold leading-[1.35] sm:text-[14px]">{children}</dd>
    </div>
  );
}

/** `full`: a step with a lot to show; on short screens its line of text gives way so the rest fits. */
function Step({ title, sub, full = false, children }: { title: string; sub?: string; full?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="pw-h2 !text-[clamp(22px,min(3vw,4.2svh),40px)]">{title}</h3>
      {sub && <p className={`mt-1.5 max-w-[52ch] text-[14px] font-medium leading-[1.45] text-fg2 sm:text-[15px] lg:mt-[min(10px,1.2svh)] lg:text-[clamp(14px,2svh,16px)] ${full ? "lg:[@media(max-height:700px)]:hidden" : ""}`}>{sub}</p>}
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
      <span aria-hidden className={`absolute right-1.5 top-1.5 max-[374px]:-right-1.5 max-[374px]:-top-1.5 grid h-[18px] w-[18px] sm:right-4 sm:top-4 sm:h-6 sm:w-6 lg:max-xl:right-2 lg:max-xl:top-2 lg:max-xl:h-5 lg:max-xl:w-5 place-items-center rounded-full border-2 border-ink ${on ? "bg-pink text-white" : "bg-white"}`}>
        {on && <Check size={14} strokeWidth={3.2} />}
      </span>
      <span className="h-display block pr-5 text-[15px] max-[374px]:pr-0 max-[374px]:text-[13px] sm:pr-8 sm:text-[clamp(18px,2.8svh,24px)]">{title}</span>
      {body && <span className="mt-1 block text-[13px] font-bold leading-[1.35] sm:mt-[min(8px,1svh)] sm:text-[15px]">{body}</span>}
      {foot && <span className="meta mt-2 block">{foot}</span>}
    </motion.button>
  );
}
