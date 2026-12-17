import Hero from "@/components/hero/Hero";
import Products from "@/components/home/Products";
import Sizes from "@/components/home/Sizes";
import Markets from "@/components/home/Markets";
import HowItWorks from "@/components/home/HowItWorks";
import Timeline from "@/components/home/Timeline";
import Tolerance from "@/components/home/Tolerance";
import Faq from "@/components/home/Faq";
import Contact from "@/components/home/Contact";
import FinalCta from "@/components/home/FinalCta";

/** The whole shop window on one page: pouches, sizes, how it works, the promise, questions and contact. */
export default function Home() {
  return (
    <>
      <Hero />
      <Products />
      <Sizes />
      <Markets />
      <HowItWorks />
      <Timeline />
      <Tolerance />
      <Faq />
      <Contact />
      <FinalCta />
    </>
  );
}
