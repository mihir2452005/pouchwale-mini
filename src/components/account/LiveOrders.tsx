"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { useRouter } from "next/navigation";
import { isHeld } from "@/store/keep";

const CHECK_EVERY = 20_000;
/** typing counts as finished after this long without a key */
const TYPING_MS = 5_000;

/**
 * Keeps an open Your orders page up to date: a new step, a payment asked for, a design to approve. Every 20 seconds, and
 * at once when the customer comes back to the tab, it asks whether anything on the page changed, and only then loads it
 * again in place. `shown` is the version on the page, null while the orders could not be loaded.
 * No answer leaves the page as it is, and it waits while a payment or an upload is under way or the customer is typing.
 */
export default function LiveOrders({ shown }: { shown: string | null }) {
  const router = useRouter();
  const typed = useRef(0);
  const asking = useRef(false);

  const check = useEffectEvent(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      const r = await fetch("/api/v1/account-version", { cache: "no-store" });
      const now = r.ok ? ((await r.json()) as { version?: string | null }).version : null;
      if (now && now !== shown && !isHeld() && Date.now() - typed.current >= TYPING_MS) router.refresh();
    } catch {
      // offline, or the site is restarting: asked again soon
    } finally {
      asking.current = false;
    }
  });

  useEffect(() => {
    const look = () => { if (document.visibilityState === "visible") void check(); };
    const onInput = () => { typed.current = Date.now(); };
    const id = setInterval(look, CHECK_EVERY);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("online", look);
    document.addEventListener("input", onInput, true);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("online", look);
      document.removeEventListener("input", onInput, true);
    };
  }, []);

  return null;
}
