import { Suspense } from "react";
import Configurator from "@/components/configurator/Configurator";
import { getContent } from "@/server/site";

/**
 * Slide 3, the last one: design the pouch with the live price. Exactly one screen tall under the top bar;
 * a short heading band, then the designer fills the rest. Checkout opens over the page from the cart.
 */
export default async function OrderSlide() {
  const t = (await getContent()).order;
  return (
    <section id="order" className="flex min-h-[calc(calc(100*var(--svh))-var(--header-h))] flex-col overflow-x-clip bg-white">
      <div className="shrink-0 bg-yellow">
        <div className="container-pw flex flex-wrap items-end justify-between gap-x-10 gap-y-1 py-[min(22px,calc(2.4*var(--svh)))] side:py-1.5">
          <div className="flex min-w-0 items-center gap-x-4 max-sm:gap-x-3">
            <p data-move="order.chip" data-edit="order.chip" className="loud-chip shrink-0 bg-white">{t.chip}</p>
            <h2 data-move="order.title" data-edit="order.title" className="pw-mega !text-[clamp(30px,min(5vw,calc(6.5*var(--svh))),72px)] max-sm:!text-[min(24px,6vw)] side:!text-[24px]">{t.title}</h2>
          </div>
        </div>
      </div>
      <Suspense fallback={<div className="flex-1" />}>
        <Configurator />
      </Suspense>
    </section>
  );
}
