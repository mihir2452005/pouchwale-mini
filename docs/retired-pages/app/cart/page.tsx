"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Trash2 } from "lucide-react";
import { quoteCart } from "@/app/actions";
import { useCart } from "@/store/cart";
import PageHero from "@/components/layout/PageHero";
import AnimatedPrice from "@/components/pricing/AnimatedPrice";
import { describe, inr, productOf } from "@/lib/catalog";

type CartQuote = Awaited<ReturnType<typeof quoteCart>>;

export default function CartPage() {
  const { items, remove, ready } = useCart();
  const [fetched, setFetched] = useState<CartQuote | null>(null);
  const [, start] = useTransition();
  const quote = items.length ? fetched : null;

  // the cart is always re-priced on the server
  useEffect(() => {
    if (!ready || !items.length) return;
    start(async () => setFetched(await quoteCart(items.map(({ product, finish, size, qty }) => ({ product, finish, size, qty })))));
  }, [items, ready]);

  const count = items.length;

  return (
    <>
      <PageHero variant="compact" title={["Your cart"]}
        intro={ready ? (count ? `${count} ${count === 1 ? "pouch design" : "pouch designs"} · prices checked on our server` : "Nothing here yet.") : " "} />
      <section className="container-pw grid gap-8 pb-24 lg:grid-cols-[1.5fr_1fr] lg:gap-12">
        <div>
          {ready && count === 0 && (
            <div className="panel flex flex-col items-start gap-4 p-8 md:p-12">
              <p className="pw-h3">Your cart is empty</p>
              <p className="max-w-[44ch] text-[16px] font-medium leading-[1.6] text-fg2">Design a pouch in a few minutes. It will wait for you here until you check out.</p>
              <Link href="/configure" className="btn btn-pink mt-2">Design your pouch <ArrowRight size={18} strokeWidth={2.6} /></Link>
            </div>
          )}
          {count > 0 && (
            <ul className="border-t border-line">
              <AnimatePresence initial={false}>
                {items.map((it, i) => (
                  <motion.li key={it.key} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}
                    transition={{ type: "spring", stiffness: 400, damping: 34 }} className="overflow-hidden border-b-2 border-ink/10">
                    <div className="flex gap-4 py-6 md:gap-6">
                      <span aria-hidden className={`h-20 w-16 shrink-0 rounded-xl border border-line ${it.finish === "gloss" ? "bg-pink" : "bg-yellow"}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-4">
                          <p className="pw-h4">{productOf(it.product).name}</p>
                          <p className="shrink-0 text-[18px] font-bold tabular-nums">{quote?.lines[i] ? inr(quote.lines[i].total) : "—"}</p>
                        </div>
                        <p className="mt-2 text-[16px] font-semibold">{describe(it)}</p>
                        <div className="mt-2 flex items-baseline justify-between gap-4">
                          <p className="meta">Artwork: {it.artworkName ?? "upload after payment"}</p>
                          <button onClick={() => remove(it.key)} className="link-action text-fg2 hover:text-pink-shade">
                            <Trash2 size={16} strokeWidth={2.4} /> Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </div>

        {count > 0 && (
          <aside className="lg:sticky lg:top-[128px] lg:self-start">
            <div className="stamp p-6 md:p-8">
              <h2 className="pw-h4">Order summary</h2>
              <dl className="mt-6 space-y-3 text-[16px]">
                <div className="flex justify-between"><dt className="text-fg2">Subtotal</dt><dd className="font-bold tabular-nums">{quote ? inr(quote.subtotal) : "—"}</dd></div>
                <div className="flex justify-between"><dt className="text-fg2">GST</dt><dd className="font-bold tabular-nums">{quote ? inr(quote.gst) : "—"}</dd></div>
                <div className="flex justify-between"><dt className="text-fg2">Shipping</dt><dd className="font-bold">{quote ? (quote.shipping ? inr(quote.shipping) : "Free") : "—"}</dd></div>
              </dl>
              <div className="mt-6 flex items-baseline justify-between border-t border-line pt-6">
                <span className="text-[16px] font-semibold">Total</span>
                <AnimatedPrice paise={quote?.total ?? null} className="h-display text-[36px] leading-none tabular-nums" />
              </div>
              <Link href="/checkout" className="btn btn-pink btn-pop mt-8 w-full">
                Checkout <ArrowRight size={18} strokeWidth={2.6} />
              </Link>
              <Link href="/configure" className="link-action mt-4 w-full justify-center">Add another design</Link>
            </div>
          </aside>
        )}
      </section>
    </>
  );
}
