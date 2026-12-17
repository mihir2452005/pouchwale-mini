"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { scrollToY } from "@/components/layout/SmoothScroll";
import { cutArtwork, readArtwork, type Artwork, type CutOptions } from "@/lib/artwork";
import { useSearchParams } from "next/navigation";
import { openCart } from "@/store/ui";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowLeftRight, ArrowRight, Check, FileUp, RotateCcw, ShoppingBag, Upload, X } from "lucide-react";
import { getQuote } from "@/app/actions";
import type { Quote } from "@/lib/pricing";
import {
  DEFAULT_CONFIG, FINISHES, PRODUCTS, QUANTITIES, SIZES, QTY_TOLERANCE, describe, inr, productOf, sizeOf,
  type Config, type ProductId,
} from "@/lib/catalog";
import { useCart } from "@/store/cart";
import PouchView from "@/components/three/PouchView";
import AnimatedPrice from "@/components/pricing/AnimatedPrice";

const STEPS = ["Pouch", "Finish", "Size", "Quantity", "Artwork", "Review"] as const;

type Side = "front" | "back";
const SIDES: Side[] = ["front", "back"];
/** One uploaded file and how the customer has placed it on its panel.
 *  url: the picture made from the file (null while it is being read); exact: false when no browser can draw this kind of file. */
type Art = {
  name: string; url: string | null; exact: boolean; kind: string; busy: boolean; scale: number; x: number; y: number;
  /** the uploaded file this side came from and how it was cut, so the customer can change the layout */
  src?: { id: number; opts: CutOptions; twoPages: boolean };
};
const PLACED = { scale: 1, x: 0, y: 0 };

export default function Configurator() {
  const params = useSearchParams();
  const { add } = useCart();

  const initialProduct = PRODUCTS.some(p => p.id === params.get("product")) ? (params.get("product") as ProductId) : DEFAULT_CONFIG.product;
  // finish and size can arrive preselected too (the home page's quick configurator hands them over)
  const pick = <T extends { id: string }>(list: readonly T[], key: string, fallback: T["id"]) => (list.find(o => o.id === params.get(key))?.id ?? fallback) as T["id"];
  const [config, setConfig] = useState<Config>({
    ...DEFAULT_CONFIG, product: initialProduct,
    finish: pick(FINISHES, "finish", DEFAULT_CONFIG.finish), size: pick(SIZES, "size", DEFAULT_CONFIG.size),
  });
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [pending, startTransition] = useTransition();
  const [art, setArt] = useState<Record<Side, Art | null>>({ front: null, back: null });
  const [side, setSide] = useState<Side>("front");
  const [added, setAdded] = useState(false);
  const spin = useRef(0);
  const reading = useRef<Record<Side, number>>({ front: 0, back: 0 }); // newest file per side wins
  const sources = useRef(new Map<number, Artwork>()); // files already read, so they can be re-cut without reading again
  const sourceId = useRef(0);
  const [draftCut, setDraftCut] = useState<{ id: number; cut: number } | null>(null);

  // Price always comes from the server.
  useEffect(() => {
    startTransition(async () => setQuote(await getQuote(config)));
  }, [config]);

  // Each step turns the pouch to show something different.
  useEffect(() => { spin.current = [0.35, 0.7, -0.5, 0.35, 0, Math.PI][step]; }, [step]);

  const set = <K extends keyof Config>(k: K, v: Config[K]) => setConfig(c => ({ ...c, [k]: v }));
  const stepsTop = useRef<HTMLDivElement>(null);
  const go = (n: number) => {
    setDir(n > step ? 1 : -1);
    setStep(Math.max(0, Math.min(STEPS.length - 1, n)));
    // phones stack the steps under the preview: if the step's title has scrolled away, glide back up to it
    const top = stepsTop.current?.getBoundingClientRect().top;
    if (top !== undefined && top < 90) scrollToY(window.scrollY + top - 100);
  };

  // show the side being worked on
  const face = (s: Side) => { setSide(s); spin.current = s === "back" ? Math.PI : 0; };

  /** Cut a file that has been read and put it on the pouch: both sides when `opts.split`, else side `s` only. */
  const apply = async (id: number, name: string, s: Side, opts: CutOptions) => {
    const a = sources.current.get(id);
    if (!a) return false;
    const hit: Side[] = opts.split ? SIDES : [s];
    const tokens = hit.map(x => ++reading.current[x]);
    const { front, back } = await cutArtwork(a, opts);
    if (hit.some((x, i) => reading.current[x] !== tokens[i])) {
      URL.revokeObjectURL(front); if (back) URL.revokeObjectURL(back);
      return false;
    }
    const src = a.exact ? { id, opts, twoPages: !!a.page2 } : undefined;
    setArt(prev => {
      const next = { ...prev };
      const put = (to: Side, url: string, label: string) => {
        if (next[to]?.url && next[to]!.url !== url) URL.revokeObjectURL(next[to]!.url!);
        next[to] = { name: label, url, exact: a.exact, kind: a.kind, busy: false, src, ...PLACED };
      };
      if (back) { put("front", front, `${name} (front)`); put("back", back, `${name} (back)`); }
      else {
        put(s, front, name);
        // this file no longer fills both sides
        const other: Side = s === "front" ? "back" : "front";
        if (next[other]?.src?.id === id) { URL.revokeObjectURL(next[other]!.url!); next[other] = null; }
      }
      return next;
    });
    return true;
  };

  /** Put files on the pouch. One file on its own that shows both sides (a 2-page PDF, or a picture of the front and back)
   *  fills both sides. Otherwise the first file is the front and the second the back; a single file fills the next empty
   *  side (or replaces the selected one when both are full); `target` sends one file to a chosen side. */
  const onFiles = (list: FileList | null, target?: Side) => {
    const files = Array.from(list ?? []).slice(0, 2);
    if (!files.length) return;
    const sides: Side[] = target ? [target]
      : files.length === 2 ? SIDES
      : [!art.front ? "front" : !art.back ? "back" : side];
    const next = { ...art };
    sides.forEach((s, i) => {
      const f = files[i];
      if (!f) return;
      if (next[s]?.url) URL.revokeObjectURL(next[s]!.url!);
      next[s] = { name: f.name, url: null, exact: false, kind: "", busy: true, ...PLACED };
      const token = ++reading.current[s];
      // any file type, read in the browser
      void readArtwork(f).then(async a => {
        if (token !== reading.current[s]) return;
        const id = ++sourceId.current;
        sources.current.set(id, a);
        if (files.length === 1 && !target) {
          if (await apply(id, f.name, s, a.auto) && a.auto.split) face("front");
          return;
        }
        // a file meant for one side: if it shows both, that side gets its own part
        if (!a.auto.split) { await apply(id, f.name, s, a.auto); return; }
        const { front, back } = await cutArtwork(a, a.auto);
        const mine = s === "back" && back ? back : front;
        [front, back].forEach(u => { if (u && u !== mine) URL.revokeObjectURL(u); });
        if (token !== reading.current[s]) { URL.revokeObjectURL(mine); return; }
        setArt(prev => ({ ...prev, [s]: { name: f.name, url: mine, exact: true, kind: a.kind, busy: false, ...PLACED } }));
      });
    });
    setArt(next);
    face(sides[sides.length - 1]);
  };

  /** The customer corrects how the file is read: one side or front + back, which is which, where the split is. */
  const relayout = (patch: Partial<CutOptions>) => {
    const c = art[side];
    if (!c?.src) return;
    void apply(c.src.id, c.name.replace(/ \((front|back)\)$/, ""), side, { ...c.src.opts, ...patch });
  };
  const remove = (s: Side) => {
    reading.current[s]++;
    if (art[s]?.url) URL.revokeObjectURL(art[s]!.url!);
    setArt(a => ({ ...a, [s]: null }));
  };
  const place = (s: Side, p: Partial<typeof PLACED>) => setArt(a => (a[s] ? { ...a, [s]: { ...a[s]!, ...p } } : a));
  const hasArt = !!(art.front || art.back);
  const artworkName = hasArt
    ? SIDES.filter(s => art[s]).map(s => `${s === "front" ? "Front" : "Back"}: ${art[s]!.name}`).join(" · ")
    : undefined;
  const current = art[side];
  // the layout controls for the selected side's file
  const layout = current?.src && !current.busy
    ? { ...current.src, cut: draftCut?.id === current.src.id ? draftCut.cut : current.src.opts.cut }
    : null;

  const addToCart = () => {
    add(config, artworkName);
    setAdded(true);
    setTimeout(() => { openCart(); setAdded(false); }, 700);
  };

  const product = productOf(config.product);
  const dims = sizeOf(config.size).dims;

  return (
    <div className="container-pw grid grid-cols-[minmax(0,1fr)] gap-6 pb-10 pt-6 md:gap-8 md:pb-24 md:pt-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16">
      {/* Preview + live price */}
      <div className="min-w-0 lg:sticky lg:top-[104px] lg:self-start">
        <figure>
          <div className="relative overflow-hidden rounded-[20px] border-[3px] border-ink bg-blue shadow-[8px_8px_0_0_var(--pw-ink)]">
            <motion.div
              key={config.finish}
              initial={{ clipPath: "circle(0% at 50% 50%)" }} animate={{ clipPath: "circle(75% at 50% 50%)" }}
              transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}
              className={`pw-blob absolute left-1/2 top-1/2 border-2 border-ink h-[180px] w-[180px] -translate-x-1/2 sm:h-[280px] sm:w-[280px] -translate-y-1/2 md:h-[360px] md:w-[360px] ${config.finish === "gloss" ? "bg-pink" : "bg-yellow"}`}
            />
            <PouchView zipper={product.zipper} finish={config.finish} size={config.size} artFront={art.front} artBack={art.back} spin={spin} className="relative h-[250px] sm:h-[400px] md:h-[500px]" />
            <dl aria-live="polite" className="absolute left-3 top-3 flex gap-2 rounded-full border-2 border-ink bg-white px-3 py-1.5 text-[11px] font-extrabold sm:gap-3 sm:px-4 sm:py-2 sm:text-[12px] uppercase tracking-[0.04em]">
              {([["W", dims.w], ["H", dims.h], ["Gusset", dims.g]] as const).map(([k, v]) => (
                <div key={k} className="flex gap-1"><dt className="text-fg2">{k === "Gusset" ? <><span className="sm:hidden">G</span><span className="max-sm:hidden">Gusset</span></> : k}</dt><dd className="tabular-nums">{v}<span className="max-sm:hidden"> mm</span></dd></div>
              ))}
            </dl>
          </div>
          <figcaption className="meta mt-3 text-[13px] sm:mt-5"><span className="sm:hidden">Sizes in mm. </span>Illustrative 3D preview: drag to rotate. Printed colours and finish can differ from your screen.</figcaption>
        </figure>

        <div className="stamp mt-6 hidden items-end justify-between gap-4 p-5 sm:flex md:p-6">
          <div>
            <p className="eyebrow">Total {pending && <span className="normal-case tracking-normal">· updating</span>}</p>
            <AnimatedPrice paise={quote?.total ?? null} className="h-display mt-1 block text-[48px] leading-none tabular-nums" />
          </div>
          <p className="meta text-right">
            {quote ? `${inr(quote.perPiece)} per pouch` : " "}<br />incl. GST · {quote && quote.shipping ? `${inr(quote.shipping)} shipping` : "free shipping"}
          </p>
        </div>
      </div>

      {/* Steps */}
      <div ref={stepsTop} className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="chip shrink-0 !bg-yellow">Step {step + 1} of {STEPS.length}<span className="sm:hidden"> · {STEPS[step]}</span></p>
          <p className="meta min-w-0 text-[13px] sm:truncate sm:text-[14px]">{describe(config)}</p>
        </div>
        <ol className="mt-3 grid grid-cols-6 gap-1" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button onClick={() => go(i)} aria-current={i === step ? "step" : undefined} aria-label={`Step ${i + 1}: ${s}`}
                className="group block w-full pt-2 text-left">
                <span className={`block h-3 rounded-full border-2 border-ink transition-colors ${i < step ? "bg-ink" : i === step ? "bg-pink" : "bg-white group-hover:bg-pink-tint"}`} />
                <span className={`mt-2 hidden text-[12px] font-extrabold uppercase tracking-[0.04em] sm:block ${i === step ? "text-ink" : "text-fg2"}`}>{s}</span>
              </button>
            </li>
          ))}
        </ol>

        <div className="relative mt-7 min-h-[300px] overflow-hidden sm:mt-12 sm:min-h-[420px]">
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
                <Step title="Pick your pouch" sub="Both stand on the shelf. The zipper keeps the product fresh after opening.">
                  <div className="grid gap-4 sm:grid-cols-2">
                    {PRODUCTS.map(p => (
                      <Choice key={p.id} on={config.product === p.id} onClick={() => set("product", p.id)} title={p.name} body={p.tagline} foot={p.bestFor} />
                    ))}
                  </div>
                </Step>
              )}
              {step === 1 && (
                <Step title="Choose a finish" sub="Two different materials, each with its own price.">
                  <div className="grid gap-4 sm:grid-cols-2">
                    {FINISHES.map(f => (
                      <Choice key={f.id} on={config.finish === f.id} onClick={() => set("finish", f.id)} title={f.name} body={f.note} />
                    ))}
                  </div>
                </Step>
              )}
              {step === 2 && (
                <Step title="Choose a size" sub="Width × height × bottom gusset. An artwork template is available for every size.">
                  <div className="grid gap-4 sm:grid-cols-3">
                    {SIZES.map(s => (
                      <Choice key={s.id} on={config.size === s.id} onClick={() => set("size", s.id)} title={s.name}
                        body={`${s.dims.w} × ${s.dims.h} × ${s.dims.g} mm`} />
                    ))}
                  </div>
                </Step>
              )}
              {step === 3 && (
                <Step title="How many pouches?" sub={`Each order is ±${QTY_TOLERANCE} pieces. Fewer made: the difference is refunded. More made: they ship too, billed after dispatch.`}>
                  <div className="grid gap-4 sm:grid-cols-3">
                    {QUANTITIES.map(q => (
                      <Choice key={q} on={config.qty === q} onClick={() => set("qty", q)} title={`${q.toLocaleString("en-IN")} pcs`}
                        body={`${(q - QTY_TOLERANCE).toLocaleString("en-IN")}–${(q + QTY_TOLERANCE).toLocaleString("en-IN")} delivered`} />
                    ))}
                  </div>
                </Step>
              )}
              {step === 4 && (
                <Step title="Add your artwork" sub="Any file works — it appears on the 3D pouch straight away. Optional now: you can also upload after payment. Our artwork team checks every file before printing.">
                  <label className="flex cursor-pointer flex-col items-center gap-3 rounded-[20px] border-[3px] border-dashed border-ink bg-yellow-tint px-6 py-6 text-center transition-colors hover:bg-yellow sm:py-8">
                    <span className="grid h-12 w-12 place-items-center rounded-full border-2 border-ink bg-pink text-white"><Upload size={22} strokeWidth={2.4} /></span>
                    <span className="text-[15px] font-extrabold uppercase tracking-[0.04em]">{hasArt ? "Add or replace files" : "Choose files"}</span>
                    <span className="meta max-w-[40ch]">One file with both sides (like a front &amp; back sheet or a 2-page PDF) fills the whole pouch. Or add two files: front first, then back. Any format works.</span>
                    <input type="file" multiple className="sr-only"
                      onChange={e => { onFiles(e.target.files); e.target.value = ""; }} />
                  </label>

                  {/* one slot per side: pick a slot to turn the pouch and adjust that side */}
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    {SIDES.map(s => {
                      const a = art[s], on = side === s;
                      return (
                        <div key={s} className={`relative flex items-center gap-3 rounded-[16px] border-2 border-ink p-3 transition-colors ${on ? "bg-yellow shadow-[4px_4px_0_0_var(--pw-ink)]" : "bg-white hover:bg-yellow-tint"}`}>
                          <button type="button" onClick={() => face(s)} aria-pressed={on} className="absolute inset-0 rounded-[14px]" aria-label={`Show the ${s}`} />
                          <span className="pointer-events-none grid h-14 w-10 shrink-0 place-items-center overflow-hidden rounded-[6px] border-2 border-ink bg-white">
                            {a?.url
                              // eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing for next/image to optimise
                              ? <img src={a.url} alt="" className="h-full w-full object-cover" />
                              : <FileUp size={16} strokeWidth={2.4} className={a?.busy ? "animate-pulse" : ""} />}
                          </span>
                          <span className="pointer-events-none min-w-0 flex-1">
                            <span className="block text-[12px] font-extrabold uppercase tracking-[0.04em]">{s === "front" ? "Front" : "Back"}</span>
                            <span className="block truncate text-[14px] font-bold">{a ? a.name : "No file yet"}</span>
                            {a && <span className="block truncate text-[12px] font-semibold text-fg2">{a.busy ? "Reading…" : a.exact ? `${a.kind} · on the pouch` : "Team will open it"}</span>}
                          </span>
                          {a ? (
                            <button type="button" onClick={() => remove(s)} aria-label={`Remove ${s} artwork`}
                              className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 border-ink bg-white hover:bg-pink hover:text-white">
                              <X size={15} strokeWidth={2.8} />
                            </button>
                          ) : (
                            <label className="relative shrink-0 cursor-pointer rounded-full border-2 border-ink bg-white px-3 py-1 text-[12px] font-extrabold uppercase hover:bg-pink hover:text-white">
                              Add
                              <input type="file" className="sr-only"
                                onChange={e => { onFiles(e.target.files, s); e.target.value = ""; }} />
                            </label>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {current && (
                    <div className="panel mt-4 p-4 sm:p-5">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-[13px] font-extrabold uppercase tracking-[0.04em]">Adjust {side} artwork</p>
                        {current.exact && (
                          <button type="button" className="link-action text-[13px]" onClick={() => place(side, PLACED)}>
                            <RotateCcw size={14} strokeWidth={2.6} /> Reset
                          </button>
                        )}
                      </div>
                      {current.busy ? (
                        <p className="meta mt-2">Reading the file…</p>
                      ) : current.exact ? (
                        <div className="mt-3 grid gap-3">
                          {layout && (
                              <div className="grid gap-3 border-b-2 border-ink pb-4">
                                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="What this file shows">
                                  <span className="mr-1 text-[14px] font-bold">This file shows</span>
                                  {([["One side", false], ["Front + back", true]] as const).map(([label, v]) => (
                                    <button key={label} type="button" aria-pressed={layout.opts.split === v} onClick={() => relayout({ split: v })}
                                      className={`rounded-full border-2 border-ink px-3 py-1 text-[12px] font-extrabold uppercase transition-colors ${layout.opts.split === v ? "bg-ink text-white" : "bg-white hover:bg-yellow-tint"}`}>
                                      {label}
                                    </button>
                                  ))}
                                </div>
                                {layout.opts.split && (
                                  <>
                                    <button type="button" className="link-action justify-self-start text-[13px]" onClick={() => relayout({ swap: !layout.opts.swap })}>
                                      <ArrowLeftRight size={14} strokeWidth={2.6} /> Swap front and back
                                    </button>
                                    {!layout.twoPages && (
                                      <label className="grid grid-cols-[96px_1fr] items-center gap-3 text-[14px] font-bold">
                                        {layout.opts.axis === "x" ? "Split line" : "Split (top / bottom)"}
                                        <input type="range" min={0.15} max={0.85} step={0.005} value={layout.cut} className="accent-pink"
                                          onChange={e => { const v = Number(e.target.value); setDraftCut({ id: layout.id, cut: v }); relayout({ cut: v }); }} />
                                      </label>
                                    )}
                                  </>
                                )}
                                <p className="meta">
                                  {layout.opts.split
                                    ? layout.twoPages ? "Page 1 is the front, page 2 the back." : "We split this file into a front and a back. Not right? Move the split line, swap them, or choose One side."
                                    : "Is this a picture of both sides? Choose Front + back."}
                                </p>
                              </div>
                          )}
                          {([["Size", "scale", 0.3, 2.5], ["Left / right", "x", -0.5, 0.5], ["Up / down", "y", -0.5, 0.5]] as const).map(([label, k, min, max]) => (
                            <label key={k} className="grid grid-cols-[96px_1fr] items-center gap-3 text-[14px] font-bold">
                              {label}
                              <input type="range" min={min} max={max} step={0.01} value={current[k]} className="accent-pink"
                                onChange={e => place(side, { [k]: Number(e.target.value) })} />
                            </label>
                          ))}
                        </div>
                      ) : (
                        <p className="meta mt-2">Browsers can&rsquo;t draw this file type, so the pouch shows a &ldquo;file received&rdquo; panel. Our artwork team will open it and send you a proof.</p>
                      )}
                    </div>
                  )}
                </Step>
              )}
              {step === 5 && (
                <Step title="Review your pouch" sub="Prices are checked again on our server at checkout.">
                  <dl className="panel divide-y-2 divide-ink">
                    {[
                      ["Pouch", product.name], ["Finish", FINISHES.find(f => f.id === config.finish)!.name], ["Size", SIZES.find(s => s.id === config.size)!.name],
                      ["Quantity", `${config.qty.toLocaleString("en-IN")} pcs (±${QTY_TOLERANCE})`], ["Artwork", artworkName ?? "Upload after payment"],
                      ["Subtotal", quote ? inr(quote.subtotal) : "—"], [`GST (${quote ? quote.gstRate * 100 : 18}%)`, quote ? inr(quote.gst) : "—"],
                      ["Shipping", quote ? (quote.shipping ? inr(quote.shipping) : "Free") : "—"],
                    ].map(([k, v]) => (
                      <div key={k} className="flex items-baseline justify-between gap-4 px-6 py-3">
                        <dt className="meta">{k}</dt><dd className="truncate text-right text-[16px] font-bold">{v}</dd>
                      </div>
                    ))}
                    <div className="flex items-baseline justify-between gap-4 px-6 py-4">
                      <dt className="text-[16px] font-semibold">Total</dt>
                      <dd className="h-display text-[30px] tabular-nums">{quote ? inr(quote.total) : "—"}</dd>
                    </div>
                  </dl>
                  <motion.button whileTap={{ scale: 0.98 }} onClick={addToCart} disabled={added || !quote} className="btn btn-pink btn-pop mt-6 w-full">
                    {added ? <><Check size={18} strokeWidth={3} /> Added — opening cart</> : <><ShoppingBag size={18} strokeWidth={2.6} /> Add to cart</>}
                  </motion.button>
                </Step>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Back / Next. On phones it sticks to the bottom of the screen with the live total, so the next step is always one tap away. */}
        <div className="sticky bottom-0 z-20 -mx-5 mt-6 border-t-2 border-ink bg-white px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 sm:static sm:mx-0 sm:mt-8 sm:bg-transparent sm:px-0 sm:pb-0 sm:pt-6">
          <div className="mb-3 flex items-baseline justify-between gap-3 sm:hidden">
            <span className="text-[12px] font-extrabold uppercase tracking-[0.04em] text-fg2">Total{pending ? " · updating" : ""}</span>
            <span className="text-right">
              <AnimatedPrice paise={quote?.total ?? null} className="h-display text-[28px] leading-none tabular-nums" />
              <span className="meta ml-2 text-[12px]">{quote ? `${inr(quote.perPiece)}/pc` : ""}</span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <button className="link-action disabled:invisible" onClick={() => go(step - 1)} disabled={step === 0}><ArrowLeft size={18} strokeWidth={2.6} /> Back</button>
            {step < STEPS.length - 1 && (
              <button className="btn btn-yellow" onClick={() => go(step + 1)}>
                {step === 4 && !hasArt ? "Skip for now" : `Next: ${STEPS[step + 1]}`} <ArrowRight size={18} strokeWidth={2.6} />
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
      <h2 className="pw-h2">{title}</h2>
      <p className="mt-3 max-w-[52ch] text-[15px] font-medium leading-[1.55] text-fg2 sm:text-[16px] sm:leading-[1.6]">{sub}</p>
      <div className="mt-6 sm:mt-8">{children}</div>
    </div>
  );
}

function Choice({ on, onClick, title, body, foot }: { on: boolean; onClick: () => void; title: string; body: string; foot?: string }) {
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
      <span className="mt-2.5 block text-[16px] font-bold">{body}</span>
      {foot && <span className="meta mt-2 block">{foot}</span>}
    </motion.button>
  );
}
