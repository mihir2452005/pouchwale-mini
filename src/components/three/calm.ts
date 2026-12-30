"use client";

import { useEffect, useState } from "react";

/**
 * True once the page has loaded and the browser has a quiet moment. The 3D code is large and keeps a phone busy for up
 * to a second, so it waits until the words, pictures and buttons are there; a still picture stands in for the pouch.
 */
export function useCalm(wanted: boolean) {
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    if (!wanted || calm) return;
    let idle = 0, timer = 0;
    const go = () => setCalm(true);
    const wait = () => {
      if ("requestIdleCallback" in window) idle = window.requestIdleCallback(go, { timeout: 3000 });
      else timer = setTimeout(go, 800) as unknown as number; // Safari
    };
    if (document.readyState === "complete") wait();
    else addEventListener("load", wait, { once: true });
    return () => {
      removeEventListener("load", wait);
      if (idle) window.cancelIdleCallback(idle);
      clearTimeout(timer);
    };
  }, [wanted, calm]);
  return calm;
}
