import { Suspense } from "react";
import Configurator from "@/components/configurator/Configurator";
import { getContent, getPricing, rulesOf } from "@/server/site";
import { fillTokens } from "@/content/text";

/**
 * Slide 3, the last one: design the pouch with the live price. Exactly one screen tall under the top bar;
 * a short heading band, then the designer fills the rest. Checkout opens over the page from the cart.
 */
export default async function OrderSlide() {
  const [content, pricing] = await Promise.all([getContent(), getPricing()]);
  const t = content.order;
  return (
    <section id="order" className="flex min-h-[calc(calc(100*var(--svh))-var(--header-h))] flex-col overflow-x-clip bg-white">
      <div className="shrink-0 bg-yellow">
        <div className="container-pw flex flex-wrap items-end justify-between gap-x-10 gap-y-1 py-[min(22px,calc(2.4*var(--svh)))] side:py-1.5">
          <div className="flex min-w-0 items-center gap-x-4 gap-y-2 max-sm:flex-wrap">
            <p data-move="order.chip" data-edit="order.chip" className="loud-chip bg-white max-sm:hidden side:hidden">{t.chip}</p>
            <h2 data-move="order.title" data-edit="order.title" className="pw-mega !text-[clamp(30px,min(5vw,calc(6.5*var(--svh))),72px)] max-[374px]:!text-[25px] side:!text-[24px]">{t.title}</h2>
          </div>
          <p data-move="order.lead" data-edit="order.lead" className="hidden max-w-[52ch] pb-1 text-[16px] font-bold leading-[1.4] md:block lg:text-[17px] h800:hidden">{fillTokens(t.lead, content, {}, rulesOf(pricing))}</p>
        </div>
      </div>
      <Suspense fallback={<div className="flex-1" />}>
        <Configurator />
      </Suspense>
    </section>
  );
}
