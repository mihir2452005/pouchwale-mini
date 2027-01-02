"use client";

import { useEffect } from "react";
import type { Step } from "@/lib/journey";
import { designPaused, designResumed, designUsed, returnDesign, takeDesign } from "@/store/design-look";
import { isPress } from "@/lib/slide-map";
import { getCheckoutStep } from "@/store/journey";
import { pressed, returnPresses, takePresses } from "@/store/presses";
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
 * counts only while the page is on screen and something was touched in the last minute. It also tells which of our buttons
 * were pressed (data-press, see src/lib/slide-map.ts), never what was typed.
 */
export default function JourneyTime() {
  useEffect(() => {
    // the admin's editor or preview frame, and a program driving the browser
    if (window.top !== window.self || navigator.webdriver) return;
    let waiting: { step: Step; ms: number }[] = [], now: Step | null = null, maybe: Step | null = null;
    let started = false; // the sample kit form
    let touched = Date.now(), before = Date.now(), sent = Date.now(), refused = 0, left = 0;

    const send = () => {
      sent = Date.now();
      const steps = waiting.slice(-20);
      if (refused > 3) return;
      const design = takeDesign(), list = takePresses();
      if (!steps.length && !design.length && !list.length) return;
      waiting = [];
      const giveBack = () => { returnDesign(design); returnPresses(list); }, presses = list.map(p => ({ press: p.press, ago: Math.min(864e5, Math.max(0, Date.now() - p.at)) }));
      void fetch("/api/v1/journey", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ steps, design, presses }) })
        // this browser has no number yet (its first visit is still being counted): told again with the next report
        .then(r => { if (r.status === 409) { refused++; waiting = [...steps, ...waiting]; giveBack(); } else refused = 0; }, giveBack);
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
      const moved = now === "design" && (used ? designUsed(passed) : designPaused(touched));
      if (jump && seen !== now) { now = seen; add(now, 0); if (now === "design") designUsed(0); send(); }
      else if (moved || t - sent >= SEND_EVERY) send();
    };
    const touch = () => { touched = Date.now(); designResumed(); };
    const hide = () => { 
      if (document.visibilityState === "hidden") { left = Date.now(); return send(); }
      // back from another app or tab: that is a pause as well, and a sign of life
      before = Date.now();
      if (now === "design" && left && before - left >= IDLE) designPaused(left);
      touch();
    };

    const press = (e: Event) => {
      const name = e.target instanceof Element ? e.target.closest("[data-press]")?.getAttribute("data-press") : null;
      if (isPress(name)) pressed(name);
    };
    const typed = (e: Event) => { if (!started && e.target instanceof Element && e.target.closest("#sample-kit")) { started = true; pressed("kit-start"); } };

    addEventListener("click", press, true);
    addEventListener("input", typed, true);
    for (const s of SIGNS) addEventListener(s, touch, { passive: true, capture: true });
    document.addEventListener("visibilitychange", hide);
    addEventListener("pagehide", send);
    const timer = setInterval(tick, TICK);
    return () => {
      clearInterval(timer);
      removeEventListener("click", press, true);
      removeEventListener("input", typed, true);
      for (const s of SIGNS) removeEventListener(s, touch, { capture: true });
      document.removeEventListener("visibilitychange", hide);
      removeEventListener("pagehide", send);
    };
  }, []);
  return null;
}
