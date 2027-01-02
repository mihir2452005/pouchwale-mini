"use client";

import { useEffect } from "react";
import type { Step } from "@/lib/journey";
import { getCheckoutStep } from "@/store/journey";
import { isCartOpen, isCheckoutOpen } from "@/store/ui";

const TICK = 1_000, SEND_EVERY = 20_000, IDLE = 60_000;
const SIGNS = ["pointermove", "pointerdown", "keydown", "scroll", "touchstart"] as const;

/** The part of the shop in the middle of the screen, or the panel open over it. */
function stepOnScreen(): Step {
  if (isCheckoutOpen()) return getCheckoutStep();
  if (isCartOpen()) return "cart";
  if (location.pathname === "/account") return "account";
  if (location.pathname !== "/" || new URLSearchParams(location.search).has("legal")) return "policy";
  const middle = innerHeight / 2;
  for (const [id, step] of [["order", "design"], ["sample-kit", "kit"]] as const) {
    const r = document.getElementById(id)?.getBoundingClientRect();
    if (r && r.top <= middle && r.bottom > middle) return step;
  }
  return "site";
}

/**
 * Tells our own site which step of the shop is being used and for how long (see src/app/api/v1/journey/route.ts). Time
 * counts only while the page is on screen and something was touched in the last minute.
 */
export default function JourneyTime() {
  useEffect(() => {
    // the admin's editor or preview frame, and a program driving the browser
    if (window.top !== window.self || navigator.webdriver) return;
    let waiting: { step: Step; ms: number }[] = [], now: Step | null = null, maybe: Step | null = null;
    let touched = Date.now(), before = Date.now(), sent = Date.now(), refused = 0;

    const send = () => {
      sent = Date.now();
      const steps = waiting.slice(-20);
      if (!steps.length || refused > 3) return;
      waiting = [];
      void fetch("/api/v1/journey", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ steps }) })
        // this browser has no number yet (its first visit is still being counted): told again with the next report
        .then(r => { if (r.status === 409) { refused++; waiting = [...steps, ...waiting]; } else refused = 0; }, () => {});
    };
    const add = (step: Step, ms: number) => {
      const last = waiting.at(-1);
      if (last?.step === step) last.ms = Math.min(last.ms + ms, 120_000); else waiting.push({ step, ms });
    };
    const tick = () => {
      const t = Date.now(), passed = Math.min(t - before, 3 * TICK);
      before = t;
      if (document.visibilityState !== "visible") return;
      const seen = stepOnScreen();
      // scrolling past a part of the page is not using it: it counts from the second look
      const jump = seen === now || seen === maybe || isCheckoutOpen() || isCartOpen();
      maybe = seen;
      // Razorpay's window takes the touches while somebody pays
      const used = t - touched < IDLE || now === "pay";
      if (now && used) add(now, passed);
      if (jump && seen !== now) { now = seen; add(now, 0); send(); }
      else if (t - sent >= SEND_EVERY) send();
    };
    const touch = () => { touched = Date.now(); };
    const hide = () => { if (document.visibilityState === "hidden") send(); else before = Date.now(); };

    for (const s of SIGNS) addEventListener(s, touch, { passive: true, capture: true });
    document.addEventListener("visibilitychange", hide);
    addEventListener("pagehide", send);
    const timer = setInterval(tick, TICK);
    return () => {
      clearInterval(timer);
      for (const s of SIGNS) removeEventListener(s, touch, { capture: true });
      document.removeEventListener("visibilitychange", hide);
      removeEventListener("pagehide", send);
    };
  }, []);
  return null;
}
