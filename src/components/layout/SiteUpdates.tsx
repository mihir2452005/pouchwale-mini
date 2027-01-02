"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { useContent, useSiteVersion } from "@/content/SiteProvider";
import { setFull } from "@/store/full";
import { afterReload, isHeld, saveAll, takeKept } from "@/store/keep";
import { isCartOpen, isCheckoutOpen, openCart, openCheckout } from "@/store/ui";

const CHECK_EVERY = 15_000;
/** typing counts as finished after this long without a key */
const TYPING_MS = 5_000;
/** text typed into a field that can't be kept holds a reload back for at most this long */
const UNSAVED_MS = 10 * 60_000;
const RELOADED = "pwm-reloaded-for";
/** the build this page's own code came from (set in next.config.ts) */
const BUILD = process.env.PW_BUILD ?? "";

type Page = { y: number; cart: boolean; checkout: boolean };

/** Something typed into a field nobody keeps across a reload (an address being corrected in Your orders, say). */
function typedAndUnsaved(fields: Set<HTMLInputElement | HTMLTextAreaElement>) {
  for (const f of fields) if (!f.isConnected || !f.value) fields.delete(f);
  return fields.size > 0;
}

/**
 * Keeps an open page up to date. Every 15 seconds (and at once when the customer comes back to the tab) it asks this
 * site which version it is showing:
 *  - new words, prices or sizes: the page updates in place, nothing the customer entered is touched;
 *  - a new version of the site itself: the page reloads by itself, and puts back the design, forms, mobile check, open
 *    panel and scroll position.
 * The same answer says which quantities are full for today.
 * It waits while a payment, an upload or an answer is under way, and while the customer is typing.
 */
export default function SiteUpdates() {
  const router = useRouter();
  const shown = useSiteVersion();
  const { messages: m } = useContent();
  const [note, setNote] = useState(false);
  const typed = useRef(0);
  const unsaved = useRef(new Set<HTMLInputElement | HTMLTextAreaElement>());
  const tried = useRef({ version: "", times: 0 });
  const asked = useRef(false);

  // the page asked for the new words and got them
  const [last, setLast] = useState(shown);
  if (last !== shown) { setLast(shown); setNote(true); }

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(false), 6_000);
    return () => clearTimeout(t);
  }, [note]);

  // opened by an automatic reload: the same place, with the same panel open
  const putBack = useEffectEvent(() => {
    const page = takeKept<Page>("page");
    if (!page) return;
    if (page.checkout) openCheckout();
    if (page.cart) openCart();
    setNote(true);
  });
  useEffect(() => {
    if (!afterReload()) return;
    const t = setTimeout(() => putBack(), 0); // once every part of the page is up
    return () => clearTimeout(t);
  }, []);

  const ask = async () => {
    const r = await fetch("/api/v1/version", { cache: "no-store" });
    if (!r.ok) return null;
    const now = (await r.json()) as { build?: string; content?: string | null; full?: number[] };
    setFull(now.full ?? []);
    return now;
  };
  const busy = () => isHeld() || Date.now() - typed.current < TYPING_MS;

  const check = useEffectEvent(async (): Promise<void> => {
    if (asked.current) return;
    asked.current = true;
    try {
      const now = await ask();
      if (!now || busy()) return;
      if (now.build && BUILD && now.build !== BUILD) {
        const unsent = Date.now() - typed.current < UNSAVED_MS && typedAndUnsaved(unsaved.current);
        // already reloaded for this one and still on the old page (both versions answer for a moment during an update)
        const [forBuild, at] = (sessionStorage.getItem(RELOADED) ?? "").split(" ");
        if (unsent || (forBuild === now.build && Date.now() - Number(at) < 60_000)) return;
        // asked twice, so one stray answer never reloads anybody
        await new Promise(done => setTimeout(done, 2_000));
        const again = await ask();
        if (again?.build !== now.build || busy()) return;
        sessionStorage.setItem(RELOADED, `${now.build} ${Date.now()}`);
        const page: Page = { y: window.scrollY, cart: isCartOpen(), checkout: isCheckoutOpen() };
        if (saveAll(page)) location.reload();
        return;
      }
      if (now.content && now.content !== shown) {
        // a page that can't catch up (its copy is still being remade) is asked for a few times, not for ever
        const t = tried.current;
        if (t.version !== now.content) tried.current = { version: now.content, times: 1 };
        else if (++t.times > 8) return;
        router.refresh();
      }
    } catch {
      // offline, or the site is restarting: asked again soon
    } finally {
      asked.current = false;
    }
  });

  useEffect(() => {
    // inside the admin's editor or preview frame the editor decides what is shown
    if (window.top !== window.self) return;
    const look = () => { if (document.visibilityState === "visible") void check(); };
    const onInput = (e: Event) => {
      typed.current = Date.now();
      const f = e.target;
      if ((f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement) && !f.closest("[data-kept]")) unsaved.current.add(f);
    };
    look(); // the quantities that are full should be known before the customer gets to them
    const id = setInterval(look, CHECK_EVERY);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("online", look);
    window.addEventListener("pageshow", look);
    document.addEventListener("input", onInput, true);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("online", look);
      window.removeEventListener("pageshow", look);
      document.removeEventListener("input", onInput, true);
    };
  }, []);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-[90] flex justify-center">
      {note && m.siteUpdated && (
        <p className="flex items-center gap-2.5 rounded-2xl border-2 border-ink bg-yellow px-4 py-3 text-[14px] font-extrabold leading-[1.35] text-ink shadow-[4px_4px_0_0_var(--pw-ink)]">
          <RefreshCw size={17} strokeWidth={2.6} aria-hidden className="shrink-0" />{m.siteUpdated}
        </p>
      )}
    </div>
  );
}
