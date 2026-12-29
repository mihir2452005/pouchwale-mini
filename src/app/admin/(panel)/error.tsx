"use client";

import { useEffect } from "react";
import { reportCrash } from "@/lib/report-crash";

/** Shown when one admin screen fails; the menu stays, so the other screens can still be opened. */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportCrash(error), [error]);
  return (
    <section className="stamp grid justify-items-start gap-4 p-6 md:p-8">
      <h1 className="pw-h3">This screen could not be shown.</h1>
      <p className="max-w-[60ch] text-[16px] font-semibold">Nothing was lost. Try again in a moment. If it keeps happening, tell the superadmin which screen it was{error.digest ? ` and this number: ${error.digest}` : ""}.</p>
      <button type="button" className="btn btn-pink" onClick={reset}>Try again</button>
    </section>
  );
}
