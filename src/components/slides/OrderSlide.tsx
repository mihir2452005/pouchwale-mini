import { Suspense } from "react";
import Configurator from "@/components/configurator/Configurator";
import Checkout from "@/components/checkout/Checkout";
import { getContent, getPricing, rulesOf } from "@/server/site";
import { fillTokens } from "@/content/text";

/** Slide 3, the last one: design the pouch with the live price, then check out right underneath. */
export default async function OrderSlide() {
  const [content, pricing] = await Promise.all([getContent(), getPricing()]);
  const t = content.order;
  return (
    <section id="order" className="min-h-[calc(100svh-78px)] border-t-2 border-ink bg-white">
      <div className="border-b-2 border-ink bg-yellow">
        <div className="container-pw pb-7 pt-8 md:pb-12 md:pt-16">
          <p className="loud-chip bg-white">{t.chip}</p>
          <h2 className="pw-mega mt-4 max-sm:!text-[40px] md:mt-5">{t.title}</h2>
          <p className="lead mt-3 max-w-[60ch] max-sm:!text-[16px] md:mt-5">{fillTokens(t.lead, content, {}, rulesOf(pricing))}</p>
        </div>
      </div>
      <Suspense fallback={<div className="min-h-[80vh]" />}>
        <Configurator />
      </Suspense>
      <Checkout />
    </section>
  );
}
