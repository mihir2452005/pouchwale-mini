"use client";

import { useEffect } from "react";
import { recoverFromCrash } from "@/lib/report-crash";

/** The last resort: the whole page failed, its layout too, so nothing of the site (words, fonts, styles) can be used here. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => recoverFromCrash(error), [error]);
  return (
    <html lang="en-IN">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeContent: "center", gap: 16, padding: 24, background: "#F3E33F", color: "#111111", fontFamily: "system-ui, sans-serif" }}>
        <title>Something went wrong</title>
        <h1 style={{ margin: 0, fontSize: 32 }}>Something went wrong.</h1>
        <p style={{ margin: 0, maxWidth: "46ch", fontSize: 18, lineHeight: 1.5 }}>Please try again. If you have just paid, your payment is safe and you don&apos;t need to pay again.</p>
        <button type="button" onClick={() => location.reload()} style={{ justifySelf: "start", padding: "14px 24px", fontSize: 16, fontWeight: 700, border: "2px solid #111111", borderRadius: 999, background: "#111111", color: "#FFFFFF", cursor: "pointer" }}>Try again</button>
      </body>
    </html>
  );
}
