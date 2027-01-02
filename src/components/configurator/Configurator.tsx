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
import ReviewSpec, { SizeDrawing } from "./ReviewSpec";
import { useContent, useDims, useFill, useNames, useRules, useSiteVersion } from "@/content/SiteProvider";
import { useFull } from "@/store/full";
import { useKeep } from "@/store/keep";
import { designAdded, designProblem, setDesign } from "@/store/design-look";
import { DESIGN_SCREENS } from "@/lib/design-look";
import { scrollToId } from "@/components/layout/SmoothScroll";

const STEPPER = "grid h-9 w-9 shrink-0 lg:h-11 lg:w-11 lg:h700:h-8 lg:h700:w-8 place-items-center rounded-full border-2 border-ink bg-yellow transition-colors hover:bg-yellow-tint disabled:cursor-not-allowed disabled:bg-white disabled:opacity-40";

export default function Configurator() {
  const { order: t, designer: d, messages } = useContent();
  const fill = useFill();
  const names = useNames();
  // a list saved in Admin before the artwork step was removed still has six names: drop its fifth ("Artwork")
  const stepNames = t.steps.length === 6 ? t.steps.filter((_, i) => i !== 4) : t.steps;
  // in order; the wording comes from Admin → Website content → Slide 3. Artwork is uploaded after payment, so there is no artwork step.
  const STEPS = DESIGN_SCREENS.map((s, i) => stepNames[i] || s);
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
  // so does one whose machine time is booked for today, as long as another is still open
  const booked = useFull(), open = quantities.filter(q => !booked.includes(q)), allFull = !open.length;
  const offered = allFull ? quantities : open;
  const qty = offered.includes(config.qty) ? config.qty : defaultQty(offered);
  const fullNote = allFull ? t.qtyAllFull : booked.includes(config.qty) ? fill(messages.qtyFull, { qty: names.pcs(config.qty) }) : "";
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
        if (!stale) { setQuote(null); designProblem("price"); }
      }
    });
    return () => { stale = true; };
  }, [lineKey, version]);

  // Each step turns the pouch to show something different.
  useEffect(() => { spin.current = [0.35, -0.5, 0.7, 0.35, Math.PI][step]; }, [step]);

  // the customer journey: the screen that is open, what is chosen and what went wrong on it
  const total = quote?.total ?? null, someFull = open.length < quantities.length;
  useEffect(() => {
    const c = JSON.parse(lineKey) as Config;
    setDesign(step + 1, { product: c.product, size: c.size, finish: c.finish, qty: c.qty, variants: variantsOf(c), total },
      [...(step === 3 && someFull ? [allFull ? "all-full" as const : "some-full" as const] : []), ...(step === 4 && full ? ["cart-full" as const] : [])]);
  }, [step, lineKey, total, someFull, allFull, full]);

  const set = <K extends keyof Config>(k: K, v: Config[K]) => setConfig(c => ({ ...c, [k]: v }));
  const setVariants = (n: number) => set("variants", Math.max(1, Math.min(MAX_VARIANTS, n)));
  const summary = names.describe(line);
  const top = useRef<HTMLDivElement>(null);
  const go = (n: number) => {
    setDir(n > step ? 1 : -1);
    setStep(Math.max(0, Math.min(STEPS.length - 1, n)));
    // each step starts at its own top: on a short screen the page may have been scrolled down to the last options
    if (top.current && top.current.getBoundingClientRect().top < 78) scrollToId("order");
  };

  const addToCart = () => {
    if (!add(line)) return;
    setAdded(true);
    designAdded();
    // back to the first step with one variant, ready for "Add another item" in the cart
    setTimeout(() => { openCart(); setAdded(false); go(0); set("variants", 1); }, 700);
  };

  const product = { ...productOf(config.product), ...names.product(config.product) };
  const dimsOf = useDims();
  const dims = dimsOf(config.size);

  // the price facts beside the total: the same on every screen
  const perPouch = quote ? fill(d.perPouch, { price: inr(quote.perPiece) }) : " ";
  const included = `${d.inclGst} · ${quote && quote.shipping ? fill(d.paidShipping, { price: inr(quote.shipping) }) : d.freeShipping}`;
  return (
    // fills what is left of slide 3 and grows with the step: preview and price on the left, the steps on the right (stacked on phones and tablets, side by side again on a phone held sideways)
    <div data-move="order.designer" data-kept className="container-pw grid flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] side:grid-cols-[minmax(0,0.7fr)_minmax(0,1fr)] side:grid-rows-[1fr] side:gap-x-6 gap-[min(14px,calc(1.8*var(--svh)))] pb-0 pt-[min(14px,calc(1.8*var(--svh)))] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:grid-rows-[1fr] lg:gap-14 lg:pb-[min(28px,calc(3*var(--svh)))] lg:pt-[min(28px,calc(3*var(--svh)))]">
      {/* Preview + live price: in the same place on every step */}
      <div ref={top} className="flex min-w-0 flex-col">
        <figure className="flex flex-1 flex-col">
          <div className="relative h-[clamp(170px,calc(27*var(--svh)),300px)] overflow-hidden rounded-[20px] border-[3px] border-ink bg-blue shadow-[6px_6px_0_0_var(--pw-ink)] sm:h-[clamp(200px,calc(32*var(--svh)),380px)] side:!h-[max(170px,calc(calc(100*var(--svh))-190px))] lg:h-auto lg:min-h-[240px] lg:flex-1 lg:shadow-[8px_8px_0_0_var(--pw-ink)]">
            <motion.div
              key={config.finish}
              initial={{ clipPath: "circle(0% at 50% 50%)" }} animate={{ clipPath: "circle(75% at 50% 50%)" }}
              transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}
              className="pw-blob absolute left-1/2 top-[calc(50%+17px)] aspect-square h-[72%] max-w-[90%] -translate-x-1/2 -translate-y-1/2 border-2 border-ink bg-pink"
            />
            <PouchView zipper={product.zipper} finish={config.finish} size={config.size} spin={spin} className="absolute inset-0" />
            <dl aria-live="polite" className="absolute left-3 top-3 flex gap-2 whitespace-nowrap rounded-full border-2 border-ink bg-white px-3 py-1.5 text-[11px] font-extrabold sm:text-[12px] sm:gap-3 sm:px-4 sm:py-2 side:gap-2 side:px-3 side:py-1.5 side:text-[10px] uppercase tracking-[0.04em]">
              {([["h", dims.h], ["w", dims.w], ["g", dims.g]] as const).map(([k, v]) => (
                <div key={k} className="flex gap-1"><dt className="text-fg2">{k === "g" ? d.dimG : k === "w" ? d.dimW : d.dimH}</dt><dd className="tabular-nums">{v} {d.mm}</dd></div>
              ))}
            </dl>
          </div>
          <figcaption className="meta mt-2 shrink-0 text-[13px] leading-[1.35] side:text-[12px] lg:mt-3 lg:text-[13px]">{fill(t.previewCaption)}</figcaption>
        </figure>

        <div className="stamp mt-[min(20px,calc(2.2*var(--svh)))] hidden shrink-0 items-end justify-between gap-4 px-5 py-[min(16px,calc(1.8*var(--svh)))] lg:flex">
          <div>
            <p className="eyebrow">{d.total} {pending && <span className="normal-case tracking-normal">{d.updating}</span>}</p>
            <AnimatedPrice paise={quote?.total ?? null} className="h-display mt-1 block text-[clamp(32px,calc(5*var(--svh)),48px)] leading-none tabular-nums" />
          </div>
          <p className="meta text-right">{perPouch}<br />{included}</p>
        </div>
      </div>

      {/* Steps */}
      <div className="flex min-w-0 flex-col">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="chip shrink-0 !bg-yellow">{fill(d.stepOf, { n: step + 1, total: STEPS.length })}</p>
          <p className="meta min-w-0 text-[13px] max-sm:basis-full sm:flex-1 sm:text-right sm:text-[14px]">{summary}</p>
        </div>
        <ol className="mt-2 grid shrink-0 grid-cols-5 gap-1 sm:mt-3 side:mt-1" aria-label={d.stepsLabel}>
          {STEPS.map((s, i) => (
            <li key={s}>
              <button onClick={() => go(i)} aria-current={i === step ? "step" : undefined} aria-label={fill(d.stepLabel, { n: i + 1, name: s })}
                className="group block w-full pt-2 text-left max-sm:pb-1">
                <span className={`block h-3 rounded-full border-2 border-ink transition-colors ${i < step ? "bg-ink" : i === step ? "bg-pink" : "bg-white group-hover:bg-pink-tint"}`} />
                <span className={`mt-1.5 block text-[min(10.5px,2.8vw)] font-extrabold uppercase leading-[1.2] sm:mt-2 sm:text-[12px] sm:tracking-[0.04em] side:mt-1 side:text-[9.5px] side:tracking-normal ${i === step ? "text-ink" : "text-fg2"}`}>{s}</span>
              </button>
            </li>
          ))}
        </ol>

        {/* the step's options are sized to the screen height so a step fits one screen where it can; on a shorter screen the slide grows and the page scrolls */}
        <div className="relative -mx-2 mt-[min(16px,calc(2*var(--svh)))] flex-1 overflow-x-clip px-2 pb-4 lg:h700:pb-2 lg:mt-[min(26px,calc(2.8*var(--svh)))]">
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
                  <div className="grid grid-cols-2 gap-2 sm:gap-[min(16px,calc(1.8*var(--svh)))]">
                    {/* the only pouch we sell, so it is shown, not picked */}
                    <div className="rounded-[20px] border-2 border-ink bg-yellow px-3 py-3 shadow-[4px_4px_0_0_var(--pw-ink)] sm:px-5 sm:py-[min(20px,calc(2.2*var(--svh)))] sm:shadow-[6px_6px_0_0_var(--pw-ink)]">
                      <span className="h-display block text-[15px] sm:text-[clamp(18px,calc(2.8*var(--svh)),24px)]">{names.product(PRODUCTS[0].id).name}</span>
                      <span className="mt-1 block text-[12px] font-bold sm:mt-[min(8px,calc(1*var(--svh)))] sm:text-[15px]">{names.product(PRODUCTS[0].id).tagline}</span>
                      <span className="meta mt-1.5 block text-[12px] leading-[1.35] sm:text-[13px]">{names.product(PRODUCTS[0].id).bestFor}</span>
                    </div>
                    <label className="flex cursor-pointer items-center gap-2.5 rounded-[20px] border-2 border-ink bg-white px-3 py-3 shadow-pw-md sm:gap-4 sm:px-5 sm:py-[min(18px,calc(2*var(--svh)))] transition-colors has-[:checked]:bg-yellow hover:bg-yellow-tint">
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
                  <div className="grid grid-cols-3 gap-2 sm:gap-[min(16px,calc(1.8*var(--svh)))]">
                    {SIZES.map(s => (
                      <Choice key={s.id} on={config.size === s.id} onClick={() => set("size", s.id)} title={names.size(s.id)}
                        body={fill(d.sizeDims, dimsOf(s.id))} />
                    ))}
                  </div>
                </Step>
              )}
              {step === 2 && (
                <Step title={t.finishTitle} sub={fill(t.finishSub)}>
                  <div className="grid grid-cols-2 gap-2 sm:gap-[min(16px,calc(1.8*var(--svh)))]">
                    {FINISHES.map(f => (
                      <Choice key={f.id} on={config.finish === f.id} onClick={() => set("finish", f.id)} title={names.finish(f.id).name} body={names.finish(f.id).note} />
                    ))}
                  </div>
                </Step>
              )}
              {step === 3 && (
                <Step title={t.qtyTitle}>
                  <QuantityNote qty={qty} rule className="mb-[min(16px,calc(1.8*var(--svh)))] bg-yellow-tint lg:h800:mb-2.5 lg:h800:py-1.5" />
                  {/* one quantity, in one or more variants (designs); each variant is a full run of that quantity */}
                  <div className="grid grid-cols-3 gap-2 sm:gap-[min(16px,calc(1.8*var(--svh)))]">
                    {quantities.map(q => <Choice key={q} on={qty === q && !booked.includes(q)} onClick={() => set("qty", q)} title={names.pcs(q)} full={booked.includes(q) ? t.qtyFull : undefined} />)}
                  </div>
                  {open.length < quantities.length && <p role="status" className="mt-2 text-[13px] font-bold leading-[1.4] sm:text-[14px]">{allFull ? t.qtyAllFull : t.qtyFullNote}</p>}
                  <div role="group" aria-label={`${d.variantsLabel} · ${names.pcs(qty)}`}
                    className="mt-[min(10px,calc(1.2*var(--svh)))] overflow-hidden lg:mt-[min(16px,calc(1.8*var(--svh)))] lg:h800:mt-2.5 rounded-[16px] border-2 border-ink bg-white shadow-pw-md sm:rounded-[20px]">
                    <div className="flex items-center justify-between gap-4 px-4 max-[319px]:gap-2 max-[319px]:px-2.5 py-[min(6px,calc(0.8*var(--svh)))] sm:px-5 lg:py-[min(12px,calc(1.4*var(--svh)))] lg:h800:py-1">
                      <span className="text-[15px] font-extrabold uppercase tracking-[0.02em] max-[319px]:text-[13px] sm:text-[17px]">{d.variantsLabel}</span>
                      <span className="flex items-center gap-3 max-[319px]:gap-1.5">
                        <button type="button" aria-label={d.fewerVariants} disabled={variants <= 1} onClick={() => setVariants(variants - 1)} className={STEPPER}>
                          <Minus size={18} strokeWidth={3} aria-hidden />
                        </button>
                        <span className="min-w-[36px] text-center text-[20px] font-extrabold tabular-nums" aria-live="polite">{variants}</span>
                        <button type="button" aria-label={d.moreVariants} disabled={variants >= MAX_VARIANTS} onClick={() => setVariants(variants + 1)} className={STEPPER}>
                          <Plus size={18} strokeWidth={3} aria-hidden />
                        </button>
                      </span>
                    </div>
                    <p aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-x-3 whitespace-nowrap border-t-2 border-ink bg-yellow-tint px-4 py-[min(5px,calc(0.7*var(--svh)))] sm:px-5 lg:py-[min(12px,calc(1.4*var(--svh)))] lg:h800:py-0.5">
                      <span className="text-[14px] font-extrabold uppercase tracking-[0.02em] sm:text-[17px]">{d.totalPieces}</span>
                      <span className="text-right text-[16px] font-extrabold tabular-nums sm:text-[20px]">{fill(d.totalPiecesValue, { total: piecesOf(line).toLocaleString("en-IN") })}</span>
                    </p>
                  </div>
                </Step>
              )}
              {step === 4 && (
                <Step title={t.reviewTitle} sub={fill(t.reviewSub)}>
                  {/* the whole order as a specification sheet, ending in the amount to pay */}
                  <ReviewSpec item={fill(d.specItem, { n: items.length + 1 })} name={names.product(PRODUCTS[0].id).name} heading={d.specHeading}
                    rows={[
                      { label: d.specSize, value: fill(d.sizeDims, dims), aside: names.size(config.size) },
                      { label: d.rowFinish, value: names.finish(config.finish).name },
                      { label: d.rowPrinting, value: d.printValue, note: d.printNote },
                      { label: d.specZipper, value: product.zipper ? d.specYes : d.specNo },
                      { label: d.rowQty, value: fill(d.totalPiecesValue, { total: piecesOf(line).toLocaleString("en-IN") }),
                        note: [variants > 1 && fill(d.qtySplit, { n: variants, qty: qty.toLocaleString("en-IN") }), rules.tolerance > 0 && fill(t.variantQtyNote)].filter(Boolean).join(" · ") },
                      { label: d.rowArtwork, value: d.artLater, note: variants > 1 ? d.artEach : "" },
                      { label: d.rowPrice, value: quote ? inr(quote.subtotal) : "-",
                        note: quote ? `${fill(d.specGst, { gst: inr(quote.gst), rate: Math.round(quote.gstRate * 10000) / 100 })} · ${quote.shipping ? fill(d.priceShipping, { price: inr(quote.shipping) }) : d.priceFreeShipping}` : "" },
                    ]}
                    drawing={<SizeDrawing dims={dims} zipper={product.zipper} mm={d.mm} gusset={`${d.dimG} ${dims.g} ${d.mm}`} note={d.specDrawingNote}
                      shown={fill(d.specShown, { option: product.zipper ? d.withZipper : d.withoutZipper })} label={fill(d.sizeInWords, dims)} />}>
                    <div className="flex items-center justify-between gap-4 border-b-[3px] border-ink bg-yellow px-2 py-[clamp(4px,calc(calc(1.8*var(--svh))-7px),12px)]">
                      <dt className="text-[16px] font-extrabold sm:text-[17px]">{d.toPay}</dt>
                      <dd className="h-display text-[clamp(22px,calc(3.4*var(--svh)),30px)] leading-none tabular-nums">{quote ? inr(quote.total) : "-"}</dd>
                    </div>
                  </ReviewSpec>
                </Step>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Back / Next at the foot of the slide; on phones and tablets it carries the live total and stays in view at the foot of the screen */}
        <div className="shrink-0 border-t-2 border-ink bg-white max-lg:sticky max-lg:bottom-0 max-lg:z-20 pb-[max(10px,env(safe-area-inset-bottom))] pt-[min(12px,calc(1.6*var(--svh)))] max-lg:-mx-5 max-lg:px-5 md:max-lg:-mx-8 md:max-lg:px-8 side:!pb-[max(6px,env(safe-area-inset-bottom))] side:!pt-1.5 side:!ml-0 side:!pl-0 lg:pb-0">
          <div className="flex items-center justify-between gap-x-2 gap-y-1 max-lg:flex-wrap sm:gap-x-4 side:gap-x-2">
            {/* what the price includes on one line, then the live total on one row with Back and Next */}
            <p className="meta basis-full text-[12px] leading-[1.3] side:text-[11px] lg:hidden">{perPouch} · {included}</p>
            <p className="mr-auto shrink-0 lg:hidden">
              <span className="block text-[12px] font-extrabold uppercase tracking-[0.04em] text-fg2">{d.total}{pending ? ` ${d.updating}` : ""}</span>
              <AnimatedPrice paise={quote?.total ?? null} className="h-display block text-[24px] leading-none tabular-nums max-[429px]:text-[21px] max-[374px]:text-[19px] max-[339px]:text-[16px] sm:text-[28px] side:text-[22px] side:max-sm:text-[19px]" />
            </p>
            <button className="link-action side:min-h-11 side:min-w-9 side:justify-center max-sm:min-h-11 max-sm:min-w-9 max-[319px]:!min-w-6 max-sm:justify-center disabled:invisible max-lg:disabled:hidden" data-press={`design-back-${step + 1}`} onClick={() => go(step - 1)} disabled={step === 0} aria-label={d.back}><ArrowLeft size={18} strokeWidth={2.6} /> {d.back}</button>
            {step < STEPS.length - 1 ? (
              <button className="btn btn-yellow side:!min-h-11 side:!px-4 side:max-sm:!px-3 side:max-sm:!text-[12px] side:max-sm:[&_svg]:hidden max-sm:!px-4 max-[374px]:!px-3 max-[374px]:!text-[12px] max-[339px]:!px-2.5 max-[339px]:!text-[11px] max-[429px]:[&_svg]:hidden" data-press={`design-next-${step + 1}`} onClick={() => go(step + 1)}>
                {fill(d.next, { name: STEPS[step + 1] })} <ArrowRight size={18} strokeWidth={2.6} />
              </button>
            ) : (
              /* on the review step, Add to cart takes Next's place so the summary fits the screen */
              <motion.button data-press="design-add" whileTap={{ scale: 0.98 }} onClick={addToCart} disabled={added || full || allFull || !quote} className="btn btn-pink btn-pop side:!min-h-11 side:max-sm:!px-3 side:max-sm:!text-[12px] side:max-sm:[&_svg]:hidden max-sm:!px-4 max-[374px]:!px-3 max-[374px]:!text-[12px] max-[429px]:[&_svg]:hidden">
                {added ? <><Check size={18} strokeWidth={3} /> {d.added}</> : <><ShoppingBag size={18} strokeWidth={2.6} /> {t.addToCart}</>}
              </motion.button>
            )}
          </div>
          {full && step === STEPS.length - 1 && !added && <p role="alert" className="mt-2 text-[14px] font-bold text-pink-shade">{fill(messages.cartFull, { max: MAX_CART })}</p>}
          {fullNote && step === STEPS.length - 1 && !added && <p role="status" className="mt-2 text-[14px] font-bold">{fullNote}</p>}
        </div>
      </div>
    </div>
  );
}

function Step({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="pw-h2 !text-[clamp(22px,min(3vw,calc(4.2*var(--svh))),40px)]">{title}</h3>
      {sub && <p className="mt-1.5 max-w-[52ch] text-[14px] font-medium leading-[1.45] text-fg2 sm:text-[15px] lg:mt-[min(10px,calc(1.2*var(--svh)))] lg:text-[clamp(14px,calc(2*var(--svh)),16px)]">{sub}</p>}
      <div className="mt-[min(16px,calc(1.8*var(--svh)))] lg:mt-[min(22px,calc(2.4*var(--svh)))]">{children}</div>
    </div>
  );
}

/** `full`: why it can't be picked now */
function Choice({ on, onClick, title, body, foot, full }: { on: boolean; onClick: () => void; title: string; body?: string; foot?: string; full?: string }) {
  return (
    <motion.button
      type="button" onClick={onClick} aria-pressed={on} disabled={full !== undefined} whileHover={full === undefined ? { y: -2 } : undefined} whileTap={full === undefined ? { y: 2 } : undefined}
      transition={{ type: "spring", stiffness: 500, damping: 28 }}
      className={`relative h-full rounded-[16px] border-2 border-ink px-3 py-3 text-left sm:rounded-[20px] sm:px-5 sm:py-[min(20px,calc(2.2*var(--svh)))] side:px-3 transition-[background-color,box-shadow] ${full !== undefined ? "cursor-not-allowed border-dashed bg-ink/5" : on ? "bg-yellow shadow-[6px_6px_0_0_var(--pw-ink)]" : "bg-white shadow-pw-md hover:bg-yellow-tint"}`}
    >
      {full === undefined && <span aria-hidden className={`absolute right-1.5 top-1.5 max-[374px]:right-1 max-[374px]:top-1 grid h-[18px] w-[18px] max-[374px]:h-[14px] max-[374px]:w-[14px] max-[374px]:[&_svg]:size-2 sm:right-4 sm:top-4 sm:h-6 sm:w-6 lg:max-xl:right-2 lg:max-xl:top-2 lg:max-xl:h-5 lg:max-xl:w-5 side:right-1.5 side:top-1.5 side:h-[18px] side:w-[18px] place-items-center rounded-full border-2 border-ink ${on ? "bg-pink text-white" : "bg-white"}`}>
        {on && <Check size={14} strokeWidth={3.2} />}
      </span>}
      <span className={`h-display block pr-5 text-[15px] max-[374px]:pr-0 max-[374px]:text-[13px] sm:pr-8 sm:text-[clamp(18px,calc(2.8*var(--svh)),24px)] side:pr-5 side:text-[15px] ${full !== undefined ? "text-fg2 line-through" : ""}`}>{title}</span>
      {full && <span className="mt-1 block text-[13px] font-extrabold leading-[1.35] text-pink-shade sm:text-[15px] side:text-[13px]">{full}</span>}
      {body && <span className="mt-1 block text-[13px] font-bold leading-[1.35] sm:mt-[min(8px,calc(1*var(--svh)))] sm:text-[15px] side:text-[13px]">{body}</span>}
      {foot && <span className="meta mt-2 block">{foot}</span>}
    </motion.button>
  );
}
