"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

const EVERY = 30_000;
/** the screens that show the shop's daily work; the ones for settings and wording are only changed by the admin using them */
const SCREENS = /^\/admin($|\/(my-day|orders|artwork|production|purchase-orders|invoices|payments|customers|enquiries)(\/|$))/;
/** something entered on this screen and maybe not saved holds an update back for this long */
const ENTERED_MS = 10 * 60_000;
/** Updating counts as using the login, so it stops when nobody is there: an unattended screen must still be logged out. */
const AWAY_MS = 30 * 60_000;

/** Shows new orders, artwork and payments on an open admin screen, without reloading it, every 30 seconds. */
export default function AutoRefresh() {
  const router = useRouter();
  const path = usePathname();
  const entered = useRef({ path: "", at: 0 });
  const active = useRef(0);
  const asking = useRef(false);

  const wait = useEffectEvent(() => !SCREENS.test(path) || document.visibilityState !== "visible"
    || (entered.current.path === path && Date.now() - entered.current.at < ENTERED_MS)
    || Date.now() - active.current > AWAY_MS);
  const update = useEffectEvent(async () => {
    if (asking.current || wait()) return;
    asking.current = true;
    try {
      // while the site restarts, an update would replace the screen with an error page: ask first
      const r = await fetch("/api/v1/health", { cache: "no-store" });
      if (r.ok && !wait()) router.refresh();
    } catch {
      // offline: tried again soon
    } finally {
      asking.current = false;
    }
  });
  const onEntered = useEffectEvent(() => { entered.current = { path, at: Date.now() }; });

  useEffect(() => {
    active.current = Date.now();
    const look = () => void update();
    const here = () => { active.current = Date.now(); };
    const typed = () => onEntered();
    const id = setInterval(look, EVERY);
    const signs = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
    signs.forEach(s => document.addEventListener(s, here, { passive: true, capture: true }));
    document.addEventListener("input", typed, true);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(id);
      signs.forEach(s => document.removeEventListener(s, here, { capture: true }));
      document.removeEventListener("input", typed, true);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);

  return null;
}
