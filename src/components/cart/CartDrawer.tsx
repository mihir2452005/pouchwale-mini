"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type MouseEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Plus, Trash2, X } from "lucide-react";
import { quoteCart } from "@/app/actions";
import { useCart } from "@/store/cart";
import { useFull } from "@/store/full";
import { closeCart, useCartOpen } from "@/store/ui";
import AnimatedPrice from "@/components/pricing/AnimatedPrice";
import QuantityNote from "@/components/pricing/QuantityNote";
import MiniPouch from "@/components/cart/MiniPouch";
import { lockScroll, scrollToId } from "@/components/layout/SmoothScroll";
import { inr, piecesOf, variantsOf } from "@/lib/catalog";
import { useContent, useFill, useNames, useRules, useSiteVersion } from "@/content/SiteProvider";

type CartQuote = Awaited<ReturnType<typeof quoteCart>>;
const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * The cart, as a panel that slides in from the right on any page. Prices are always re-read from the server;
 * nothing here adds amounts up in the browser.
 */
export default function CartDrawer() {
  const { cart: t, messages } = useContent();
  const booked = useFull();
  const fill = useFill();
  const { product: productOf, describe, pcs } = useNames();
  const open = useCartOpen();
  const path = usePathname();
  const still = useReducedMotion();
  const { items, remove, ready, dropped, keepQuantities } = useCart();
  const { quantities } = useRules();
  const [fetched, setFetched] = useState<{ for: string; quote: CartQuote } | null>(null);
  const [failed, setFailed] = useState(false);
  const [, start] = useTransition();
  const panel = useRef<HTMLDivElement>(null);

  // a quote only counts for the exact set of items it was asked for
  // (and the prices it was asked under)
  const version = useSiteVersion();
  const sig = `${version}|${items.map(i => `${i.key}:${i.variants ?? 1}`).join(",")}`;
  const quote = fetched?.for === sig ? fetched.quote : null;
  const count = ready ? items.length : 0;

  // lines for a quantity no longer offered can't be priced: take them out (this panel is on every page)
  useEffect(() => { if (ready) keepQuantities(quantities); }, [ready, sig, quantities, keepQuantities]);

  useEffect(() => {
    if (!open || !ready || !items.length) return;
    let stale = false;
    start(async () => {
      try {
        const q = await quoteCart(items.map(({ product, finish, size, qty, variants }) => ({ product, finish, size, qty, variants: variants ?? 1 })));
        if (!stale) { setFetched({ for: sig, quote: q }); setFailed(false); }
      } catch { if (!stale) setFailed(true); }
    });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sig stands for the items
  }, [open, ready, sig]);

  // moving to another page closes it
  useEffect(() => closeCart, [path]);

  // while open: page holds still, Escape closes, focus stays inside and returns to where it came from
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    lockScroll(true);
    panel.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeCart();
      if (e.key !== "Tab" || !panel.current) return;
      const els = panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); lockScroll(false); before?.focus?.(); };
  }, [open]);

  // order and checkout are slides of the home page: glide there instead of loading a page
  const goTo = (id: string) => (e: MouseEvent) => {
    closeCart();
    if (path !== "/") return;
    e.preventDefault();
    history.replaceState(null, "", `#${id}`);
    setTimeout(() => scrollToId(id), 60); // after the drawer lets go of the scroll lock
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70]">
          <motion.div aria-hidden onClick={closeCart} className="absolute inset-0 bg-ink/45"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }} />
          <motion.div ref={panel} role="dialog" aria-modal="true" aria-label={t.title} data-scroll-box data-move="cart.panel"
            initial={still ? { opacity: 0 } : { x: "100%" }} animate={still ? { opacity: 1 } : { x: 0 }} exit={still ? { opacity: 0 } : { x: "100%" }}
            transition={{ duration: 0.45, ease: EASE }}
            className="absolute inset-y-0 right-0 flex w-full max-w-[460px] flex-col overflow-hidden border-l-[3px] border-ink bg-white sm:inset-y-3 sm:right-3 sm:rounded-[20px] sm:border-[3px] sm:shadow-[8px_8px_0_0_var(--pw-ink)]">
            <header className="flex shrink-0 items-center justify-between gap-4 border-b-2 border-ink bg-yellow px-6 py-[min(20px,calc(2.4*var(--svh)))]">
              <div>
                <h2 className="pw-h3">{t.title}</h2>
                <p className="mt-0.5 text-[13px] font-semibold sm:text-[14px]">{count ? fill(count === 1 ? t.countOne : t.countMany, { count }) : t.countNone}</p>
              </div>
              <button type="button" data-autofocus onClick={closeCart} aria-label={t.close}
                className="loud-round hover:!bg-ink hover:text-white">
                <X size={20} strokeWidth={2.4} aria-hidden />
              </button>
            </header>

            {dropped && t.dropped && <p role="status" className="shrink-0 border-b-2 border-ink bg-yellow-tint px-6 py-3 text-[14px] font-bold">{t.dropped}</p>}
            {count === 0 ? (
              <div className="flex flex-1 flex-col items-start justify-center gap-4 px-6">
                <p className="pw-h2">{t.emptyTitle}</p>
                <p className="max-w-[34ch] text-[16px] font-semibold leading-[1.6] text-fg2">{fill(t.emptyBody)}</p>
                <Link href="/#order" onClick={goTo("order")} className="btn btn-pink mt-2">{t.emptyButton} <ArrowRight size={18} strokeWidth={2.4} /></Link>
              </div>
            ) : (
              <>
                {/* the designs, with "Add another item" right under the last one; a long cart scrolls inside the list. On a short
                    screen everything above the total scrolls as one, so the list is never squeezed into a sliver */}
                <div className="flex min-h-0 flex-1 flex-col h740:overflow-y-auto h740:overscroll-contain">
                <div className="flex min-h-0 flex-1 flex-col h740:flex-none">
                  <ul className="min-h-0 overflow-y-auto h740:overflow-visible overscroll-contain px-6 [scrollbar-width:thin]">
                    <AnimatePresence initial={false}>
                      {items.map((it, i) => (
                        <motion.li key={it.key} layout={!still} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.35, ease: EASE }} className="overflow-hidden border-b-2 border-ink last:border-b-0">
                          <div className="flex items-center gap-4 py-[min(16px,calc(2*var(--svh)))]">
                            <span aria-hidden className="grid h-[72px] w-[60px] shrink-0 place-items-center overflow-hidden rounded-xl border-2 border-ink bg-blue shadow-[3px_3px_0_0_var(--pw-ink)]">
                              <MiniPouch zipper={it.product === "standup-zipper"} finish={it.finish} size={it.size} className="h-[64px] w-auto" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline justify-between gap-3">
                                <p className="text-[15px] font-extrabold uppercase leading-tight tracking-[0.02em]">{productOf(it.product).name}</p>
                                <p className="shrink-0 text-[15px] font-extrabold tabular-nums">{quote?.lines[i] ? inr(quote.lines[i].total) : quote ? <span className="text-[13px] font-bold text-pink-shade">{t.lineGone}</span> : "-"}</p>
                              </div>
                              <p className="mt-0.5 text-[13px] font-medium text-fg2">{describe(it).split(" · ").slice(1).join(" · ")}</p>
                              {variantsOf(it) > 1 && <p className="text-[13px] font-extrabold tabular-nums">{fill(t.linePieces, { total: piecesOf(it).toLocaleString("en-IN") })}</p>}
                              {booked.includes(it.qty) && <p role="status" className="text-[13px] font-bold leading-[1.35] text-pink-shade">{fill(messages.qtyFull, { qty: pcs(it.qty) })}</p>}
                              <div className="mt-1 flex items-center justify-between gap-x-3 max-[319px]:flex-wrap">
                                <p className="meta line-clamp-2 text-[12px] [overflow-wrap:anywhere]">{fill(t.artwork, { name: it.artworkName ?? t.artworkLater })}</p>
                                <button type="button" data-press="cart-remove" onClick={() => remove(it.key)} aria-label={`${t.remove} ${describe(it)}`}
                                  className="-my-2 -mr-2 max-[319px]:my-0 max-[319px]:-ml-2 flex min-h-11 shrink-0 items-center gap-1.5 px-2 text-[12px] font-extrabold uppercase tracking-[0.04em] text-ink transition-colors hover:text-pink-shade">
                                  <Trash2 size={15} strokeWidth={2.2} aria-hidden /> {t.remove}
                                </button>
                              </div>
                            </div>
                          </div>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                  <div className="shrink-0 border-t-2 border-ink px-6 pb-[min(20px,calc(2.4*var(--svh)))] pt-[min(16px,calc(2*var(--svh)))]">
                    <Link href="/#order" data-press="cart-more" onClick={goTo("order")} className="btn btn-yellow btn-pop min-h-[clamp(48px,calc(8*var(--svh)),64px)] w-full !text-[17px] max-[319px]:!px-3 max-[319px]:!text-[14px]"><Plus size={24} strokeWidth={3} aria-hidden className="shrink-0" /> {t.another}</Link>
                  </div>
                </div>

                <div className="shrink-0 border-t-2 border-ink bg-yellow-tint px-6 pb-[min(14px,calc(1.6*var(--svh)))] pt-[min(18px,calc(2.2*var(--svh)))]">
                  <QuantityNote rule className="bg-white" />
                </div>
                </div>

                <footer className="shrink-0 border-t-2 border-ink bg-yellow-tint px-6 pb-[max(min(22px,calc(2.8*var(--svh))),env(safe-area-inset-bottom))] pt-[min(12px,calc(1.4*var(--svh)))]">
                  {failed && !quote && <p role="alert" className="mb-3 text-[14px] font-semibold text-pink-shade">{t.priceError}</p>}
                  {/* the amounts, the total and Checkout always stay in view, however short the screen; sideways the last two share a row */}
                  <dl className="grid grid-cols-3 gap-3 text-[14px] mb-[min(12px,calc(1.4*var(--svh)))]">
                    <div><dt className="text-[11px] font-extrabold uppercase tracking-[0.04em] text-fg2">{t.subtotal}</dt><dd className="font-bold tabular-nums">{quote ? inr(quote.subtotal) : "-"}</dd></div>
                    <div><dt className="text-[11px] font-extrabold uppercase tracking-[0.04em] text-fg2">{t.gst}</dt><dd className="font-bold tabular-nums">{quote ? inr(quote.gst) : "-"}</dd></div>
                    <div className="text-right"><dt className="text-[11px] font-extrabold uppercase tracking-[0.04em] text-fg2">{t.shipping}</dt><dd className="font-bold tabular-nums">{quote ? (quote.shipping ? inr(quote.shipping) : t.free) : "-"}</dd></div>
                  </dl>
                  <div className="side:flex side:items-center side:gap-4">
                  <div className="flex items-baseline justify-between gap-3 side:min-w-0 side:flex-1 side:flex-wrap side:gap-y-0">
                    <span className="text-[15px] font-extrabold uppercase tracking-[0.02em]">{t.total} {(!quote || quote.lines.some(l => l?.isSample)) && t.sampleNote && <span className="font-medium text-fg2">{t.sampleNote}</span>}
                      <span className="block text-[13px] font-bold normal-case tracking-normal tabular-nums">{fill(t.totalPieces, { total: items.reduce((a, i) => a + piecesOf(i), 0).toLocaleString("en-IN") })}</span>
                    </span>
                    <AnimatedPrice paise={quote?.total ?? null} className="h-display text-[clamp(28px,calc(4.4*var(--svh)),36px)] side:text-[24px] tabular-nums" />
                  </div>
                  <Link href="/#checkout" data-press="cart-checkout" onClick={goTo("checkout")} className="btn btn-pink btn-pop mt-[min(16px,calc(1.8*var(--svh)))] w-full side:mt-0 side:!min-h-11 side:w-auto side:shrink-0">{t.checkout} <ArrowRight size={18} strokeWidth={2.4} /></Link>
                  </div>
                </footer>
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
