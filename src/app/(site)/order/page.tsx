import type { Metadata } from "next";
import { Suspense } from "react";
import Configurator from "@/components/configurator/Configurator";
import Checkout from "@/components/checkout/Checkout";
import PageHero from "@/components/layout/PageHero";

export const metadata: Metadata = {
  title: "Order your pouch",
  description: "Design your custom stand-up pouch step by step, see the price instantly, and check out on the same page.",
  // checkout lives here, so the page stays out of search engines (launch checklist)
  robots: { index: false, follow: false },
};

/** The one ordering page: design the pouch at the top, check out underneath. */
export default function OrderPage() {
  return (
    <div className="bg-white">
      <PageHero variant="compact" color="yellow" title={["Design your pouch."]} intro="Six quick choices with the price updating as you go — then check out right below." />
      <Suspense fallback={<div className="min-h-[80vh]" />}>
        <Configurator />
      </Suspense>
      <Checkout />
    </div>
  );
}
