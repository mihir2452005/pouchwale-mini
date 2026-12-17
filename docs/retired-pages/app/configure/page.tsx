import type { Metadata } from "next";
import { Suspense } from "react";
import Configurator from "@/components/configurator/Configurator";
import PageHero from "@/components/layout/PageHero";

export const metadata: Metadata = {
  title: "Configure your pouch",
  description: "Build your custom stand-up pouch step by step and see the price instantly.",
};

export default function ConfigurePage() {
  return (
    <div className="bg-white">
      <PageHero variant="compact" color="yellow" title={["Design your pouch."]} intro="Six quick choices. The price updates as you go." />
      <Suspense fallback={<div className="min-h-[80vh]" />}>
        <Configurator />
      </Suspense>
    </div>
  );
}
