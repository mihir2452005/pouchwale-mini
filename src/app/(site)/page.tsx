import Hero from "@/components/hero/Hero";
import SampleKit from "@/components/slides/SampleKit";
import OrderSlide from "@/components/slides/OrderSlide";
import Checkout from "@/components/checkout/Checkout";

/**
 * The whole site, three slides, each exactly one screen tall: 1 intro, 2 the free sample kit, 3 order (design the pouch).
 * Checkout is a full-screen panel that opens over the page from the cart.
 */
export default function Home() {
  return (
    <>
      <Hero />
      <SampleKit />
      <OrderSlide />
      <Checkout />
    </>
  );
}
