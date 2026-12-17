"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { openCart } from "@/store/ui";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, FileUp, ShoppingBag, Upload } from "lucide-react";
import { getQuote } from "@/app/actions";
import type { Quote } from "@/lib/pricing";
import { DEFAULT_CONFIG, QUANTITIES, inr, type Config, type ProductId } from "@/lib/catalog";
import { useCatalog } from "@/content/SiteProvider";
import { track } from "@/components/analytics/Beacon";
import { useCart } from "@/store/cart";
import PouchView from "@/components/three/PouchView";
import AnimatedPrice from "@/components/pricing/AnimatedPrice";

const STEPS = ["Pouch", "Finish", "Size", "Quantity", "Artwork", "Review"] as const;
const PREVIEWABLE = ["image/png", "image/jpeg", "image/webp"];

export default function Configurator() {
  const params = useSearchParams();
  const { add } = useCart();
  const { products: PRODUCTS, finishes: FINISHES, sizes: SIZES, qtyTolerance: QTY_TOLERANCE, describe, productOf, sizeOf } = useCatalog();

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
  const [artwork, setArtwork] = useState<{ name: string; url: string | null } | null>(null);
  const [added, setAdded] = useState(false);
  const spin = useRef(0);

  // Price always comes from the server.
  useEffect(() => {
    startTransition(async () => setQuote(await getQuote(config)));
  }, [config]);

  // Each step turns the pouch to show something different.
  useEffect(() => { spin.current = [0.35, 0.7, -0.5, 0.35, 0, Math.PI][step]; }, [step]);

  const set = <K extends keyof Config>(k: K, v: Config[K]) => { track("configure"); setConfig(c => ({ ...c, [k]: v })); };
  const go = (n: number) => { setDir(n > step ? 1 : -1); setStep(Math.max(0, Math.min(STEPS.length - 1, n))); };

  const onFile = (f: File | undefined) => {
    if (!f) return;
    if (artwork?.url) URL.revokeObjectURL(artwork.url);
    setArtwork({ name: f.name, url: PREVIEWABLE.includes(f.type) ? URL.createObjectURL(f) : null });
  };

  const addToCart = () => {
    add(config, artwork?.name);
    track("add_to_cart");
    setAdded(true);
    setTimeout(() => { openCart(); setAdded(false); }, 700);
  };

  const product = productOf(config.product);
  const dims = sizeOf(config.size).dims;

  return (
    <div className="container-pw grid gap-8 pb-16 pt-4 md:pb-24 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
      {/* Preview + live price */}
      <div className="lg:sticky lg:top-[104px] lg:self-start">
        <figure>
          <div className="relative overflow-hidden rounded-[20px] border-[3px] border-ink bg-blue shadow-[8px_8px_0_0_var(--pw-ink)]">
            <motion.div
              key={config.finish}
              initial={{ clipPath: "circle(0% at 50% 50%)" }} animate={{ clipPath: "circle(75% at 50% 50%)" }}
              transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}
              className={`pw-blob absolute left-1/2 top-1/2 border-2 border-ink h-[220px] w-[220px] -translate-x-1/2 sm:h-[280px] sm:w-[280px] -translate-y-1/2 md:h-[360px] md:w-[360px] ${config.finish === "gloss" ? "bg-pink" : "bg-yellow"}`}
            />
            <PouchView zipper={product.zipper} finish={config.finish} size={config.size} artworkUrl={artwork?.url} spin={spin} className="relative h-[320px] sm:h-[400px] md:h-[500px]" />
            <dl aria-live="polite" className="absolute left-3 top-3 flex gap-3 rounded-full border-2 border-ink bg-white px-4 py-2 text-[12px] font-extrabold uppercase tracking-[0.04em]">
              {([["W", dims.w], ["H", dims.h], ["Gusset", dims.g]] as const).map(([k, v]) => (
                <div key={k} className="flex gap-1"><dt className="text-fg2">{k}</dt><dd className="tabular-nums">{v} mm</dd></div>
              ))}
            </dl>
          </div>
          <figcaption className="meta mt-5">Illustrative 3D preview: drag to rotate. Printed colours and finish can differ from your screen.</figcaption>
        </figure>

        <div className="stamp mt-6 flex items-end justify-between gap-4 p-5 md:p-6">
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
      <div>
        <div className="flex items-baseline justify-between gap-4">
          <p className="chip shrink-0 !bg-yellow">Step {step + 1} of {STEPS.length}</p>
          <p className="meta truncate">{describe(config)}</p>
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

        <div className="relative mt-12 min-h-[420px] overflow-hidden">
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
                <Step title="Add your artwork" sub="Optional now — you can upload after payment too. Our artwork team checks every file before printing.">
                  <label className="flex cursor-pointer flex-col items-center gap-4 rounded-[20px] border-[3px] border-dashed border-ink bg-yellow-tint px-6 py-12 text-center transition-colors hover:bg-yellow">
                    <span className="grid h-14 w-14 place-items-center rounded-full border-2 border-ink bg-pink text-white"><Upload size={24} strokeWidth={2.4} /></span>
                    <span className="text-[15px] font-extrabold uppercase tracking-[0.04em]">{artwork ? "Replace file" : "Choose a file"}</span>
                    <span className="meta max-w-[36ch]">PNG or JPG appears on the 3D preview. PDF and AI files are accepted too.</span>
                    <input type="file" className="sr-only" accept=".png,.jpg,.jpeg,.webp,.pdf,.ai" onChange={e => onFile(e.target.files?.[0])} />
                  </label>
                  <AnimatePresence>
                    {artwork && (
                      <motion.div initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }} className="panel mt-4 flex items-center gap-4 p-4">
                        <FileUp size={20} strokeWidth={2.4} className="shrink-0" />
                        <span className="min-w-0 flex-1 truncate text-[16px] font-bold">{artwork.name}</span>
                        <span className="meta shrink-0">Awaiting review</span>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </Step>
              )}
              {step === 5 && (
                <Step title="Review your pouch" sub="Prices are checked again on our server at checkout.">
                  <dl className="panel divide-y-2 divide-ink">
                    {[
                      ["Pouch", product.name], ["Finish", FINISHES.find(f => f.id === config.finish)!.name], ["Size", SIZES.find(s => s.id === config.size)!.name],
                      ["Quantity", `${config.qty.toLocaleString("en-IN")} pcs (±${QTY_TOLERANCE})`], ["Artwork", artwork?.name ?? "Upload after payment"],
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

        <div className="mt-8 flex items-center justify-between gap-4 border-t-2 border-ink pt-6">
          <button className="link-action disabled:invisible" onClick={() => go(step - 1)} disabled={step === 0}><ArrowLeft size={18} strokeWidth={2.6} /> Back</button>
          {step < STEPS.length - 1 && (
            <button className="btn btn-yellow" onClick={() => go(step + 1)}>
              {step === 4 && !artwork ? "Skip for now" : `Next: ${STEPS[step + 1]}`} <ArrowRight size={18} strokeWidth={2.6} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Step({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="pw-h2">{title}</h2>
      <p className="mt-3 max-w-[52ch] text-[16px] font-medium leading-[1.6] text-fg2">{sub}</p>
      <div className="mt-8">{children}</div>
    </div>
  );
}

function Choice({ on, onClick, title, body, foot }: { on: boolean; onClick: () => void; title: string; body: string; foot?: string }) {
  return (
    <motion.button
      type="button" onClick={onClick} aria-pressed={on} whileHover={{ y: -2 }} whileTap={{ y: 2 }}
      transition={{ type: "spring", stiffness: 500, damping: 28 }}
      className={`relative h-full rounded-[20px] border-2 border-ink p-6 text-left transition-[background-color,box-shadow] ${on ? "bg-yellow shadow-[6px_6px_0_0_var(--pw-ink)]" : "bg-white shadow-pw-md hover:bg-yellow-tint"}`}
    >
      <span aria-hidden className={`absolute right-4 top-4 grid h-6 w-6 place-items-center rounded-full border-2 border-ink ${on ? "bg-pink text-white" : "bg-white"}`}>
        {on && <Check size={14} strokeWidth={3.2} />}
      </span>
      <span className="h-display block pr-8 text-[26px]">{title}</span>
      <span className="mt-2.5 block text-[16px] font-bold">{body}</span>
      {foot && <span className="meta mt-2 block">{foot}</span>}
    </motion.button>
  );
}
