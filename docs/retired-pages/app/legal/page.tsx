import type { Metadata } from "next";
import { Suspense } from "react";
import LegalTabs from "./LegalTabs";

export const metadata: Metadata = {
  title: "Privacy, cookies and terms",
  description: "What Pouchwale Mini collects, what it stores in your browser, and the rules for ordering — in plain words.",
};

export default function LegalPage() {
  return (
    <Suspense fallback={<div className="min-h-[70vh]" />}>
      <LegalTabs />
    </Suspense>
  );
}
