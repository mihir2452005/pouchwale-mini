"use client";

import { useEffect } from "react";
import { reportCrash } from "@/lib/report-crash";
import { useContent, useFill } from "@/content/SiteProvider";

/** Shown if a part of the shop page fails; the words are in Admin → Website content → Page not found & error page. */
export default function SiteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { pages: t } = useContent();
  const fill = useFill();
  useEffect(() => reportCrash(error), [error]);
  return (
    <section className="container-pw grid min-h-[60vh] content-center justify-items-start gap-4 py-16">
      <h1 className="pw-h2">{t.errorTitle}</h1>
      <p className="lead max-w-[52ch]">{fill(t.errorBody)}</p>
      <button type="button" className="btn btn-pink btn-pop mt-2" onClick={reset}>{t.errorButton}</button>
    </section>
  );
}
