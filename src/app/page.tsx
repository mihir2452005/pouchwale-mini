import Hero from "@/components/hero/Hero";
import SampleKit from "@/components/slides/SampleKit";
import OrderSlide from "@/components/slides/OrderSlide";

/** The whole site, three slides: 1 intro and taglines, 2 the free sample kit, 3 order (design, then check out). */
export default function Home() {
  return (
    <>
      <Hero />
      <SampleKit />
      <OrderSlide />
    </>
  );
}
