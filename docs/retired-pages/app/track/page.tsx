import type { Metadata } from "next";
import { Suspense } from "react";
import PageHero from "@/components/layout/PageHero";
import Tracker from "./Tracker";

export const metadata: Metadata = { title: "Track your order", robots: { index: false } };

export default function TrackPage() {
  return (
    <>
      <PageHero variant="compact" title={["Track your order"]} intro="Every step from artwork approval to dispatch, with the date we promised." />
      <Suspense fallback={<div className="min-h-[60vh]" />}>
        <Tracker />
      </Suspense>
    </>
  );
}
