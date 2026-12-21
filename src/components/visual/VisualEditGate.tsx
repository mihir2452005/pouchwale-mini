"use client";

import { useEffect, useRef } from "react";
import { useFill } from "@/content/SiteProvider";
import { EDITOR_PATH } from "./protocol";

/**
 * Starts the visual editor's helper in the shop, only when the page is shown inside Admin → Visual editor's frame
 * on this same site (that page needs an admin login). Visitors never download the helper.
 */
export default function VisualEditGate() {
  // the helper fills {days} and the like the way the shop does, to find which saved words are shown where
  const fill = useFill();
  const fillRef = useRef(fill);
  useEffect(() => { fillRef.current = fill; }, [fill]);
  useEffect(() => {
    try {
      if (window.parent === window || !window.parent.location.pathname.startsWith(EDITOR_PATH)) return;
    } catch { return; } // framed by another site: never
    let stop: (() => void) | undefined, gone = false;
    import("./VisualAgent").then(m => { if (!gone) stop = m.startVisualAgent({ fill: text => fillRef.current(text) }); }).catch(() => {});
    return () => { gone = true; stop?.(); };
  }, []);
  return null;
}
