"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { afterReload } from "@/store/keep";

let first = true;

/** Reports each shop page a person opens, for the dashboard's visitor figures (see src/app/api/v1/visit/route.ts). */
export default function CountVisit() {
  const path = usePathname();
  useEffect(() => {
    // not visits: the admin's editor or preview frame, a program driving the browser, a page that updated itself
    if (window.top !== window.self || navigator.webdriver) return;
    const came = first; first = false;
    if (came && afterReload()) return;
    const report = () => {
      let referrer: string | null = null;
      try { if (came && document.referrer) referrer = new URL(document.referrer).host; } catch {}
      void fetch("/api/v1/visit", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ path, referrer }) }).catch(() => {});
    };
    if (document.visibilityState === "visible") return report();
    // opened in a background tab: a visit once somebody looks at it
    const seen = () => { if (document.visibilityState === "visible") { document.removeEventListener("visibilitychange", seen); report(); } };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [path]);
  return null;
}
