"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * First-party, anonymous visit counting (see the cookie policy): a random id that lasts until the tab closes,
 * the page path and the kind of device. No cookies, no names, no numbers, no third parties.
 */
const KEY = "pwm-visit";
type FunnelEvent = "page_view" | "configure" | "add_to_cart" | "checkout_view";

export function visitorId() {
  try {
    let id = sessionStorage.getItem(KEY);
    if (!id) { id = crypto.randomUUID(); sessionStorage.setItem(KEY, id); }
    return id;
  } catch { return undefined; }
}

const sent = new Set<string>();

/** Records one funnel step. Each step counts once per page visit. */
export function track(type: FunnelEvent, path = location.pathname) {
  const id = visitorId();
  if (!id) return;
  const key = `${type}|${path}|${type === "page_view" ? performance.now() : ""}`;
  if (type !== "page_view" && sent.has(key)) return;
  sent.add(key);
  const body = JSON.stringify({ type, visitorId: id, path, referrer: document.referrer || null });
  if (!navigator.sendBeacon?.("/api/v1/events", new Blob([body], { type: "application/json" }))) {
    fetch("/api/v1/events", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => {});
  }
}

export default function Beacon() {
  const pathname = usePathname();
  useEffect(() => { track("page_view", pathname); }, [pathname]);
  return null;
}
